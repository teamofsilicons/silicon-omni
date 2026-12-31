//! Per-session conductor owning the turn state machine, warm parked harnesses,
//! cross-provider re-attachment & delta seeding, and immediate mid-turn injection.

use std::collections::{HashMap, HashSet, VecDeque};
use std::future::Future;
use std::pin::Pin;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use omni_protocol::{
    AccountBinding, AcpContentBlock, AcpSessionUpdate, Block, DeliveryMode, ErrorKind, Event,
    EventPayload, MetaKind, ModelTarget, PermissionMode, RouteOptions, RpcError, SeedSessionParams,
    SeedSessionResult, SessionMeta, SessionPromptResult, SessionStorage, SessionUpdateParams,
    SteerParams, SystemPromptConfig, SystemPromptMode, ToolKind, ToolLocation, ToolStatus, TransformBlocksParams, TurnStopReason,
    TurnUsage, acp_block_to_canonical, acp_tool_content_to_blocks, canonical_block_to_acp,
    classify_error,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::{Mutex, Notify, RwLock, broadcast, mpsc};

use crate::acp_client::{AcpClient, AcpClientError, PermissionCallback};
use crate::plugin_client::PluginClientPool;
use crate::registry::{LoadedPlugin, Registry};
use crate::storage::copies::{ProviderCopy, Remover, now};
use crate::storage::levels::is_tally;
use crate::storage::policy::millis;
use crate::store::{SessionStore, StoreError, now_iso};
use crate::trace::{RequestTrace, TraceStore};
use crate::transform;
use crate::turn_file::{Progress, SAVE_EVERY, TurnFile, TurnInfo};

/// How often one message is tried, over all accounts and models. Each try may send the whole
/// conversation again, so no fault may go on without end.
const MAX_TRIES: usize = 8;

/// What a provider gets of a conversation that was too long for a model, in bytes of text. That
/// is about 60,000 tokens: it fits the usual models and leaves room to go on.
const SHORT_HISTORY: usize = 200_000;
/// More than a million tokens. That is not worth a try, so it is shortened right away.
const LONGEST_HISTORY: usize = 5_000_000;
/// Any shorter and there would be too little left to go on with.
const SHORTEST_HISTORY: usize = 20_000;

/// Live item broadcast to all northbound subscribers of a session (ACP + Dashboard WS).
#[derive(Debug, Clone)]
pub enum SessionBroadcast {
    /// Real-time ACP `session/update` notification (sub-millisecond token streaming).
    AcpUpdate(SessionUpdateParams),
    /// Durable canonical event committed to `<session_id>.jsonl`.
    CanonicalEvent(Event),
}

/// The message that brings a conversation's system prompt up to date, with the digest to remember
/// once it was delivered. `None` when the conversation already knows the prompt.
fn system_prompt_message(
    prompt: Option<&SystemPromptConfig>,
    told: Option<&str>,
) -> Option<(String, Option<String>)> {
    let Some(sp) = prompt.filter(|sp| !sp.text.is_empty()) else {
        return told.map(|_| {
            let text = "<system_instructions>\nThe earlier system instructions no longer apply.\n</system_instructions>\n\n";
            (text.to_owned(), None)
        });
    };
    let tag = match sp.mode {
        SystemPromptMode::Overwrite => "system_instructions_override",
        SystemPromptMode::Append => "system_instructions",
    };
    let text = format!("<{tag}>\n{}\n</{tag}>\n\n", sp.text);
    let digest = hex::encode(Sha256::digest(&text));
    (told != Some(&digest)).then_some((text, Some(digest)))
}

/// A session's route, to be resolved against live models, limits, replacement rules, and tiers.
pub struct RouteRequest {
    pub selectors: Vec<String>,
    pub effort: Option<String>,
    pub fast_mode: Option<bool>,
    /// The target a session is on, before a turn: it stays there unless something is better.
    /// `None` after a failure, when it has to move.
    pub current: Option<ModelTarget>,
}

/// Callback invoked by [`SessionConductor`] before a turn and on failover to re-evaluate the
/// session's `route_chain` from the very start. Returns targets in order, best first.
pub type RouteResolverFn = Arc<
    dyn Fn(RouteRequest) -> Pin<Box<dyn Future<Output = Result<Vec<ModelTarget>, String>> + Send>>
        + Send
        + Sync,
>;

/// Live tool call progress inside an in-flight turn snapshot.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InFlightToolCall {
    pub call_id: String,
    pub name: String,
    pub status: String,
}

/// Snapshot of a currently running turn so reconnecting clients immediately catch up
/// on partial thought/text/tool output without waiting for turn completion.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InFlightTurnSnapshot {
    pub started_at: String,
    pub account_id: String,
    pub plugin_id: String,
    pub model: String,
    pub thinking: bool,
    pub thought: String,
    pub text: String,
    pub tools: Vec<InFlightToolCall>,
}

struct WarmHarness {
    cwd: String,
    model: String,
    effort: Option<String>,
    fast_mode: bool,
    permission_mode: PermissionMode,
    system_prompt: Option<SystemPromptConfig>,
    native_session_id: String,
    acp_model_config_id: Option<String>,
    acp_effort_config_id: Option<String>,
    system_prompt_applied: bool,
    last_used: Instant,
    client: Arc<AcpClient>,
}

/// Normalize a user-supplied working directory (expanding `~` and relative paths like `.`)
/// into an absolute path. When `must_exist` is true, also validates that it is a directory.
pub fn resolve_cwd(raw: &str, must_exist: bool) -> Result<String, String> {
    let trimmed = raw.trim();
    let input = if trimmed.is_empty() { "." } else { trimmed };

    let expanded = if input == "~" {
        std::env::var("HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|_| PathBuf::from(input))
    } else if let Some(rest) = input.strip_prefix("~/") {
        std::env::var("HOME")
            .map(|h| PathBuf::from(h).join(rest))
            .unwrap_or_else(|_| PathBuf::from(input))
    } else {
        PathBuf::from(input)
    };

    let abs = if expanded.is_absolute() {
        expanded
    } else {
        std::env::current_dir()
            .map_err(|e| format!("failed to resolve current directory: {e}"))?
            .join(expanded)
    };

    let resolved = match std::fs::canonicalize(&abs) {
        Ok(canon) => canon,
        Err(_) => normalize_lexical(&abs),
    };

    if must_exist && !resolved.is_dir() {
        return Err(format!("directory does not exist: {}", resolved.display()));
    }
    Ok(resolved.display().to_string())
}

/// The provider conversations of a session that were last used before `before`.
pub(crate) fn idle_bindings(
    meta: &SessionMeta,
    before: i64,
    running: impl Fn(&str) -> bool,
) -> Vec<AccountBinding> {
    meta.bindings
        .values()
        .filter(|binding| !running(&binding.account_id))
        .filter(|binding| {
            // One without a readable time was used when the session was.
            let used = millis(&binding.updated_at).or_else(|| millis(&meta.updated_at));
            used.is_some_and(|used| used < before)
        })
        .cloned()
        .collect()
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in path.components() {
        match comp {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    if out.as_os_str().is_empty() {
        PathBuf::from("/")
    } else {
        out
    }
}

struct TurnRoute {
    selectors: Vec<String>,
    candidates: VecDeque<ModelTarget>,
    attempted: HashSet<(String, String)>,
    tries: usize,
    last_failover: Option<Value>,
    continuing: bool,
    user_seq: u64,
    /// Set once the history was shortened for this message. That happens once.
    history_limit: Option<usize>,
    /// Accounts whose lost conversation was already rebuilt during this turn.
    rebuilt: HashSet<String>,
    /// Plugins the person was already told about, because they cannot take this message's pictures.
    no_pictures: HashSet<String>,
}

struct ActiveTurn {
    account_id: String,
    plugin_id: String,
    native_session_id: String,
    supports_native_steer: bool,
    preempted: bool,
    client: Arc<AcpClient>,
}

/// Orchestrates one Omni session across any number of plugins and accounts.
pub struct SessionConductor {
    session_id: std::sync::RwLock<String>,
    meta: Mutex<SessionMeta>,
    warm: Mutex<HashMap<String, WarmHarness>>,
    active: Mutex<Option<ActiveTurn>>,
    in_flight: Arc<RwLock<Option<InFlightTurnSnapshot>>>,
    /// Serializes actual turn execution; immediate inject cancels `active` to acquire it right away.
    turn_lock: Mutex<()>,
    cancel_requested: AtomicBool,
    store: SessionStore,
    registry: Registry,
    plugins: PluginClientPool,
    traces: TraceStore,
    /// Shared, because the channel keeps room for 1024 of them in every open session.
    tx: broadcast::Sender<Arc<SessionBroadcast>>,
    permission_forwarder: RwLock<Option<PermissionCallback>>,
    route_resolver: RwLock<Option<RouteResolverFn>>,
    /// Targets that failed recently and when to try them in their usual place again. Until then
    /// they come last.
    failures: std::sync::Mutex<HashMap<(String, String), Instant>>,
    turn_settled: Notify,
}

impl SessionConductor {
    pub fn new(
        meta: SessionMeta,
        store: SessionStore,
        registry: Registry,
        plugins: PluginClientPool,
        traces: TraceStore,
    ) -> Arc<Self> {
        let (tx, _) = broadcast::channel(1024);
        Arc::new(Self {
            session_id: std::sync::RwLock::new(meta.session_id.clone()),
            meta: Mutex::new(meta),
            warm: Mutex::new(HashMap::new()),
            active: Mutex::new(None),
            in_flight: Arc::new(RwLock::new(None)),
            turn_lock: Mutex::new(()),
            cancel_requested: AtomicBool::new(false),
            store,
            registry,
            plugins,
            traces,
            tx,
            permission_forwarder: RwLock::new(None),
            route_resolver: RwLock::new(None),
            failures: std::sync::Mutex::new(HashMap::new()),
            turn_settled: Notify::new(),
        })
    }

    pub fn session_id(&self) -> String {
        self.session_id
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Atomically rename this session's Omni ID while preserving all warm harnesses,
    /// canonical events, and per-account native session bindings.
    pub async fn rename_id(&self, new_id: &str) -> Result<SessionMeta, String> {
        if self.is_busy().await {
            return Err(format!(
                "cannot rename session `{}` while a turn is running; wait for completion or cancel first",
                self.session_id()
            ));
        }
        let _turn_guard = self.turn_lock.try_lock().map_err(|_| {
            format!(
                "cannot rename session `{}` while a turn is in progress",
                self.session_id()
            )
        })?;
        let mut meta = self.meta.lock().await;
        let old_id = self.session_id();
        let updated = self
            .store
            .rename_session_id(&old_id, new_id)
            .map_err(|e| e.to_string())?;
        *self.session_id.write().unwrap_or_else(|e| e.into_inner()) = updated.session_id.clone();
        *meta = updated.clone();
        Ok(updated)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<Arc<SessionBroadcast>> {
        self.tx.subscribe()
    }

    pub async fn set_permission_forwarder(&self, cb: Option<PermissionCallback>) {
        *self.permission_forwarder.write().await = cb.clone();
        let warm = self.warm.lock().await;
        for h in warm.values() {
            h.client.set_permission_forwarder(cb.clone()).await;
        }
    }

    pub async fn set_route_resolver(&self, cb: Option<RouteResolverFn>) {
        *self.route_resolver.write().await = cb;
    }

    pub async fn meta_snapshot(&self) -> SessionMeta {
        self.meta.lock().await.clone()
    }

    pub async fn is_busy(&self) -> bool {
        // The turn also owns the session while starting or switching providers.
        self.turn_lock.try_lock().is_err()
    }

    pub async fn in_flight_snapshot(&self) -> Option<InFlightTurnSnapshot> {
        self.in_flight.read().await.clone()
    }

    /// Convert any live in-flight partial output into ACP `session/update` notifications
    /// so `session/load` reconnecting mid-turn catches up immediately.
    pub async fn in_flight_as_acp_updates(&self) -> Vec<SessionUpdateParams> {
        let Some(snap) = self.in_flight_snapshot().await else {
            return Vec::new();
        };
        let meta = Some(json!({
            "omni": {
                "accountId": snap.account_id,
                "pluginId": snap.plugin_id,
                "model": snap.model,
                "inFlightReplay": true,
            }
        }));
        let sid = self.session_id();
        let mut out = Vec::new();
        if !snap.thought.is_empty() {
            out.push(SessionUpdateParams {
                session_id: sid.clone(),
                update: AcpSessionUpdate::AgentThoughtChunk {
                    content: AcpContentBlock::Text { text: snap.thought },
                },
                meta: meta.clone(),
            });
        }
        for tool in snap.tools {
            out.push(SessionUpdateParams {
                session_id: sid.clone(),
                update: AcpSessionUpdate::ToolCall {
                    tool_call_id: tool.call_id,
                    title: tool.name,
                    kind: ToolKind::Other,
                    status: match tool.status.as_str() {
                        "completed" => ToolStatus::Completed,
                        "failed" => ToolStatus::Failed,
                        "pending" => ToolStatus::Pending,
                        _ => ToolStatus::InProgress,
                    },
                    raw_input: Value::Null,
                    locations: vec![],
                    content: vec![],
                },
                meta: meta.clone(),
            });
        }
        if !snap.text.is_empty() {
            out.push(SessionUpdateParams {
                session_id: sid,
                update: AcpSessionUpdate::AgentMessageChunk {
                    content: AcpContentBlock::Text { text: snap.text },
                },
                meta,
            });
        }
        out
    }

    pub async fn warm_count(&self) -> usize {
        self.warm.lock().await.len()
    }

    /// Return `(account_id, last_used)` for warm harnesses on this session if not currently busy.
    pub async fn warm_idle_entries(&self) -> Vec<(String, Instant)> {
        if self.is_busy().await {
            return Vec::new();
        }
        self.warm
            .lock()
            .await
            .iter()
            .map(|(k, h)| (k.clone(), h.last_used))
            .collect()
    }

    /// Evict and shut down one warm harness on this session if not currently busy.
    pub async fn evict_warm_harness(&self, account_id: &str) -> bool {
        // Held so that no turn starts on the harness while it is being shut down.
        let Ok(_guard) = self.turn_lock.try_lock() else {
            return false;
        };
        let removed = self.warm.lock().await.remove(account_id);
        if let Some(h) = removed {
            h.client.shutdown().await;
            true
        } else {
            false
        }
    }

    /// Shut down warm harnesses that have been idle for `idle`, or for `max_idle` if they still
    /// have work running in the background, such as a dev server (skipped while busy).
    pub async fn reap_idle_harnesses(&self, idle: Duration, max_idle: Duration) -> usize {
        let Ok(_guard) = self.turn_lock.try_lock() else {
            return 0;
        };
        let mut warm = self.warm.lock().await;
        let mut stale = Vec::new();
        for (account_id, h) in warm.iter() {
            let unused = h.last_used.elapsed();
            if !h.client.is_alive()
                || unused >= max_idle
                || (unused >= idle && !h.client.has_background_work().await)
            {
                stale.push(account_id.clone());
            }
        }
        for account_id in &stale {
            if let Some(h) = warm.remove(account_id) {
                h.client.shutdown().await;
            }
        }
        stale.len()
    }

    /// Pre-warm the southbound ACP harness for the session's active target before the user sends a prompt.
    pub async fn warm(&self) -> Result<Value, String> {
        if self.is_busy().await {
            return Ok(json!({ "warmed": false, "busy": true }));
        }
        let _guard = self.turn_lock.lock().await;
        self.catch_up().await;
        self.follow_route().await;
        let target = {
            let meta = self.meta.lock().await;
            meta.active_target.clone().ok_or_else(|| {
                "no active model target set for session".to_owned()
            })?
        };
        let account = self
            .registry
            .get_account(&target.account_id)
            .map_err(|e| e.to_string())?;
        let plugin = self
            .registry
            .get_plugin(&account.plugin_id)
            .map_err(|e| e.to_string())?;
        let account_dir = self
            .registry
            .account_dir(&account.id)
            .display()
            .to_string();

        let started = Instant::now();
        let (_, _, native_session_id, _) = self
            .attach(&account.id, &plugin, &account_dir, &target, None, None)
            .await?;
        Ok(json!({
            "warmed": true,
            "accountId": account.id,
            "pluginId": plugin.manifest.id,
            "model": target.model,
            "nativeSessionId": native_session_id,
            "durationMs": started.elapsed().as_millis() as u64,
        }))
    }

    /// The metadata, for a change that does not belong to a turn.
    async fn meta_to_change(&self) -> tokio::sync::MutexGuard<'_, SessionMeta> {
        if self.is_outdated().await
            && let Ok(_guard) = self.turn_lock.try_lock()
        {
            self.catch_up().await;
        }
        self.meta.lock().await
    }

    /// True if another Omni process has gone on with this session, or a turn is just being saved.
    async fn is_outdated(&self) -> bool {
        let next_seq = self.meta.lock().await.next_seq;
        self.store.is_ahead(&self.session_id(), next_seq).unwrap_or(false)
    }

    /// If another Omni process has gone on with this session, take over what it has saved. Its
    /// events would be overwritten or written twice otherwise. Only while no turn runs.
    async fn catch_up(&self) {
        if !self.is_outdated().await {
            return;
        }
        let id = self.session_id();
        // These do not know what happened in the other process.
        for (_, harness) in self.warm.lock().await.drain() {
            harness.client.shutdown().await;
        }
        match self.store.open_session(&id) {
            Ok(meta) => *self.meta.lock().await = meta,
            Err(err) => tracing::warn!(session_id = %id, "could not load what another process has saved: {err}"),
        }
    }

    pub async fn set_title(&self, title: Option<String>) -> Result<SessionMeta, String> {
        let mut meta = self.meta_to_change().await;
        meta.title = title.and_then(|t| {
            let trimmed = t.trim();
            (!trimmed.is_empty()).then(|| trimmed.to_owned())
        });
        meta.updated_at = now_iso();
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    pub async fn set_fallback_targets(
        &self,
        targets: Vec<ModelTarget>,
    ) -> Result<SessionMeta, String> {
        let selectors = targets.iter().map(ModelTarget::to_spec).collect();
        self.set_fallback_route(selectors, targets).await
    }

    pub(crate) async fn set_fallback_route(
        &self,
        selectors: Vec<String>,
        targets: Vec<ModelTarget>,
    ) -> Result<SessionMeta, String> {
        for t in &targets {
            self.registry
                .get_account(&t.account_id)
                .map_err(|e| e.to_string())?;
        }
        self.forget_failures(None);
        let mut meta = self.meta_to_change().await;
        // The route is resolved again later. Never resurrect a replaced or cleared backup.
        meta.route_chain = meta.active_target.iter().map(ModelTarget::to_spec)
            .chain(selectors).collect();
        meta.route_options = meta.active_target.as_ref().map(|active| RouteOptions {
            effort: active.effort.clone(),
            fast_mode: Some(active.fast_mode),
            ..Default::default()
        });
        meta.fallback_targets = targets;
        meta.updated_at = now_iso();
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    /// Update the active `<account_id>/<model_id>` target mid-session.
    pub async fn set_model_target(&self, target: ModelTarget) -> Result<SessionMeta, String> {
        // Validate account exists before committing config change.
        let account = self
            .registry
            .get_account(&target.account_id)
            .map_err(|e| e.to_string())?;
        self.forget_failures(None);
        let mut meta = self.meta_to_change().await;
        let prev = meta.active_target.clone();
        meta.active_target = Some(target.clone());
        meta.route_chain.clear();
        meta.updated_at = now_iso();
        let seq = meta.next_seq;
        meta.next_seq += 1;
        let turn = meta.next_turn;
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;

        let meta_kind = if prev
            .as_ref()
            .is_some_and(|p| p.account_id != target.account_id)
        {
            MetaKind::AccountSwitched
        } else {
            MetaKind::ConfigChanged
        };
        let ev = Event::new(
            seq,
            turn,
            self.session_id(),
            EventPayload::Meta {
                kind: meta_kind,
                message: format!("target set to {}", target.to_spec()),
                detail: json!({
                    "previous": prev,
                    "current": target,
                    "pluginId": account.plugin_id,
                }),
            },
        )
        .with_origin(&target.account_id, &account.plugin_id, &target.model);
        let _ = self.store.append_event(&ev);
        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
        Ok(meta.clone())
    }

    /// Update the session's canonical `route_chain`, resolved primary `active_target`,
    /// and ordered `fallback_targets` atomically.
    pub async fn set_route(
        &self,
        route_chain: Vec<String>,
        target: ModelTarget,
        fallback_targets: Vec<ModelTarget>,
    ) -> Result<SessionMeta, String> {
        let account = self
            .registry
            .get_account(&target.account_id)
            .map_err(|e| e.to_string())?;
        for fb in &fallback_targets {
            self.registry
                .get_account(&fb.account_id)
                .map_err(|e| e.to_string())?;
        }
        self.forget_failures(None);
        let mut meta = self.meta_to_change().await;
        let (effort, fast_mode) = meta.route_defaults();
        meta.route_options = Some(RouteOptions { effort, fast_mode, ..Default::default() });
        self.move_to(&mut meta, &account.plugin_id, route_chain, target, fallback_targets)?;
        Ok(meta.clone())
    }

    /// Save where the route now leads and tell subscribers.
    fn move_to(
        &self,
        meta: &mut SessionMeta,
        plugin_id: &str,
        route_chain: Vec<String>,
        target: ModelTarget,
        fallback_targets: Vec<ModelTarget>,
    ) -> Result<(), String> {
        let prev = meta.active_target.clone();
        meta.route_chain = route_chain.clone();
        meta.active_target = Some(target.clone());
        meta.fallback_targets = fallback_targets;
        meta.updated_at = now_iso();
        let seq = meta.next_seq;
        meta.next_seq += 1;
        let turn = meta.next_turn;
        self.store.save_meta(meta).map_err(|e| e.to_string())?;

        let meta_kind = if prev
            .as_ref()
            .is_some_and(|p| p.account_id != target.account_id)
        {
            MetaKind::AccountSwitched
        } else {
            MetaKind::ConfigChanged
        };
        let ev = Event::new(
            seq,
            turn,
            self.session_id(),
            EventPayload::Meta {
                kind: meta_kind,
                message: if route_chain.is_empty() {
                    format!("target set to {}", target.to_spec())
                } else {
                    format!(
                        "route [{}] resolved to {}",
                        route_chain.join(" -> "),
                        target.to_spec()
                    )
                },
                detail: json!({
                    "previous": prev,
                    "current": target,
                    "routeChain": route_chain,
                    "pluginId": plugin_id,
                }),
            },
        )
        .with_origin(&target.account_id, plugin_id, &target.model);
        let _ = self.store.append_event(&ev);
        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
        Ok(())
    }

    /// Before a turn, move the session to wherever its route leads now. Categories, models,
    /// providers and limits may all have changed since the last turn, and a provider the session
    /// had to leave may be back. On any doubt the session stays where it is.
    async fn follow_route(&self) {
        let before = self.meta.lock().await.clone();
        if before.route_chain.is_empty() || before.active_target.is_none() {
            return;
        }
        let Some(resolve) = self.route_resolver.read().await.clone() else {
            return;
        };
        let (effort, fast_mode) = before.route_defaults();
        let resolved = resolve(RouteRequest {
            selectors: before.route_chain.clone(),
            effort,
            fast_mode,
            current: before.active_target.clone(),
        })
        .await;
        let mut targets = match resolved {
            Ok(targets) if !targets.is_empty() => targets,
            Ok(_) => return,
            Err(err) => {
                tracing::debug!(session_id = %self.session_id(), "keeping the current target: {err}");
                return;
            }
        };
        for target in &mut targets {
            before.apply_session_choices(target);
        }
        self.put_failures_last(&mut targets);
        let target = targets.remove(0);
        let Ok(account) = self.registry.get_account(&target.account_id) else {
            return;
        };

        let mut meta = self.meta.lock().await;
        // Whoever changed the session in the meantime has already decided where it goes.
        if meta.route_chain != before.route_chain
            || meta.route_options != before.route_options
            || meta.active_target != before.active_target
        {
            return;
        }
        if meta.active_target.as_ref() == Some(&target) {
            meta.fallback_targets = targets;
        } else if let Err(err) =
            self.move_to(&mut meta, &account.plugin_id, before.route_chain, target, targets)
        {
            tracing::warn!(session_id = %self.session_id(), "could not save the new target: {err}");
        }
    }

    /// Try targets that failed earlier in their usual place again: all of them, or one account's.
    pub fn forget_failures(&self, account_id: Option<&str>) {
        self.failures
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .retain(|(account, _), _| account_id.is_some_and(|id| id != account));
    }

    fn remember_failure(&self, target: &ModelTarget, kind: &ErrorKind) {
        let retry_after = match kind {
            ErrorKind::Limit | ErrorKind::Auth => Duration::from_secs(300),
            _ => Duration::from_secs(120),
        };
        self.failures.lock().unwrap_or_else(|e| e.into_inner()).insert(
            (target.account_id.clone(), target.model.clone()),
            Instant::now() + retry_after,
        );
    }

    fn put_failures_last(&self, targets: &mut [ModelTarget]) {
        let mut failures = self.failures.lock().unwrap_or_else(|e| e.into_inner());
        let now = Instant::now();
        failures.retain(|_, retry_at| *retry_at > now);
        targets.sort_by_key(|t| failures.contains_key(&(t.account_id.clone(), t.model.clone())));
    }

    pub async fn set_effort(&self, effort: Option<String>) -> Result<SessionMeta, String> {
        let mut meta = self.meta_to_change().await;
        let options = meta.route_options_mut();
        options.session_effort = effort.clone();
        if effort.is_none() {
            options.effort = None;
        }
        if let Some(target) = meta.active_target.as_mut() {
            target.effort = effort;
        }
        meta.updated_at = now_iso();
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    pub async fn set_fast_mode(&self, fast_mode: bool) -> Result<SessionMeta, String> {
        let mut meta = self.meta_to_change().await;
        meta.route_options_mut().session_fast_mode = Some(fast_mode);
        if let Some(target) = meta.active_target.as_mut() {
            target.fast_mode = fast_mode;
        }
        meta.updated_at = now_iso();
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    pub async fn set_permission_mode(&self, mode: PermissionMode) -> Result<SessionMeta, String> {
        let (snapshot, changed) = {
            let mut meta = self.meta_to_change().await;
            let changed = meta.permission_mode != mode;
            meta.permission_mode = mode.clone();
            meta.updated_at = now_iso();
            self.store.save_meta(&meta).map_err(|e| e.to_string())?;
            (meta.clone(), changed)
        };
        if changed {
            // Plugins bake permission flags/config at spawn time (e.g. Claude `--permission-prompt-tool`,
            // OpenCode `opencode.json`), so drop warm harnesses to respawn cleanly with the new policy.
            let mut warm = self.warm.lock().await;
            for (_, h) in warm.drain() {
                h.client.shutdown().await;
            }
        } else {
            let warm = self.warm.lock().await;
            for h in warm.values() {
                h.client.set_permission_mode(mode.clone()).await;
            }
        }
        Ok(snapshot)
    }

    pub async fn set_delivery_mode(&self, mode: DeliveryMode) -> Result<SessionMeta, String> {
        let mut meta = self.meta_to_change().await;
        meta.delivery_mode = mode;
        meta.updated_at = now_iso();
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    pub async fn set_system_prompt(
        &self,
        prompt: Option<SystemPromptConfig>,
    ) -> Result<SessionMeta, String> {
        let mut meta = self.meta_to_change().await;
        meta.system_prompt = prompt;
        meta.updated_at = now_iso();
        self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    /// Update the session working directory mid-session.
    ///
    /// Resolves relative/`~` paths, validates the directory exists, shuts down warm harnesses
    /// bound to the previous directory, and resets native bindings so harnesses rebind cleanly
    /// in the new directory while preserving full canonical Omni history.
    pub async fn set_cwd(&self, raw_cwd: String) -> Result<SessionMeta, String> {
        let resolved = resolve_cwd(&raw_cwd, true)?;
        let old_bindings;
        let (snapshot, ev_opt) = {
            let mut meta = self.meta_to_change().await;
            let current_resolved = resolve_cwd(&meta.cwd, false).unwrap_or_else(|_| meta.cwd.clone());
            if meta.cwd == resolved || current_resolved == resolved {
                if meta.cwd != resolved {
                    meta.cwd = resolved;
                    meta.updated_at = now_iso();
                    self.store.save_meta(&meta).map_err(|e| e.to_string())?;
                }
                return Ok(meta.clone());
            }
            let prev = meta.cwd.clone();
            meta.cwd = resolved.clone();
            old_bindings = std::mem::take(&mut meta.bindings);
            meta.updated_at = now_iso();
            let seq = meta.next_seq;
            meta.next_seq += 1;
            let turn = meta.next_turn;
            self.store.save_meta(&meta).map_err(|e| e.to_string())?;

            let ev = Event::new(
                seq,
                turn,
                self.session_id(),
                EventPayload::Meta {
                    kind: MetaKind::ConfigChanged,
                    message: format!("working directory set to {resolved}"),
                    detail: json!({
                        "previousCwd": prev,
                        "cwd": resolved,
                    }),
                },
            );
            let _ = self.store.append_event(&ev);
            (meta.clone(), Some(ev))
        };

        let mut warm = self.warm.lock().await;
        for (_, h) in warm.drain() {
            h.client.shutdown().await;
        }
        drop(warm);
        for binding in old_bindings.into_values() {
            self.let_go(binding).await;
        }

        if let Some(ev) = ev_opt {
            let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
        }
        Ok(snapshot)
    }

    /// Cancel the currently running turn, if any.
    pub async fn cancel(&self) {
        self.cancel_requested.store(true, Ordering::Release);
        let active = self.active.lock().await;
        if let Some(turn) = active.as_ref() {
            let _ = turn.client.cancel(&turn.native_session_id).await;
        }
    }

    /// Send a user prompt into the session.
    ///
    /// By default (`DeliveryMode::Inject`), if a turn is currently running:
    /// - If the active plugin supports native mid-turn steering (`capabilities.mid_turn_steer`),
    ///   Omni injects immediately without stopping the turn.
    /// - Otherwise, Omni cancels the active turn immediately, waits for it to settle and commit
    ///   its partial progress, and immediately sends the new message.
    pub async fn prompt(
        &self,
        acp_blocks: Vec<AcpContentBlock>,
    ) -> Result<SessionPromptResult, String> {
        let mut canonical_blocks: Vec<Block> =
            acp_blocks.iter().map(acp_block_to_canonical).collect();
        let mut blob_pin = None;

        let delivery_mode = self.meta.lock().await.delivery_mode.clone();

        // Check if a turn is already active when DeliveryMode::Inject is set.
        if delivery_mode == DeliveryMode::Inject {
            let steering_or_cancel = {
                let mut active = self.active.lock().await;
                if let Some(turn) = active.as_mut() {
                    if turn.supports_native_steer {
                        Some((
                            true,
                            turn.account_id.clone(),
                            turn.plugin_id.clone(),
                            turn.native_session_id.clone(),
                            Arc::clone(&turn.client),
                        ))
                    } else {
                        turn.preempted = true;
                        Some((
                            false,
                            turn.account_id.clone(),
                            turn.plugin_id.clone(),
                            turn.native_session_id.clone(),
                            Arc::clone(&turn.client),
                        ))
                    }
                } else {
                    None
                }
            };

            if let Some((can_steer, account_id, plugin_id, native_session_id, client)) =
                steering_or_cancel
            {
                if can_steer {
                    blob_pin = Some(
                        self.store
                            .externalize_blocks_pinned(&mut canonical_blocks)
                            .map_err(|e| e.to_string())?,
                    );
                    let plugin = self
                        .registry
                        .get_plugin(&plugin_id)
                        .map_err(|e| e.to_string())?;
                    let account_dir = self
                        .registry
                        .account_dir(&account_id)
                        .display()
                        .to_string();
                    let steer_res = self
                        .plugins
                        .steer(
                            &plugin,
                            &SteerParams {
                                account_dir,
                                native_session_id: native_session_id.clone(),
                                blocks: canonical_blocks.clone(),
                            },
                        )
                        .await;
                    if steer_res.is_ok() {
                        let ev = self
                            .commit_event(
                                EventPayload::User {
                                    message_id: uuid::Uuid::new_v4().to_string(),
                                    blocks: canonical_blocks,
                                    injected: true,
                                },
                                Some((&account_id, &plugin_id, "")),
                                true,
                            )
                            .await?;
                        drop(blob_pin);
                        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
                        return Ok(SessionPromptResult {
                            stop_reason: "end_turn".into(),
                            usage: None,
                            meta: Some(json!({ "omni": { "injected": true, "mode": "steer" } })),
                        });
                    }
                    // If steer failed at runtime, fall through to cancel-and-resend!
                    if let Some(turn) = self.active.lock().await.as_mut() {
                        turn.preempted = true;
                    }
                }

                // Register waiter BEFORE sending cancel to eliminate any missed-wakeup race.
                let settled = self.turn_settled.notified();
                tokio::pin!(settled);
                settled.as_mut().enable();
                if self.active.lock().await.is_some() {
                    let _ = client.cancel(&native_session_id).await;
                    let _ = tokio::time::timeout(Duration::from_secs(5), settled).await;
                }
            }
        }

        // Acquire the serialized turn lock to run the turn cleanly.
        let _guard = self.turn_lock.lock().await;
        self.cancel_requested.store(false, Ordering::Release);
        self.execute_turn(canonical_blocks, acp_blocks, blob_pin).await
    }

    async fn execute_turn(
        &self,
        mut canonical_blocks: Vec<Block>,
        raw_acp_blocks: Vec<AcpContentBlock>,
        prior_blob_pin: Option<crate::store::BlobPinGuard>,
    ) -> Result<SessionPromptResult, String> {
        self.catch_up().await;
        self.follow_route().await;
        let (primary_target, fallback_targets, route_chain) = {
            let meta = self.meta.lock().await;
            let primary = meta.active_target.clone().ok_or_else(|| {
                "no active model target set for session; call session/set_config_option(model, \"<account>/<model>\") first".to_owned()
            })?;
            (primary, meta.fallback_targets.clone(), meta.route_chain.clone())
        };

        let mut candidates: VecDeque<ModelTarget> = VecDeque::with_capacity(1 + fallback_targets.len());
        candidates.push_back(primary_target.clone());
        for fb in fallback_targets {
            if !candidates
                .iter()
                .any(|c| c.account_id == fb.account_id && c.model == fb.model)
            {
                candidates.push_back(fb);
            }
        }

        let user_summary = extract_text_summary(&canonical_blocks);
        // Setup failures belong to this prompt too, including when every provider is down.
        let turn_id = {
            let mut meta = self.meta.lock().await;
            if !user_summary.is_empty() && meta.title.is_none() {
                meta.title = Some(auto_title(&user_summary));
            }
            // Whoever goes on with an archived session wants it back.
            if let Some(mut storage) = meta.storage.take() {
                storage.archived_at = None;
                storage.archive_level = None;
                meta.storage = Some(storage).filter(|storage| !storage.is_default());
            }
            let turn = meta.next_turn;
            meta.next_turn += 1;
            turn
        };
        let _blob_pin = match prior_blob_pin {
            Some(pin) => pin,
            None => self
                .store
                .externalize_blocks_pinned(&mut canonical_blocks)
                .map_err(|e| e.to_string())?,
        };
        let primary_account = self.registry.get_account(&primary_target.account_id).ok();
        let user = self.commit_user_event(
            turn_id,
            EventPayload::User {
                message_id: uuid::Uuid::new_v4().to_string(),
                blocks: canonical_blocks,
                injected: false,
            },
            primary_account.as_ref().map(|a| (a.id.as_str(), a.plugin_id.as_str(), primary_target.model.as_str())),
        ).await?;
        drop(_blob_pin);
        let user_seq = user.seq;
        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(user)));

        let mut route = TurnRoute {
            selectors: route_chain,
            candidates,
            attempted: HashSet::new(),
            tries: 0,
            last_failover: None,
            continuing: false,
            user_seq,
            history_limit: None,
            rebuilt: HashSet::new(),
            no_pictures: HashSet::new(),
        };
        while let Some(target) = route.candidates.pop_front() {
            if self.cancel_requested.load(Ordering::Acquire) {
                return self.cancelled_turn(turn_id).await;
            }
            let target_key = (target.account_id.clone(), target.model.clone());
            if !route.attempted.insert(target_key.clone()) {
                continue;
            }
            let idx = route.tries;
            route.tries += 1;

            // 1. Resolve account/plugin, delta-seed foreign history, and ensure warm ACP harness.
            let setup: Result<(omni_protocol::AccountRecord, LoadedPlugin, Option<String>, Arc<AcpClient>, String, bool), String> = async {
                let account = self
                    .registry
                    .get_account(&target.account_id)
                    .map_err(|e| e.to_string())?;
                let plugin = self
                    .registry
                    .get_plugin(&account.plugin_id)
                    .map_err(|e| e.to_string())?;
                let account_dir = self
                    .registry
                    .account_dir(&account.id)
                    .display()
                    .to_string();

                let (preamble, client, native_session_id, system_prompt_applied) = self
                    .attach(
                        &account.id,
                        &plugin,
                        &account_dir,
                        &target,
                        (!route.continuing).then_some(user_seq),
                        route.history_limit,
                    )
                    .await?;
                Ok((account, plugin, preamble, client, native_session_id, system_prompt_applied))
            }
            .await;

            if self.cancel_requested.load(Ordering::Acquire) {
                return self.cancelled_turn(turn_id).await;
            }
            let (account, plugin, preamble, client, native_session_id, system_prompt_applied) =
                match setup {
                    Ok(v) => v,
                    Err(msg) => {
                        self.failed_attempt(turn_id, &target, &mut route, msg, Vec::new(), None).await?;
                        continue;
                    }
                };

            let trace_id = uuid::Uuid::now_v7().to_string();
            let started = Instant::now();
            self.traces.record(&RequestTrace {
                id: trace_id.clone(),
                started_at: now_iso(),
                finished_at: None,
                duration_ms: None,
                direction: "turn".into(),
                method: "session/prompt".into(),
                session_id: Some(self.session_id()),
                account_id: Some(account.id.clone()),
                plugin_id: Some(plugin.manifest.id.clone()),
                model: Some(target.model.clone()),
                status: "running".into(),
                stop_reason: None,
                input_tokens: None,
                output_tokens: None,
                summary: user_summary.clone(),
                error: None,
                payload: json!({
                    "turn": turn_id,
                    "target": target.to_spec(),
                    "seededPreamble": preamble.is_some(),
                    "failoverAttempt": idx,
                }),
            });

            if let Some(binding) = self.meta.lock().await.bindings.get_mut(&account.id) {
                binding.record_originated(user_seq);
            }

            // 3. Assemble outbound ACP prompt (prepending any preamble or fallback system prompt).
            let mut outbound_prompt = Vec::new();
            let mut newly_told = None;
            if !system_prompt_applied {
                let meta = self.meta.lock().await;
                let told = meta.bindings.get(&account.id).and_then(|b| b.told_system_prompt.clone());
                if let Some((text, digest)) = system_prompt_message(meta.system_prompt.as_ref(), told.as_deref()) {
                    outbound_prompt.push(AcpContentBlock::Text { text });
                    newly_told = Some(digest);
                }
            }
            if let Some(prefix) = preamble
                && !prefix.is_empty()
            {
                outbound_prompt.push(AcpContentBlock::Text { text: prefix });
            }
            if route.continuing {
                // The request and partial response are already in the ordered history.
                // Preserve attachments, whose history representations are only placeholders.
                outbound_prompt.extend(raw_acp_blocks.iter()
                    .filter(|block| !matches!(block, AcpContentBlock::Text { .. })).cloned());
                outbound_prompt.push(AcpContentBlock::Text {
                    text: "Continue the interrupted user request from the progress in this conversation. Do not repeat completed work. Verify the outcome of any unfinished action before retrying it. If you cannot verify a possible side effect, ask the user before repeating it.".into(),
                });
            } else {
                outbound_prompt.extend(raw_acp_blocks.clone());
            }
            let pictures_not_sent = if client.supports_pictures() {
                0
            } else {
                leave_out_pictures(&mut outbound_prompt)
            };
            if pictures_not_sent > 0 && route.no_pictures.insert(plugin.manifest.id.clone()) {
                let ev = self
                    .commit_event_for_turn(
                        turn_id,
                        EventPayload::Meta {
                            kind: MetaKind::Warning,
                            message: format!(
                                "{} can't take pictures through Omni yet. The model was told that you sent {}, but it doesn't see {}.",
                                plugin.manifest.name,
                                if pictures_not_sent == 1 { "one".into() } else { pictures_not_sent.to_string() },
                                if pictures_not_sent == 1 { "it" } else { "them" },
                            ),
                            detail: json!({ "picturesNotSent": pictures_not_sent }),
                        },
                        Some((&account.id, &plugin.manifest.id, &target.model)),
                        false,
                    )
                    .await?;
                let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
            }

            // 4. Subscribe to live ACP updates while executing the prompt.
            let (upd_tx, mut upd_rx) = mpsc::unbounded_channel::<SessionUpdateParams>();
            client.set_update_sink(Some(upd_tx)).await;

            *self.active.lock().await = Some(ActiveTurn {
                account_id: account.id.clone(),
                plugin_id: plugin.manifest.id.clone(),
                native_session_id: native_session_id.clone(),
                supports_native_steer: plugin.manifest.capabilities.mid_turn_steer,
                preempted: false,
                client: Arc::clone(&client),
            });
            *self.in_flight.write().await = Some(InFlightTurnSnapshot {
                started_at: now_iso(),
                account_id: account.id.clone(),
                plugin_id: plugin.manifest.id.clone(),
                model: target.model.clone(),
                thinking: false,
                thought: String::new(),
                text: String::new(),
                tools: Vec::new(),
            });

            // Spawn live stream processor converting ACP updates -> live broadcast + canonical events + in-flight snapshot.
            let session_id_stream = self.session_id();
            let account_id_stream = account.id.clone();
            let plugin_id_stream = plugin.manifest.id.clone();
            let model_stream = target.model.clone();
            let tx_stream = self.tx.clone();
            let in_flight_stream = Arc::clone(&self.in_flight);
            let turns_dir = self.store.paths().turns_dir();
            let turn_info = TurnInfo {
                session_id: self.session_id(),
                turn: turn_id,
                from_seq: self.meta.lock().await.next_seq,
                account_id: account.id.clone(),
                plugin_id: plugin.manifest.id.clone(),
                model: target.model.clone(),
            };
            let collector_handle = tokio::spawn(async move {
                let mut collected: Vec<EventPayload> = Vec::new();
                let mut text_buf = String::new();
                let mut thought_seen = false;
                let mut thought_buf = String::new();
                let mut tool_names: HashMap<String, String> = HashMap::new();
                let mut latest_usage: Option<TurnUsage> = None;

                let flush_text = |buf: &mut String, out: &mut Vec<EventPayload>| {
                    if !buf.is_empty() {
                        out.push(EventPayload::Text {
                            blocks: vec![Block::text(std::mem::take(buf))],
                        });
                    }
                };

                let flush_thought = |seen: &mut bool, buf: &mut String, out: &mut Vec<EventPayload>| {
                    if *seen {
                        let raw = std::mem::take(buf);
                        let trimmed = raw.trim();
                        if trimmed.is_empty() {
                            out.push(EventPayload::Thought {
                                summary: None,
                                redacted: true,
                            });
                        } else {
                            out.push(EventPayload::Thought {
                                summary: Some(trimmed.to_owned()),
                                redacted: false,
                            });
                        }
                        *seen = false;
                    }
                };

                let mut save_at = tokio::time::interval_at(tokio::time::Instant::now() + SAVE_EVERY, SAVE_EVERY);
                save_at.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
                let mut saving: Option<tokio::task::JoinHandle<Option<TurnFile>>> = None;
                let mut saved = 0;
                let mut unsaved = false;

                loop {
                    let mut notif = tokio::select! {
                        update = upd_rx.recv() => match update {
                            Some(update) => update,
                            None => break,
                        },
                        _ = save_at.tick(), if unsaved => {
                            // The stream doesn't wait for a slow disk.
                            if saving.as_ref().is_some_and(|save| !save.is_finished()) {
                                continue;
                            }
                            let mut progress = Progress { events: collected[saved..].to_vec(), unfinished: None };
                            let mut last = Vec::new();
                            flush_thought(&mut thought_seen.clone(), &mut thought_buf.clone(), &mut last);
                            flush_text(&mut text_buf.clone(), &mut last);
                            progress.unfinished = last.pop();
                            saved = collected.len();
                            unsaved = false;
                            let before = saving.take();
                            let (dir, info) = (turns_dir.clone(), turn_info.clone());
                            saving = Some(tokio::spawn(async move {
                                let file = match before {
                                    // An earlier save failed. What follows it would have a gap.
                                    Some(before) => Some(before.await.ok()??),
                                    None => None,
                                };
                                tokio::task::spawn_blocking(move || {
                                    let write = || {
                                        let mut file = file.map_or_else(|| TurnFile::create(&dir, &info), Ok)?;
                                        file.add(&progress)?;
                                        Ok::<_, std::io::Error>(file)
                                    };
                                    write()
                                        .inspect_err(|err| tracing::warn!("could not save a running turn: {err}"))
                                        .ok()
                                })
                                .await
                                .ok()?
                            }));
                            continue;
                        }
                    };
                    unsaved = true;
                    // Rewrite session_id to Omni's canonical session_id for northbound consumers.
                    notif.session_id = session_id_stream.clone();
                    notif.meta = Some(json!({
                        "omni": {
                            "accountId": account_id_stream,
                            "pluginId": plugin_id_stream,
                            "model": model_stream,
                        }
                    }));

                    match &notif.update {
                        AcpSessionUpdate::AgentMessageChunk { content } => {
                            flush_thought(&mut thought_seen, &mut thought_buf, &mut collected);
                            match content {
                                AcpContentBlock::Text { text } => {
                                    text_buf.push_str(text);
                                    if let Some(snap) = in_flight_stream.write().await.as_mut() {
                                        snap.thinking = false;
                                        snap.text.push_str(text);
                                    }
                                }
                                other => {
                                    flush_text(&mut text_buf, &mut collected);
                                    collected.push(EventPayload::Text {
                                        blocks: vec![acp_block_to_canonical(other)],
                                    });
                                }
                            }
                        }
                        AcpSessionUpdate::AgentThoughtChunk { content } => {
                            if !thought_seen {
                                flush_text(&mut text_buf, &mut collected);
                                thought_seen = true;
                            }
                            if let AcpContentBlock::Text { text } = content {
                                thought_buf.push_str(text);
                                if let Some(snap) = in_flight_stream.write().await.as_mut() {
                                    snap.thinking = true;
                                    snap.thought.push_str(text);
                                }
                            }
                        }
                        AcpSessionUpdate::ToolCall {
                            tool_call_id,
                            title,
                            kind,
                            raw_input,
                            locations,
                            ..
                        } => {
                            flush_thought(&mut thought_seen, &mut thought_buf, &mut collected);
                            flush_text(&mut text_buf, &mut collected);
                            tool_names.insert(tool_call_id.clone(), title.clone());
                            if let Some(snap) = in_flight_stream.write().await.as_mut() {
                                snap.thinking = false;
                                if let Some(existing) =
                                    snap.tools.iter_mut().find(|t| t.call_id == *tool_call_id)
                                {
                                    existing.name = title.clone();
                                    existing.status = "in_progress".into();
                                } else {
                                    snap.tools.push(InFlightToolCall {
                                        call_id: tool_call_id.clone(),
                                        name: title.clone(),
                                        status: "in_progress".into(),
                                    });
                                }
                            }
                            collected.push(EventPayload::ToolCall {
                                call_id: tool_call_id.clone(),
                                name: title.clone(),
                                kind: kind.clone(),
                                input: raw_input.clone(),
                                locations: locations.clone(),
                            });
                        }
                        AcpSessionUpdate::ToolCallUpdate {
                            tool_call_id,
                            title,
                            status,
                            raw_output,
                            content,
                            ..
                        } => {
                            if let Some(t) = title {
                                tool_names.insert(tool_call_id.clone(), t.clone());
                            }
                            if let Some(st) = status
                                && let Some(snap) = in_flight_stream.write().await.as_mut()
                            {
                                let status_str = match st {
                                    ToolStatus::Pending => "pending",
                                    ToolStatus::InProgress => "in_progress",
                                    ToolStatus::Completed => "completed",
                                    ToolStatus::Failed => "failed",
                                };
                                if let Some(existing) =
                                    snap.tools.iter_mut().find(|t| t.call_id == *tool_call_id)
                                {
                                    if let Some(t) = title {
                                        existing.name = t.clone();
                                    }
                                    existing.status = status_str.into();
                                } else {
                                    snap.tools.push(InFlightToolCall {
                                        call_id: tool_call_id.clone(),
                                        name: title.clone().unwrap_or_default(),
                                        status: status_str.into(),
                                    });
                                }
                            }
                            let terminal_status = matches!(
                                status,
                                Some(ToolStatus::Completed) | Some(ToolStatus::Failed)
                            );
                            if terminal_status {
                                flush_thought(&mut thought_seen, &mut thought_buf, &mut collected);
                                flush_text(&mut text_buf, &mut collected);
                                let (mut blocks, diff) = content
                                    .as_deref()
                                    .map(acp_tool_content_to_blocks)
                                    .unwrap_or_default();
                                if blocks.is_empty()
                                    && let Some(raw) = raw_output
                                    && !raw.is_null()
                                {
                                    let text = raw
                                        .as_str()
                                        .map(ToOwned::to_owned)
                                        .unwrap_or_else(|| raw.to_string());
                                    blocks.push(Block::text(text));
                                }
                                let st = status.clone().unwrap_or(ToolStatus::Completed);
                                let is_error = st == ToolStatus::Failed;
                                let name = tool_names
                                    .get(tool_call_id)
                                    .cloned()
                                    .unwrap_or_default();
                                collected.push(EventPayload::ToolResult {
                                    call_id: tool_call_id.clone(),
                                    name,
                                    status: st,
                                    output: blocks,
                                    diff,
                                    is_error,
                                });
                            }
                        }
                        AcpSessionUpdate::Plan { entries } => {
                            flush_thought(&mut thought_seen, &mut thought_buf, &mut collected);
                            flush_text(&mut text_buf, &mut collected);
                            collected.push(EventPayload::Plan {
                                entries: entries.clone(),
                            });
                        }
                        AcpSessionUpdate::UsageUpdate { used, size, usage } => {
                            let mut u = usage.clone().unwrap_or_default();
                            if u.context_used.is_none() {
                                u.context_used = *used;
                            }
                            if u.context_size.is_none() {
                                u.context_size = *size;
                            }
                            latest_usage = Some(u);
                        }
                        _ => {}
                    }

                    // Forward live streaming update to northbound ACP clients & dashboard immediately.
                    let _ = tx_stream.send(Arc::new(SessionBroadcast::AcpUpdate(notif)));
                }

                flush_thought(&mut thought_seen, &mut thought_buf, &mut collected);
                flush_text(&mut text_buf, &mut collected);
                let turn_file = match saving {
                    Some(save) => save.await.ok().flatten(),
                    None => None,
                };
                (collected, latest_usage, turn_file)
            });

            let prompt_res = if self.cancel_requested.load(Ordering::Acquire) {
                newly_told = None;
                Ok(cancelled_result())
            } else {
                client.prompt(native_session_id.clone(), outbound_prompt).await
            };
            if prompt_res.is_ok()
                && let Some(digest) = newly_told
                && let Some(binding) = self.meta.lock().await.bindings.get_mut(&account.id)
            {
                binding.told_system_prompt = digest;
            }

            // Close update sink and drain collector.
            client.set_update_sink(None).await;
            let (mut collected_payloads, streamed_usage, turn_file) = collector_handle
                .await
                .unwrap_or_else(|_| (Vec::new(), None, None));

            let was_preempted = {
                let mut active = self.active.lock().await;
                let p = active.as_ref().is_some_and(|a| a.preempted);
                *active = None;
                p
            };
            *self.in_flight.write().await = None;
            self.turn_settled.notify_waiters();

            let duration_ms = started.elapsed().as_millis() as i64;

            // Some harnesses report an interrupt by closing the RPC stream.
            let prompt_res = if (was_preempted || self.cancel_requested.load(Ordering::Acquire))
                && prompt_res.is_err()
            {
                Ok(cancelled_result())
            } else {
                prompt_res
            };
            match prompt_res {
                Ok(mut res) => {
                    // Touch warm harness timestamp on successful turn.
                    if let Some(h) = self.warm.lock().await.get_mut(&account.id) {
                        h.last_used = Instant::now();
                    }

                    let stop_reason = if was_preempted {
                        TurnStopReason::InterruptedForInject
                    } else {
                        TurnStopReason::from_acp_stop_reason(&res.stop_reason)
                    };
                    if route.history_limit.is_some() {
                        self.meta.lock().await.history_limit = route.history_limit;
                    }
                    let usage = res.usage.clone().or(streamed_usage);
                    collected_payloads.push(EventPayload::TurnEnd {
                        stop_reason: stop_reason.clone(),
                        usage: usage.clone(),
                    });

                    // Single batched JSONL fsync + single atomic meta save!
                    let committed = self
                        .commit_events_batch_for_turn(
                            turn_id,
                            collected_payloads,
                            Some((&account.id, &plugin.manifest.id, &target.model)),
                            true,
                            Some(&account.id),
                        )
                        .await?;
                    if let Some(file) = turn_file {
                        file.remove();
                    }
                    for ev in committed {
                        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
                    }

                    let status_str = if was_preempted || stop_reason == TurnStopReason::Cancelled {
                        "cancelled"
                    } else {
                        "ok"
                    };
                    self.traces.finish(
                        &trace_id,
                        duration_ms,
                        status_str,
                        Some(stop_reason.to_acp_stop_reason()),
                        usage.as_ref().and_then(|u| u.input_tokens).map(|v| v as i64),
                        usage.as_ref().and_then(|u| u.output_tokens).map(|v| v as i64),
                        None,
                    );

                    if was_preempted {
                        res.stop_reason = "cancelled".into();
                        res.meta = Some(json!({ "omni": { "reason": "preempted_by_inject" } }));
                    } else if route.last_failover.is_some() || route.history_limit.is_some() || pictures_not_sent > 0 {
                        let mut omni = json!({});
                        if let Some(fo) = route.last_failover {
                            omni["failover"] = fo;
                        }
                        if route.history_limit.is_some() {
                            omni["historyShortened"] = json!(true);
                        }
                        if pictures_not_sent > 0 {
                            omni["picturesNotSent"] = json!(pictures_not_sent);
                        }
                        res.meta = Some(json!({ "omni": omni }));
                    }
                    res.usage = usage;
                    return Ok(res);
                }
                Err(err) => {
                    if let Some(dead) = self.warm.lock().await.remove(&account.id) {
                        dead.client.shutdown().await;
                    }
                    let msg = err.to_string();
                    // The provider no longer has this conversation. Omni does, so start a new one
                    // from its history and send the prompt again.
                    if matches!(&err, AcpClientError::Rpc { code: RpcError::NOT_FOUND, .. })
                        && collected_payloads.is_empty()
                        && route.tries < MAX_TRIES
                        && route.rebuilt.insert(account.id.clone())
                    {
                        self.traces.finish(
                            &trace_id, duration_ms, "failover", Some("error"), None, None, Some(&msg),
                        );
                        let lost = self.meta.lock().await.bindings.remove(&account.id);
                        let event = self.commit_event_for_turn(
                            turn_id,
                            EventPayload::Meta {
                                kind: MetaKind::Warning,
                                message: format!(
                                    "`{}` no longer has this conversation; continuing from Omni's history",
                                    account.id
                                ),
                                detail: json!({ "nativeSessionId": native_session_id, "reason": msg }),
                            },
                            Some((&account.id, &plugin.manifest.id, &target.model)),
                            false,
                        ).await?;
                        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(event)));
                        if let Some(binding) = lost {
                            self.let_go(binding).await;
                        }
                        route.attempted.remove(&target_key);
                        route.candidates.push_front(target);
                        continue;
                    }
                    let outcome = self.failed_attempt(
                        turn_id, &target, &mut route, msg.clone(), collected_payloads, streamed_usage,
                    ).await;
                    if let Some(file) = turn_file {
                        file.remove();
                    }
                    self.traces.finish(
                        &trace_id,
                        duration_ms,
                        if outcome.is_ok() { "failover" } else { "error" },
                        Some("error"),
                        None,
                        None,
                        Some(&msg),
                    );
                    outcome?;
                }
            }
        }

        if self.cancel_requested.load(Ordering::Acquire) {
            return Ok(cancelled_result());
        }
        Err("all target and fallback candidates exhausted".to_owned())
    }

    async fn cancelled_turn(&self, turn: u64) -> Result<SessionPromptResult, String> {
        let event = self.commit_event_for_turn(
            turn,
            EventPayload::TurnEnd { stop_reason: TurnStopReason::Cancelled, usage: None },
            None,
            false,
        ).await?;
        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(event)));
        Ok(cancelled_result())
    }

    /// Both setup and streaming failures produce one error, followed by either a
    /// target switch or the single terminal event for this user message.
    async fn failed_attempt(
        &self,
        turn: u64,
        target: &ModelTarget,
        route: &mut TurnRoute,
        message: String,
        mut progress: Vec<EventPayload>,
        usage: Option<TurnUsage>,
    ) -> Result<(), String> {
        let kind = classify_error(&message);
        let too_long = kind == ErrorKind::ContextLimit;
        // Thoughts aren't portable. With no visible work we can resend the original
        // request. Otherwise seed both sides of the interrupted turn in order.
        let visible: Vec<_> = progress.iter().filter(|event| matches!(
            event,
            EventPayload::Text { .. } | EventPayload::ToolCall { .. } | EventPayload::ToolResult { .. }
        )).collect();
        route.continuing |= !visible.is_empty();
        if too_long {
            let added = serde_json::to_string(&visible).map_or(0, |text| text.len());
            self.shorten_and_try_again(target, route, added).await;
        } else if is_failover_error(&kind) {
            self.remember_failure(target, &kind);
            self.refresh_candidates_from_route_start(target, route).await;
        } else {
            route.candidates.clear();
        }
        let gave_up = route.tries >= MAX_TRIES && !route.candidates.is_empty();
        if gave_up {
            route.candidates.clear();
        }

        let cancelled = self.cancel_requested.load(Ordering::Acquire);
        let next = route.candidates.front().filter(|_| !cancelled);
        // When this is the end, the person gets a sentence that helps. The trace keeps the
        // provider's own words.
        let message = match next {
            None if cancelled => message,
            None if gave_up => format!(
                "Omni tried this message {MAX_TRIES} times and stopped. The last answer came from \
                 `{}`: {message}",
                target.to_spec()
            ),
            None if too_long && route.history_limit.is_some() => format!(
                "This conversation is too long for `{}`, even after Omni shortened it. Start a new \
                 conversation, send a shorter message, or choose a model that can take more.",
                target.model
            ),
            None if too_long => format!(
                "This message is too long for `{}`. Send a shorter one, or choose a model that can \
                 take more.",
                target.model
            ),
            _ => message,
        };
        progress.push(EventPayload::Error {
            kind,
            message: message.clone(),
            retryable: next.is_some(),
        });
        let mut dropped = None;
        if let Some(next) = next {
            // A failed process may have persisted only part of the turn. Rebuild
            // from canonical history if another model reuses this account.
            let mut meta = self.meta.lock().await;
            meta.active_target = Some(next.clone());
            dropped = meta.bindings.remove(&target.account_id);
        }
        if let Some(limit) = route.history_limit.filter(|_| too_long && next.is_some()) {
            progress.push(EventPayload::Meta {
                kind: MetaKind::Compacted,
                message: format!(
                    "this conversation is too long for `{}`; trying once more with a shorter history",
                    target.to_spec()
                ),
                detail: json!({ "historyLimit": limit, "reason": message }),
            });
            tracing::warn!(session_id = %self.session_id(), target = %target.to_spec(), limit,
                "conversation too long, shortening its history");
        } else if let Some(next) = next {
            progress.push(EventPayload::Meta {
                kind: MetaKind::Failover,
                message: format!("failed over {} -> {}: {message}", target.to_spec(), next.to_spec()),
                detail: json!({ "from": target, "to": next, "reason": message }),
            });
            route.last_failover = Some(json!({
                "from": target.to_spec(), "to": next.to_spec(), "reason": message,
            }));
            tracing::warn!(session_id = %self.session_id(), from = %target.to_spec(),
                to = %next.to_spec(), error = %message, "switching to fallback target");
        } else {
            // Keep a conversation worth resuming. One that never finished a turn is not: the
            // provider may not even have saved it, and resuming it would fail from now on. Nor is
            // one that is too long.
            let mut meta = self.meta.lock().await;
            if meta.bindings.get(&target.account_id).is_some_and(|b| b.synced_seq == 0 || too_long) {
                dropped = meta.bindings.remove(&target.account_id);
            }
            drop(meta);
            let stop_reason = if cancelled { TurnStopReason::Cancelled } else { TurnStopReason::Error };
            progress.push(EventPayload::TurnEnd { stop_reason, usage });
        }

        let plugin_id = self.registry.get_account(&target.account_id)
            .map(|account| account.plugin_id).unwrap_or_default();
        let events = self.commit_events_batch_for_turn(
            turn, progress, Some((&target.account_id, &plugin_id, &target.model)), false, None,
        ).await?;
        // Only now, when Omni has saved everything that happened in it.
        if let Some(binding) = dropped {
            self.let_go(binding).await;
        }
        for event in events {
            let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(event)));
        }
        if cancelled {
            route.candidates.clear();
            Ok(())
        } else if next.is_some() {
            Ok(())
        } else {
            Err(message)
        }
    }

    /// The history is too long. That is nobody's fault, and another account or model would be sent
    /// just as much. So nothing else is tried, only the same target once more with less of it. The
    /// other targets stay in line in case that try fails for another reason.
    /// `added` is the size of what this try did before it failed.
    async fn shorten_and_try_again(&self, target: &ModelTarget, route: &mut TurnRoute, added: usize) {
        let mut meta = self.meta.lock().await;
        let asked_for = meta.history_limit;
        meta.history_limit.get_or_insert(SHORT_HISTORY);
        if route.history_limit.is_some() {
            route.candidates.clear();
            return;
        }
        let known = route.continuing
            || meta.bindings.get(&target.account_id).is_some_and(|b| b.synced_seq > 0);
        // Stay on a model that was picked while this turn was running.
        let again = meta.active_target.clone().unwrap_or_else(|| target.clone());
        drop(meta);

        let mut events = self.store.read_events(&self.session_id(), None).unwrap_or_default();
        events.retain(|e| route.continuing || e.seq != route.user_seq);
        let history = transform::slice_delta(&events, None);
        let entries = transform::build_seed_entries(&transform::events_to_block_inputs(&history), None);
        // A conversation the provider already worked in also holds things that are not in Omni's
        // text, such as pictures. So there it helps to start again even if the text is short.
        let sent = added
            + transform::seed_size(&entries).min(asked_for.filter(|_| !known).unwrap_or(usize::MAX));
        let limit = (sent / 2).clamp(SHORTEST_HISTORY, SHORT_HISTORY);
        if known || limit < sent {
            route.history_limit = Some(limit);
            route.attempted.remove(&(again.account_id.clone(), again.model.clone()));
            route.candidates.push_front(again);
        } else {
            route.candidates.clear();
        }
    }

    /// Have the provider delete a conversation that this session does not use any more. Omni has
    /// saved what was sent, pictures included, and what came back. Long tool results that the
    /// provider keeps next to it stay for a while, because the history may point to them. If it
    /// fails, the clean-up tries again later.
    async fn let_go(&self, binding: AccountBinding) {
        let copy = ProviderCopy::of(&binding, &self.session_id(), &self.meta.lock().await.cwd);
        self.store.copies.let_go(&binding.account_id, &binding.native_session_id, copy.clone(), now());
        let remover = Remover {
            registry: self.registry.clone(),
            plugins: self.plugins.clone(),
            book: self.store.copies.clone(),
        };
        tokio::spawn(async move {
            let one = [(binding.native_session_id, copy)].into();
            remover.remove(&binding.account_id, &one, false).await;
        });
    }

    /// Let go of the conversations at providers that nobody has used since `before`, in milliseconds
    /// since 1970. The next message starts a new one from Omni's history. Not while a turn or a
    /// provider's process is running. The clean-up deletes them afterwards.
    pub async fn drop_idle_copies(&self, before: i64) -> Result<Vec<AccountBinding>, String> {
        let Ok(_guard) = self.turn_lock.try_lock() else {
            return Ok(vec![]);
        };
        self.catch_up().await;
        let warm = self.warm.lock().await;
        let mut meta = self.meta.lock().await;
        let dropped = idle_bindings(&meta, before, |account| warm.contains_key(account));
        if !dropped.is_empty() {
            for binding in &dropped {
                meta.bindings.remove(&binding.account_id);
            }
            self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        }
        Ok(dropped)
    }

    /// Change what the app has said about storing this session.
    pub async fn set_storage(
        &self,
        change: impl FnOnce(Option<SessionStorage>) -> Option<SessionStorage>,
    ) -> Result<SessionMeta, String> {
        let mut meta = self.meta_to_change().await;
        meta.storage = change(meta.storage.take()).filter(|storage| !storage.is_default());
        self.store.save_storage(&meta).map_err(|e| e.to_string())?;
        Ok(meta.clone())
    }

    /// Re-run the session's `route_chain` from the start on failure so any higher-priority
    /// provider/model that recovered since an earlier turn is retried first, while avoiding
    /// repeating candidates already attempted during this turn.
    async fn refresh_candidates_from_route_start(&self, failed: &ModelTarget, route: &mut TurnRoute) {
        let meta = self.meta.lock().await.clone();
        // The route or model was changed while this turn was running: continue with that.
        if meta.route_chain != route.selectors || meta.active_target.as_ref() != Some(failed) {
            route.selectors = meta.route_chain.clone();
            route.candidates =
                meta.active_target.iter().chain(&meta.fallback_targets).cloned().collect();
        }
        let mut targets = Vec::new();
        if !route.selectors.is_empty()
            && let Some(resolve) = self.route_resolver.read().await.clone()
        {
            let (effort, fast_mode) = meta.route_defaults();
            targets = resolve(RouteRequest {
                selectors: route.selectors.clone(),
                effort,
                fast_mode,
                current: None,
            })
            .await
            .unwrap_or_default();
            for target in &mut targets {
                meta.apply_session_choices(target);
            }
        }
        // Keep any remaining static fallback candidates that weren't resolved again at the tail.
        targets.extend(route.candidates.drain(..));
        self.put_failures_last(&mut targets);
        let mut seen = route.attempted.clone();
        targets.retain(|t| seen.insert((t.account_id.clone(), t.model.clone())));
        route.candidates = targets.into();
    }

    /// Bring the target's native conversation up to date with Omni's history and make sure its
    /// harness is running. Returns `(preamble, client, native_session_id, system_prompt_applied)`.
    async fn attach(
        &self,
        account_id: &str,
        plugin: &LoadedPlugin,
        account_dir: &str,
        target: &ModelTarget,
        exclude_seq: Option<u64>,
        history_limit: Option<usize>,
    ) -> Result<(Option<String>, Arc<AcpClient>, String, bool), String> {
        let mut rebuilt = false;
        loop {
            let known = {
                let meta = self.meta.lock().await;
                meta.bindings.get(account_id).is_some_and(|b| b.synced_seq > 0)
            };
            let (preamble, native_seed_id, needs_reload) = self
                .prepare_delta_seed(
                    account_id, plugin, account_dir, &target.model, exclude_seq, history_limit,
                )
                .await?;
            let expected = native_seed_id.clone();
            let (client, native_session_id, system_prompt_applied) = self
                .ensure_harness(account_id, plugin, account_dir, target, native_seed_id, needs_reload)
                .await?;
            // The provider could not resume the conversation and started an empty one, but was
            // only given what is new. Go around once more to give it the whole history.
            if known && !rebuilt && expected.as_ref() != Some(&native_session_id) {
                rebuilt = true;
                continue;
            }
            return Ok((preamble, client, native_session_id, system_prompt_applied));
        }
    }

    /// Run Omni's canonical delta slicing, plugin block transformation, and seeding.
    async fn prepare_delta_seed(
        &self,
        account_id: &str,
        plugin: &LoadedPlugin,
        account_dir: &str,
        target_model: &str,
        exclude_seq: Option<u64>,
        history_limit: Option<usize>,
    ) -> Result<(Option<String>, Option<String>, bool), String> {
        let running = {
            let warm = self.warm.lock().await;
            warm.get(account_id)
                .filter(|h| h.client.is_alive())
                .map(|h| h.native_session_id.clone())
        };
        let shortening = history_limit.is_some();
        let mut stale = None;
        let (cwd, binding, system_prompt, history_limit) = {
            let mut meta = self.meta.lock().await;
            // A conversation that never finished a turn only exists while its process runs.
            if meta.bindings.get(account_id).is_some_and(|b| {
                b.synced_seq == 0 && running.as_ref() != Some(&b.native_session_id)
            }) {
                stale = meta.bindings.remove(account_id);
            }
            (
                meta.cwd.clone(),
                meta.bindings.get(account_id).cloned(),
                meta.system_prompt.clone(),
                history_limit.or(meta.history_limit),
            )
        };

        if let Some(binding) = stale {
            self.let_go(binding).await;
        }

        // Only read events past this account's synced watermark to keep delta seeding O(delta).
        let since_seq = binding.as_ref().map(|b| b.synced_seq + 1);
        let sid = self.session_id();
        let mut recent_events = self
            .store
            .read_events(&sid, since_seq)
            .map_err(|e| e.to_string())?;
        if let Some(ex) = exclude_seq {
            recent_events.retain(|e| e.seq != ex);
        }
        let delta = transform::slice_delta(&recent_events, binding.as_ref());
        if delta.is_empty() {
            return Ok((None, binding.map(|b| b.native_session_id), false));
        }

        let inputs = transform::events_to_block_inputs(&delta);
        if inputs.is_empty() {
            return Ok((None, binding.map(|b| b.native_session_id), false));
        }

        // Ask plugin for optional per-block transforms (batched in one RPC call).
        let plugin_transforms = if plugin.manifest.capabilities.custom_block_transform {
            match self
                .plugins
                .transform_blocks(
                    plugin,
                    &TransformBlocksParams {
                        account_dir: account_dir.to_owned(),
                        target_model: target_model.to_owned(),
                        items: inputs.clone(),
                    },
                )
                .await
            {
                Ok(res) => Some(res.items),
                Err(err) => {
                    tracing::warn!(
                        plugin = %plugin.manifest.id,
                        "plugin transform_blocks failed, falling back to canonical stripper: {err}"
                    );
                    None
                }
            }
        } else {
            None
        };

        let mut entries = transform::build_seed_entries(&inputs, plugin_transforms.as_deref());
        let too_long = transform::seed_size(&entries) > LONGEST_HISTORY;
        let restarted = shortening && binding.is_none();
        if let Some(limit) = history_limit.or(too_long.then_some(SHORT_HISTORY)) {
            self.meta.lock().await.history_limit.get_or_insert(limit);
            transform::shorten(&mut entries, limit, restarted);
        }
        if entries.is_empty() {
            return Ok((None, binding.map(|b| b.native_session_id), false));
        }

        let existing_native = binding.as_ref().map(|b| b.native_session_id.clone());

        // Attempt native seeding if the plugin supports it.
        if plugin.manifest.capabilities.native_seed {
            match self
                .plugins
                .seed_session(
                    plugin,
                    &SeedSessionParams {
                        account_dir: account_dir.to_owned(),
                        cwd,
                        omni_session_id: self.session_id(),
                        native_session_id: existing_native.clone(),
                        model: target_model.to_owned(),
                        system_prompt,
                        entries: entries.clone(),
                    },
                )
                .await
            {
                Ok(SeedSessionResult::Native { native_session_id }) => {
                    // Known from here on, so that it is cleared away if its process never starts.
                    self.meta.lock().await.bindings.entry(account_id.to_owned()).or_insert_with(|| {
                        new_binding(account_id, &plugin.manifest.id, &native_session_id)
                    });
                    self.note_copy(account_id, plugin, &native_session_id).await;
                    let ev = self
                        .commit_event(
                            EventPayload::Meta {
                                kind: MetaKind::Seeded,
                                message: format!(
                                    "natively seeded {} items into `{}` ({})",
                                    entries.len(),
                                    account_id,
                                    native_session_id
                                ),
                                detail: json!({
                                    "strategy": "native",
                                    "count": entries.len(),
                                    "nativeSessionId": native_session_id,
                                }),
                            },
                            Some((account_id, &plugin.manifest.id, target_model)),
                            false,
                        )
                        .await?;
                    let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
                    return Ok((None, Some(native_session_id), true));
                }
                Ok(SeedSessionResult::Preamble { custom_preamble }) => {
                    let text = custom_preamble
                        .unwrap_or_else(|| transform::render_preamble(&entries));
                    return Ok((Some(text), existing_native, false));
                }
                Err(err) => {
                    tracing::warn!(
                        plugin = %plugin.manifest.id,
                        "native seed failed, falling back to preamble: {err}"
                    );
                }
            }
        }

        let preamble = transform::render_preamble(&entries);
        let ev = self
            .commit_event(
                EventPayload::Meta {
                    kind: MetaKind::Seeded,
                    message: format!("prepared preamble seed ({} items) for `{}`", entries.len(), account_id),
                    detail: json!({
                        "strategy": "preamble",
                        "count": entries.len(),
                    }),
                },
                Some((account_id, &plugin.manifest.id, target_model)),
                false,
            )
            .await?;
        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));

        Ok((Some(preamble), existing_native, false))
    }

    async fn ensure_harness(
        &self,
        account_id: &str,
        plugin: &LoadedPlugin,
        account_dir: &str,
        target: &ModelTarget,
        native_session_hint: Option<String>,
        needs_reload: bool,
    ) -> Result<(Arc<AcpClient>, String, bool), String> {
        let (raw_cwd, system_prompt, permission_mode, mcp_servers) = {
            let meta = self.meta.lock().await;
            (
                meta.cwd.clone(),
                meta.system_prompt.clone(),
                meta.permission_mode.clone(),
                meta.mcp_servers.clone(),
            )
        };
        // Always pass an absolute cwd to southbound ACP harnesses (OpenCode v2 rejects `.`).
        let cwd = resolve_cwd(&raw_cwd, false).unwrap_or(raw_cwd);

        // Try reusing warm harness if alive and compatible.
        if !needs_reload {
            let mut warm = self.warm.lock().await;
            if let Some(existing) = warm.get_mut(account_id) {
                let model_change_needs_respawn = existing.model != target.model
                    && (target.fast_mode || target.effort.as_deref() == Some("none"));
                if existing.client.is_alive()
                    && existing.cwd == cwd
                    && existing.system_prompt == system_prompt
                    && existing.permission_mode == permission_mode
                    && existing.fast_mode == target.fast_mode
                    && !model_change_needs_respawn
                {
                    let mut compatible = true;
                    if existing.model != target.model {
                        if let Some(cfg_id) = &existing.acp_model_config_id {
                            match existing
                                .client
                                .set_config_option(
                                    existing.native_session_id.clone(),
                                    cfg_id.clone(),
                                    target.model.clone(),
                                )
                                .await
                            {
                                Ok(res) => {
                                    // Verify the harness actually accepted the model switch
                                    // (e.g. OpenCode ignores unlisted/private custom models until
                                    // opencode.json is rewritten by prepare_spawn and respawned).
                                    let accepted = match res
                                        .config_options
                                        .iter()
                                        .find(|o| o.id == *cfg_id)
                                    {
                                        Some(opt) if !opt.current_value.is_empty() => {
                                            opt.current_value == target.model
                                                || target
                                                    .model
                                                    .ends_with(&format!("/{}", opt.current_value))
                                        }
                                        _ => true,
                                    };
                                    if accepted {
                                        existing.model = target.model.clone();
                                    } else {
                                        compatible = false;
                                    }
                                }
                                Err(_) => {
                                    compatible = false;
                                }
                            }
                        } else {
                            compatible = false;
                        }
                    }
                    if compatible && existing.effort != target.effort {
                        if let (Some(cfg_id), Some(eff)) =
                            (&existing.acp_effort_config_id, &target.effort)
                        {
                            if existing
                                .client
                                .set_config_option(
                                    existing.native_session_id.clone(),
                                    cfg_id.clone(),
                                    eff.clone(),
                                )
                                .await
                                .is_ok()
                            {
                                existing.effort = target.effort.clone();
                            } else {
                                compatible = false;
                            }
                        } else if target.effort.is_some() {
                            compatible = false;
                        }
                    }
                    if compatible {
                        existing.last_used = Instant::now();
                        return Ok((
                            Arc::clone(&existing.client),
                            existing.native_session_id.clone(),
                            existing.system_prompt_applied,
                        ));
                    }
                }
                if let Some(old) = warm.remove(account_id) {
                    old.client.shutdown().await;
                }
            }
        } else if let Some(old) = self.warm.lock().await.remove(account_id) {
            old.client.shutdown().await;
        }

        // The same goes for one whose process was just replaced, unless it has been seeded.
        let native_session_hint = if needs_reload {
            native_session_hint
        } else {
            let meta = self.meta.lock().await;
            let known = meta.bindings.get(account_id).is_some_and(|b| b.synced_seq > 0);
            native_session_hint.filter(|_| known)
        };

        // Prepare fresh spawn spec from plugin.
        let spec = self
            .plugins
            .prepare_spawn(
                plugin,
                &omni_protocol::PrepareSpawnParams {
                    account_id: account_id.to_owned(),
                    account_dir: account_dir.to_owned(),
                    session_id: self.session_id(),
                    cwd: cwd.clone(),
                    model: target.model.clone(),
                    effort: target.effort.clone(),
                    fast_mode: target.fast_mode,
                    system_prompt: system_prompt.clone(),
                    permission_mode: permission_mode.clone(),
                    mcp_servers: mcp_servers.clone(),
                    native_session_id: native_session_hint.clone(),
                },
            )
            .await
            .map_err(|e| e.to_string())?;

        if let Some(warning) = &spec.warning {
            let ev = self
                .commit_event(
                    EventPayload::Meta {
                        kind: MetaKind::Warning,
                        message: warning.clone(),
                        detail: Value::Null,
                    },
                    Some((account_id, &plugin.manifest.id, &target.model)),
                    false,
                )
                .await?;
            let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));
        }

        let forwarder = self.permission_forwarder.read().await.clone();
        let client = Arc::new(
            AcpClient::spawn(&spec, permission_mode.clone(), forwarder)
                .await
                .map_err(|e| e.to_string())?,
        );

        // Prefer attaching back onto an existing native session via ACP `session/load`.
        let native_session_id = if let Some(existing_id) = native_session_hint {
            if client.supports_load_session() {
                match client
                    .session_load(existing_id.clone(), cwd.clone(), mcp_servers.clone())
                    .await
                {
                    Ok(_) => existing_id,
                    Err(err) => {
                        tracing::warn!(
                            account = account_id,
                            native_session_id = %existing_id,
                            "session/load failed, falling back to session/new: {err}"
                        );
                        client
                            .session_new(cwd.clone(), mcp_servers.clone(), system_prompt.clone())
                            .await
                            .map_err(|e| e.to_string())?
                            .session_id
                    }
                }
            } else {
                client
                    .session_new(cwd.clone(), mcp_servers.clone(), system_prompt.clone())
                    .await
                    .map_err(|e| e.to_string())?
                    .session_id
            }
        } else {
            client
                .session_new(cwd.clone(), mcp_servers.clone(), system_prompt.clone())
                .await
                .map_err(|e| e.to_string())?
                .session_id
        };

        // Apply model / effort config options over ACP if requested by plugin.
        if let (Some(cfg_id), Some(val)) = (&spec.acp_model_config_id, &spec.acp_model_value) {
            let _ = client
                .set_config_option(native_session_id.clone(), cfg_id.clone(), val.clone())
                .await;
        }
        if let (Some(cfg_id), Some(val)) = (&spec.acp_effort_config_id, &spec.acp_effort_value) {
            let _ = client
                .set_config_option(native_session_id.clone(), cfg_id.clone(), val.clone())
                .await;
        }

        // Persist binding in SessionMeta.
        let mut unused = None;
        {
            let mut meta = self.meta.lock().await;
            let entry = meta
                .bindings
                .entry(account_id.to_owned())
                .or_insert_with(|| new_binding(account_id, &plugin.manifest.id, &native_session_id));
            if entry.native_session_id != native_session_id {
                unused = Some(entry.clone());
                // What the previous conversation had seen says nothing about this one.
                entry.native_session_id = native_session_id.clone();
                entry.synced_seq = 0;
                entry.originated_seqs.clear();
                entry.told_system_prompt = None;
            }
            entry.updated_at = now_iso();
        }

        // Prepared for this process, but it could not be resumed.
        if let Some(binding) = unused {
            self.let_go(binding).await;
        }
        self.note_copy(account_id, plugin, &native_session_id).await;

        // Saves the binding too.
        let ev = self
            .commit_event(
                EventPayload::Meta {
                    kind: MetaKind::SessionBound,
                    message: format!("bound `{account_id}` -> `{native_session_id}`"),
                    detail: json!({
                        "accountId": account_id,
                        "pluginId": plugin.manifest.id,
                        "nativeSessionId": native_session_id,
                    }),
                },
                Some((account_id, &plugin.manifest.id, &target.model)),
                false,
            )
            .await?;
        let _ = self.tx.send(Arc::new(SessionBroadcast::CanonicalEvent(ev)));

        self.warm.lock().await.insert(
            account_id.to_owned(),
            WarmHarness {
                cwd,
                model: target.model.clone(),
                effort: target.effort.clone(),
                fast_mode: target.fast_mode,
                permission_mode,
                system_prompt,
                native_session_id: native_session_id.clone(),
                acp_model_config_id: spec.acp_model_config_id,
                acp_effort_config_id: spec.acp_effort_config_id,
                system_prompt_applied: spec.system_prompt_applied,
                last_used: Instant::now(),
                client: Arc::clone(&client),
            },
        );

        Ok((client, native_session_id, spec.system_prompt_applied))
    }

    /// Remember that the provider has a conversation of this session, until it is deleted there.
    async fn note_copy(&self, account_id: &str, plugin: &LoadedPlugin, native_id: &str) {
        let binding = new_binding(account_id, &plugin.manifest.id, native_id);
        let copy = ProviderCopy::of(&binding, &self.session_id(), &self.meta.lock().await.cwd);
        let book = self.store.copies.clone();
        let _ = tokio::task::spawn_blocking(move || {
            book.note(&binding.account_id, &binding.native_session_id, copy);
        })
        .await;
    }

    async fn commit_event(
        &self,
        payload: EventPayload,
        origin: Option<(&str, &str, &str)>,
        mark_originated: bool,
    ) -> Result<Event, String> {
        let turn = self.meta.lock().await.next_turn.saturating_sub(1);
        self.commit_event_for_turn(turn, payload, origin, mark_originated)
            .await
    }

    async fn commit_event_for_turn(
        &self,
        turn: u64,
        payload: EventPayload,
        origin: Option<(&str, &str, &str)>,
        mark_originated: bool,
    ) -> Result<Event, String> {
        let mut events = self
            .commit_events_batch_for_turn(turn, vec![payload], origin, mark_originated, None)
            .await?;
        Ok(events.remove(0))
    }

    /// Record the message that starts a turn. The turn does not wait for the disk: whatever ends
    /// it syncs the same log and saves the metadata, and `open_session` recovers both from the log.
    async fn commit_user_event(
        &self,
        turn: u64,
        payload: EventPayload,
        origin: Option<(&str, &str, &str)>,
    ) -> Result<Event, String> {
        let mut meta = self.meta.lock().await;
        let ev = self.next_event(&mut meta, turn, payload, origin, false);
        let file = self.store.write_events(std::slice::from_ref(&ev)).map_err(|e| e.to_string())?;
        self.store.note_meta(&meta);
        tokio::task::spawn_blocking(move || {
            if let Some(Err(err)) = file.map(|f| f.sync_data()) {
                tracing::warn!("could not sync a session log: {err}");
            }
        });
        Ok(ev)
    }

    fn next_event(
        &self,
        meta: &mut SessionMeta,
        turn: u64,
        payload: EventPayload,
        origin: Option<(&str, &str, &str)>,
        mark_originated: bool,
    ) -> Event {
        let seq = meta.next_seq;
        meta.next_seq += 1;
        meta.updated_at = now_iso();
        let mut ev = Event::new(seq, turn, self.session_id(), payload);
        if let Some((acct, plug, model)) = origin {
            ev.account_id = Some(acct.to_owned());
            ev.plugin_id = Some(plug.to_owned());
            if !model.is_empty() {
                ev.model = Some(model.to_owned());
            }
            if mark_originated
                && let Some(binding) = meta.bindings.get_mut(acct)
            {
                binding.record_originated(seq);
            }
        }
        ev
    }

    /// Commit multiple canonical events for a turn in a single batched `fdatasync` + single `save_meta`.
    async fn commit_events_batch_for_turn(
        &self,
        turn: u64,
        payloads: Vec<EventPayload>,
        origin: Option<(&str, &str, &str)>,
        mark_originated: bool,
        advance_watermark_account: Option<&str>,
    ) -> Result<Vec<Event>, String> {
        let mut meta = self.meta.lock().await;
        let events: Vec<Event> = payloads
            .into_iter()
            .map(|payload| self.next_event(&mut meta, turn, payload, origin, mark_originated))
            .collect();

        if let Some(acct_id) = advance_watermark_account {
            let latest = meta.next_seq.saturating_sub(1);
            if let Some(binding) = meta.bindings.get_mut(acct_id) {
                binding.synced_seq = latest;
                binding.updated_at = now_iso();
            }
        }

        // Off the async threads: waiting for the disk here would hold up every other session.
        let (store, saved) = (self.store.clone(), meta.clone());
        tokio::task::spawn_blocking(move || {
            store.append_events_batch(&events)?;
            store.save_meta(&saved)?;
            Ok::<_, StoreError>(events)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
    }

    /// Replay canonical history as ACP `session/update` notifications (used by `session/load`).
    pub fn replay_as_acp_updates(&self) -> Result<Vec<SessionUpdateParams>, String> {
        let sid = self.session_id();
        let events = self
            .store
            .read_events(&sid, None)
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        for ev in events {
            match ev.payload {
                EventPayload::User { mut blocks, .. } => {
                    let _ = self.store.hydrate_blocks(&mut blocks);
                    for b in &blocks {
                        if let Some(content) = canonical_block_to_acp(b) {
                            out.push(SessionUpdateParams {
                                session_id: sid.clone(),
                                update: AcpSessionUpdate::UserMessageChunk { content },
                                meta: None,
                            });
                        }
                    }
                }
                EventPayload::Text { mut blocks } => {
                    let _ = self.store.hydrate_blocks(&mut blocks);
                    for b in &blocks {
                        if let Some(content) = canonical_block_to_acp(b) {
                            out.push(SessionUpdateParams {
                                session_id: sid.clone(),
                                update: AcpSessionUpdate::AgentMessageChunk { content },
                                meta: None,
                            });
                        }
                    }
                }
                EventPayload::Thought { summary, .. } => {
                    out.push(SessionUpdateParams {
                        session_id: sid.clone(),
                        update: AcpSessionUpdate::AgentThoughtChunk {
                            content: AcpContentBlock::Text {
                                text: summary.unwrap_or_default(),
                            },
                        },
                        meta: None,
                    });
                }
                EventPayload::ToolCall {
                    call_id,
                    name,
                    kind,
                    input,
                    locations,
                } => {
                    out.push(SessionUpdateParams {
                        session_id: sid.clone(),
                        update: AcpSessionUpdate::ToolCall {
                            status: if is_tally(&call_id) {
                                ToolStatus::Completed
                            } else {
                                ToolStatus::InProgress
                            },
                            tool_call_id: call_id,
                            title: name,
                            kind,
                            raw_input: input,
                            locations,
                            content: vec![],
                        },
                        meta: None,
                    });
                }
                EventPayload::ToolResult {
                    call_id,
                    name,
                    status,
                    output,
                    ..
                } => {
                    let raw_text: String = output
                        .iter()
                        .filter_map(transform::strip_block_to_text)
                        .collect::<Vec<_>>()
                        .join("\n");
                    out.push(SessionUpdateParams {
                        session_id: sid.clone(),
                        update: AcpSessionUpdate::ToolCallUpdate {
                            tool_call_id: call_id,
                            title: (!name.is_empty()).then_some(name),
                            kind: None,
                            status: Some(status),
                            raw_input: None,
                            raw_output: Some(Value::String(raw_text)),
                            locations: None,
                            content: None,
                        },
                        meta: None,
                    });
                }
                EventPayload::Plan { entries } => {
                    out.push(SessionUpdateParams {
                        session_id: sid.clone(),
                        update: AcpSessionUpdate::Plan { entries },
                        meta: None,
                    });
                }
                _ => {}
            }
        }
        Ok(out)
    }

    pub async fn shutdown(&self) {
        let mut warm = self.warm.lock().await;
        for (_, h) in warm.drain() {
            h.client.shutdown().await;
        }
    }
}

/// Puts a note in the place of every picture, for an agent that would drop them without a word.
/// Most apps show a person only the answer, so the model has to say it. Returns how many there were.
fn leave_out_pictures(prompt: &mut [AcpContentBlock]) -> usize {
    let mut count = 0;
    for block in prompt {
        if let AcpContentBlock::Image { mime_type, .. } = block {
            count += 1;
            *block = AcpContentBlock::Text {
                text: format!(
                    "[Note from Omni: the person sent a picture here ({mime_type}), but Omni can't pass pictures on to you yet. You don't see it. Tell them so, and don't guess what it shows.]"
                ),
            };
        }
    }
    count
}

fn extract_text_summary(blocks: &[Block]) -> String {
    let joined: String = blocks
        .iter()
        .filter_map(|b| match b {
            Block::Text { text } => Some(text.as_str()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join(" ");
    let trimmed = joined.trim();
    if trimmed.chars().count() > 140 {
        let prefix: String = trimmed.chars().take(140).collect();
        format!("{prefix}...")
    } else {
        trimmed.to_owned()
    }
}

fn auto_title(summary: &str) -> String {
    let first_line = summary.lines().next().unwrap_or(summary).trim();
    let compact: String = first_line.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.chars().count() > 64 {
        let prefix: String = compact.chars().take(63).collect();
        format!("{prefix}…")
    } else {
        compact
    }
}

fn cancelled_result() -> SessionPromptResult {
    SessionPromptResult {
        stop_reason: "cancelled".into(),
        usage: None,
        meta: None,
    }
}

fn new_binding(account_id: &str, plugin_id: &str, native_session_id: &str) -> AccountBinding {
    AccountBinding {
        account_id: account_id.to_owned(),
        plugin_id: plugin_id.to_owned(),
        native_session_id: native_session_id.to_owned(),
        synced_seq: 0,
        originated_seqs: Vec::new(),
        told_system_prompt: None,
        updated_at: now_iso(),
    }
}

fn is_failover_error(kind: &ErrorKind) -> bool {
    matches!(
        kind,
        ErrorKind::Limit | ErrorKind::Unavailable | ErrorKind::Auth | ErrorKind::Crash
    )
}

#[allow(dead_code)]
fn _keep_imports_used(_: ToolKind, _: ToolLocation) {}
