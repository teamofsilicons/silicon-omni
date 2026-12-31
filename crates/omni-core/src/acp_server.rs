//! Transport-agnostic Northbound ACP v1 + `_omni/*` JSON-RPC 2.0 server.
//!
//! Runs identically over:
//! - stdio (`omni acp`)
//! - Unix domain sockets (`~/.omni/omni.sock`)
//! - WebSockets (`ws://127.0.0.1:<port>/acp`)

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::{Duration, Instant};

use futures::future::join_all;
use omni_protocol::{
    ACP_PROTOCOL_VERSION, DeliveryMode, ImplementationInfo, InitializeResult, ModelTarget,
    OmniSessionOptions, PermissionMode, PermissionOutcome, RequestPermissionParams, RouteOptions,
    RoutingConfig, RequestPermissionResult, RpcError, RpcId, RpcMessage, RpcNotification, RpcRequest, RpcResponse,
    SessionCancelParams, SessionLoadParams, SessionLoadResult, SessionNewParams, SessionNewResult,
    SessionPromptParams, SessionSetConfigOptionParams, SessionSetConfigOptionResult,
    SessionStorage, SessionStorageOptions, SessionUpdateParams, StorageLevel, SystemPromptConfig,
    SystemPromptMode, acp_method, omni_method,
};
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{Mutex, broadcast, mpsc, oneshot};

use crate::acp_client::PermissionCallback;
use crate::conductor::{SessionBroadcast, SessionConductor};
use crate::engine::OmniEngine;
use crate::storage::janitor::CleanOptions;
use crate::storage::policy;
use crate::store::{NewSession, now_iso};
use crate::trace::{RequestTrace, kept_error, kept_params};

/// Per-connection ACP server state (tracks subscriptions and bidirectional server->client RPCs).
pub struct AcpConnection {
    engine: Arc<OmniEngine>,
    out_tx: mpsc::UnboundedSender<String>,
    /// Keyed by `Arc::as_ptr(&conductor) as usize` so session ID renames seamlessly keep
    /// the single live stream subscription without duplicating or dropping updates.
    subscribed_conductors: Arc<Mutex<HashSet<usize>>>,
    subscribed_events: Arc<AtomicBool>,
    next_server_req_id: AtomicI64,
    pending_client_requests: Arc<Mutex<HashMap<RpcId, oneshot::Sender<RpcResponse>>>>,
}

impl AcpConnection {
    pub fn new(engine: Arc<OmniEngine>, out_tx: mpsc::UnboundedSender<String>) -> Arc<Self> {
        Arc::new(Self {
            engine,
            out_tx,
            subscribed_conductors: Arc::new(Mutex::new(HashSet::new())),
            subscribed_events: Arc::new(AtomicBool::new(false)),
            next_server_req_id: AtomicI64::new(1),
            pending_client_requests: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub async fn cancel_pending_client_requests(&self) {
        self.pending_client_requests.lock().await.clear();
    }

    fn send_update(&self, update: &SessionUpdateParams) {
        if let Ok(line) = notification_line(acp_method::SESSION_UPDATE, update) {
            let _ = self.out_tx.send(line);
        }
    }

    fn send_response(&self, resp: RpcResponse) {
        if let Ok(line) = serde_json::to_string(&resp) {
            let _ = self.out_tx.send(line);
        }
    }

    /// Build a northbound bidirectional `session/request_permission` callback bound to this connection.
    /// Reads the conductor's live `session_id()` so session renames stay accurate automatically.
    fn make_permission_forwarder(
        self: &Arc<Self>,
        conductor: &Arc<SessionConductor>,
    ) -> PermissionCallback {
        let weak_conn = Arc::downgrade(self);
        let weak_cond = Arc::downgrade(conductor);
        let fallback_id = conductor.session_id();
        Arc::new(move |mut params: RequestPermissionParams| {
            let weak_conn = weak_conn.clone();
            let weak_cond = weak_cond.clone();
            let fallback_id = fallback_id.clone();
            Box::pin(async move {
                let Some(conn) = weak_conn.upgrade() else {
                    return RequestPermissionResult {
                        outcome: PermissionOutcome::Cancelled,
                    };
                };
                // Rewrite native harness session ID to current canonical Omni session ID.
                params.session_id = weak_cond
                    .upgrade()
                    .map(|c| c.session_id())
                    .unwrap_or(fallback_id);
                let seq = conn.next_server_req_id.fetch_add(1, Ordering::SeqCst);
                let rpc_id = RpcId::String(format!("omni-perm-{seq}"));
                let req = RpcRequest::new(
                    rpc_id.clone(),
                    acp_method::SESSION_REQUEST_PERMISSION,
                    serde_json::to_value(&params).ok(),
                );
                let Ok(line) = serde_json::to_string(&req) else {
                    return RequestPermissionResult {
                        outcome: PermissionOutcome::Cancelled,
                    };
                };
                let (tx, rx) = oneshot::channel();
                conn.pending_client_requests
                    .lock()
                    .await
                    .insert(rpc_id.clone(), tx);
                if conn.out_tx.send(line).is_err() {
                    conn.pending_client_requests.lock().await.remove(&rpc_id);
                    return RequestPermissionResult {
                        outcome: PermissionOutcome::Cancelled,
                    };
                }
                match tokio::time::timeout(Duration::from_secs(300), rx).await {
                    Ok(Ok(resp)) => {
                        if let Some(val) = resp.result
                            && let Ok(parsed) =
                                serde_json::from_value::<RequestPermissionResult>(val)
                        {
                            return parsed;
                        }
                        RequestPermissionResult {
                            outcome: PermissionOutcome::Cancelled,
                        }
                    }
                    _ => {
                        conn.pending_client_requests.lock().await.remove(&rpc_id);
                        RequestPermissionResult {
                            outcome: PermissionOutcome::Cancelled,
                        }
                    }
                }
            })
        })
    }

    async fn attach_permission_forwarder(self: &Arc<Self>, conductor: &Arc<SessionConductor>) {
        let cb = self.make_permission_forwarder(conductor);
        conductor.set_permission_forwarder(Some(cb)).await;
    }

    /// Handle one incoming JSON-RPC line asynchronously (non-blocking so mid-turn
    /// `session/prompt` injections, `session/cancel`, and permission responses work concurrently!).
    pub fn handle_line(self: &Arc<Self>, line: String) {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            return;
        }
        match RpcMessage::parse_line(trimmed) {
            Ok(RpcMessage::Request(req)) => {
                let conn = Arc::clone(self);
                tokio::spawn(async move {
                    let id = req.id.clone();
                    let resp = match conn.dispatch_request(req).await {
                        Ok(val) => RpcResponse::ok(id, val),
                        Err(err) => RpcResponse::err(id, err),
                    };
                    conn.send_response(resp);
                });
            }
            Ok(RpcMessage::Notification(notif)) => {
                let conn = Arc::clone(self);
                tokio::spawn(async move {
                    conn.dispatch_notification(notif).await;
                });
            }
            Ok(RpcMessage::Response(resp)) => {
                let pending = Arc::clone(&self.pending_client_requests);
                tokio::spawn(async move {
                    if let Some(tx) = pending.lock().await.remove(&resp.id) {
                        let _ = tx.send(resp);
                    }
                });
            }
            Err(err) => {
                self.send_response(RpcResponse::err(
                    0i64.into(),
                    RpcError::new(RpcError::PARSE_ERROR, err.to_string()),
                ));
            }
        }
    }

    async fn dispatch_notification(&self, notif: RpcNotification) {
        if notif.method == acp_method::SESSION_CANCEL
            && let Some(params) = notif.params
            && let Ok(parsed) = serde_json::from_value::<SessionCancelParams>(params)
            && let Ok(conductor) = self.engine.load_session(&parsed.session_id).await
        {
            conductor.cancel().await;
        }
    }

    async fn ensure_subscribed(&self, session_id: &str) {
        let Ok(conductor) = self.engine.load_session(session_id).await else {
            return;
        };
        let key = Arc::as_ptr(&conductor) as usize;
        {
            let mut set = self.subscribed_conductors.lock().await;
            if !set.insert(key) {
                return;
            }
        }
        let mut rx = conductor.subscribe();
        let out_tx = self.out_tx.clone();
        let subscribed_ref = Arc::clone(&self.subscribed_conductors);
        tokio::spawn(async move {
            loop {
                let msg = match rx.recv().await {
                    Ok(value) => value,
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                };
                if let SessionBroadcast::AcpUpdate(update) = msg.as_ref()
                    && let Ok(line) = notification_line(acp_method::SESSION_UPDATE, update)
                    && out_tx.send(line).is_err()
                {
                    break;
                }
            }
            subscribed_ref.lock().await.remove(&key);
        });
    }

    async fn dispatch_request(self: &Arc<Self>, req: RpcRequest) -> Result<Value, RpcError> {
        let started = Instant::now();
        let method = req.method.clone();
        if method != omni_method::DAEMON_SLEEP {
            self.engine.touch_activity();
        }
        let trace_method = method.clone();
        let is_auth_poll = method == omni_method::AUTH_SUBMIT
            && req
                .params
                .as_ref()
                .and_then(|p| p.pointer("/payload/poll"))
                .and_then(Value::as_bool)
                == Some(true);
        let should_trace = !is_auth_poll
            && !matches!(
                method.as_str(),
                omni_method::TRACES_LIST
                    | omni_method::PLUGINS_LIST
                    | omni_method::ACCOUNTS_LIST
                    | omni_method::ACCOUNTS_RECOMMEND
                    | omni_method::HEALTH
                    | omni_method::METRICS
                    | omni_method::SUBSCRIBE
                    | omni_method::MODELS_LIST
                    | omni_method::MODELS_CATALOG
                    | omni_method::STORAGE_GET
                    | omni_method::SESSIONS_LIST
                    | omni_method::SESSIONS_INSPECT
                    | omni_method::FS_LIST_DIRS
                    | omni_method::ROUTING_GET
                    | omni_method::ROUTING_RESOLVE
            );
        let trace_id = uuid::Uuid::now_v7().to_string();
        if should_trace {
            self.engine.traces.record(&RequestTrace {
                id: trace_id.clone(),
                started_at: now_iso(),
                finished_at: None,
                duration_ms: None,
                direction: "northbound".into(),
                method: trace_method,
                session_id: req
                    .params
                    .as_ref()
                    .and_then(|p| p.get("sessionId"))
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned),
                account_id: None,
                plugin_id: None,
                model: None,
                status: "running".into(),
                stop_reason: None,
                input_tokens: None,
                output_tokens: None,
                summary: method.clone(),
                error: None,
                payload: kept_params(req.params.as_ref()),
            });
        }

        let result = self.route_request(&method, req.params).await;

        if should_trace {
            let dur = started.elapsed().as_millis() as i64;
            match &result {
                Ok(_) => self.engine.traces.finish(&trace_id, dur, "ok", None, None, None, None),
                Err(e) => self
                    .engine
                    .traces
                    .finish(&trace_id, dur, "error", None, None, None, Some(&kept_error(&method, &e.message))),
            }
        }
        result
    }

    async fn route_request(
        self: &Arc<Self>,
        method: &str,
        params: Option<Value>,
    ) -> Result<Value, RpcError> {
        match method {
            acp_method::INITIALIZE => {
                let res = InitializeResult {
                    protocol_version: ACP_PROTOCOL_VERSION,
                    agent_capabilities: json!({
                        "loadSession": true,
                        "promptCapabilities": {
                            "image": true,
                            "audio": false,
                            "embeddedContext": true
                        },
                        "systemPrompt": {
                            "append": true,
                            "mode": { "override": true }
                        },
                        "sessionCapabilities": {
                            "load": {},
                            "list": {},
                            "resume": {},
                            "fork": {},
                            "rename": {},
                            "delete": {}
                        },
                        "_meta": {
                            "omni": {
                                "version": env!("CARGO_PKG_VERSION"),
                                "extensions": true,
                                "multiAccount": true,
                                "customSessionId": true,
                                "sessionIdRename": true,
                                "sleepMode": true,
                                "detachedTurns": true,
                                "providerCacheTtl": true,
                                "customModels": true,
                                "canonicalRouting": true,
                                "workCategories": true,
                                "replacementRules": true,
                                "failover": true,
                                "preWarm": true,
                                "permissionForwarding": true,
                                "inFlightRecovery": true,
                                "archive": true,
                                "storageProfiles": true,
                                "defaultSystemPromptMode": "overwrite",
                                "defaultPermissionMode": "allow_all",
                                "defaultDeliveryMode": "inject"
                            }
                        }
                    }),
                    agent_info: Some(ImplementationInfo {
                        name: "omni".into(),
                        version: env!("CARGO_PKG_VERSION").into(),
                        title: Some("Omni ACP Orchestrator".into()),
                    }),
                    auth_methods: vec![],
                    meta: None,
                };
                to_json(res)
            }

            acp_method::SESSION_NEW => {
                let p: SessionNewParams = parse(params)?;
                let omni_opts: OmniSessionOptions = p
                    .meta
                    .as_ref()
                    .and_then(|m| m.get("omni"))
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let storage = p
                    .meta
                    .as_ref()
                    .and_then(|m| m.pointer("/omni/storage"))
                    .map(storage_options)
                    .transpose()?
                    .map(|options| {
                        let mut storage = SessionStorage::default();
                        options.apply_to(&mut storage);
                        storage
                    })
                    .filter(|storage| !storage.is_default());

                let system_prompt = p
                    .system_prompt
                    .map(|sp| sp.into_config())
                    .or(omni_opts.system_prompt);
                let permission_mode = omni_opts.permission_mode.unwrap_or_default();
                let delivery_mode = omni_opts.delivery_mode.unwrap_or_default();
                let mut selectors: Vec<String> = Vec::new();
                if !omni_opts.models.is_empty() {
                    selectors.extend(omni_opts.models.into_iter().filter(|s| !s.trim().is_empty()));
                } else if let Some(spec) = omni_opts.model
                    && !spec.trim().is_empty()
                {
                    selectors.push(spec);
                }
                for fb_spec in omni_opts.fallback_targets {
                    if !fb_spec.trim().is_empty() {
                        selectors.push(fb_spec);
                    }
                }

                let (target, fallback_targets, route_chain, route_meta) = if !selectors.is_empty() {
                    let (primary, fallbacks, resolution) = self
                        .engine
                        .resolve_session_targets(
                            None,
                            &selectors,
                            omni_opts.effort.as_deref(),
                            omni_opts.fast_mode,
                            true,
                        )
                        .await
                        .map_err(RpcError::invalid_params)?;
                    (
                        Some(primary),
                        fallbacks,
                        selectors,
                        Some(json!({ "omni": { "route": resolution } })),
                    )
                } else {
                    (None, Vec::new(), Vec::new(), None)
                };

                if let Some(ref custom_id) = omni_opts.session_id {
                    omni_protocol::validate_session_id(custom_id)
                        .map_err(RpcError::invalid_params)?;
                }

                let conductor = self
                    .engine
                    .create_session(NewSession {
                        session_id: omni_opts.session_id,
                        title: omni_opts.title,
                        cwd: p.cwd,
                        system_prompt,
                        permission_mode,
                        delivery_mode,
                        active_target: target,
                        fallback_targets,
                        route_chain,
                        route_options: Some(RouteOptions {
                            effort: omni_opts.effort,
                            fast_mode: omni_opts.fast_mode,
                            ..Default::default()
                        }),
                        mcp_servers: p.mcp_servers,
                        storage,
                    })
                    .await
                    .map_err(|e| {
                        if e.contains("already exists") || e.contains("invalid session ID") {
                            RpcError::invalid_params(e)
                        } else {
                            RpcError::internal(e)
                        }
                    })?;

                let sid = conductor.session_id();
                self.ensure_subscribed(&sid).await;
                self.attach_permission_forwarder(&conductor).await;
                let meta = conductor.meta_snapshot().await;
                let config_options = self.engine.session_config_options(&meta).await;
                to_json(SessionNewResult {
                    session_id: sid,
                    config_options,
                    meta: route_meta,
                })
            }

            acp_method::SESSION_LOAD => {
                let p: SessionLoadParams = parse(params)?;
                let conductor = self
                    .engine
                    .load_session(&p.session_id)
                    .await
                    .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;

                // Replay persisted canonical history to the loading client before live subscription.
                let replay = conductor.replay_as_acp_updates().map_err(RpcError::internal)?;
                for update in &replay {
                    self.send_update(update);
                }
                // Also replay any currently streaming in-flight turn output so reconnects never miss partial state.
                let in_flight_updates = conductor.in_flight_as_acp_updates().await;
                for update in &in_flight_updates {
                    self.send_update(update);
                }
                self.ensure_subscribed(&p.session_id).await;
                self.attach_permission_forwarder(&conductor).await;
                let meta = conductor.meta_snapshot().await;
                let config_options = self.engine.session_config_options(&meta).await;
                to_json(SessionLoadResult {
                    config_options,
                    meta: None,
                })
            }

            acp_method::SESSION_PROMPT | omni_method::SESSION_INJECT => {
                let p: SessionPromptParams = parse(params)?;
                let conductor = self
                    .engine
                    .load_session(&p.session_id)
                    .await
                    .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                self.ensure_subscribed(&p.session_id).await;
                self.attach_permission_forwarder(&conductor).await;
                self.engine.enforce_warm_cap(5, Some(&p.session_id)).await;
                let res = conductor
                    .prompt(p.prompt)
                    .await
                    .map_err(RpcError::internal)?;
                to_json(res)
            }

            acp_method::SESSION_SET_CONFIG_OPTION => {
                let p: SessionSetConfigOptionParams = parse(params)?;
                let conductor = self
                    .engine
                    .load_session(&p.session_id)
                    .await
                    .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                let meta = match p.config_id.as_str() {
                    "model" => {
                        let before = conductor.meta_snapshot().await;
                        let accounts = self.engine.list_accounts().unwrap_or_default();
                        let is_explicit_known = p
                            .value
                            .split_once('/')
                            .is_some_and(|(a, m)| !m.is_empty() && accounts.iter().any(|acc| acc.id == a));
                        if is_explicit_known {
                            let mut target = ModelTarget::parse_spec(&p.value)
                                .map_err(RpcError::invalid_params)?;
                            if let Some(prev) = before.active_target {
                                target.effort = prev.effort;
                                target.fast_mode = prev.fast_mode;
                            }
                            conductor
                                .set_model_target(target)
                                .await
                                .map_err(RpcError::invalid_params)?
                        } else {
                            let chain = vec![p.value.clone()];
                            let (effort, fast) = before.route_defaults();
                            let (primary, fallbacks, _) = self
                                .engine
                                .resolve_session_targets(
                                    before.active_target.as_ref(),
                                    &chain,
                                    effort.as_deref(),
                                    fast,
                                    true,
                                )
                                .await
                                .map_err(RpcError::invalid_params)?;
                            let updated = conductor
                                .set_route(chain, primary, fallbacks)
                                .await
                                .map_err(RpcError::invalid_params)?;
                            self.engine.notify_state("sessions");
                            updated
                        }
                    }
                    "route" => {
                        let specs: Vec<String> = if p.value.trim().is_empty() {
                            Vec::new()
                        } else if p.value.trim_start().starts_with('[') {
                            serde_json::from_str(&p.value)
                                .map_err(|e| RpcError::invalid_params(e.to_string()))?
                        } else {
                            p.value
                                .split(',')
                                .map(|s| s.trim().to_owned())
                                .filter(|s| !s.is_empty())
                                .collect()
                        };
                        if specs.is_empty() {
                            return Err(RpcError::invalid_params(
                                "`route` requires at least one model selector or work category",
                            ));
                        }
                        let before = conductor.meta_snapshot().await;
                        let (effort, fast) = before.route_defaults();
                        let (primary, fallbacks, _) = self
                            .engine
                            .resolve_session_targets(
                                before.active_target.as_ref(),
                                &specs,
                                effort.as_deref(),
                                fast,
                                true,
                            )
                            .await
                            .map_err(RpcError::invalid_params)?;
                        let updated = conductor
                            .set_route(specs, primary, fallbacks)
                            .await
                            .map_err(RpcError::invalid_params)?;
                        self.engine.notify_state("sessions");
                        updated
                    }
                    "effort" => {
                        let normalized = p.value.trim().to_lowercase();
                        let val = match normalized.as_str() {
                            "" => None,
                            "none" | "off" => Some("none".into()),
                            "low" | "medium" | "high" | "xhigh" | "max" => Some(normalized),
                            other => {
                                let target = conductor.meta_snapshot().await.active_target;
                                let accepted = self.engine.effort_levels(target.as_ref()).await;
                                if !accepted.iter().any(|level| level == other) {
                                    return Err(RpcError::invalid_params(format!(
                                        "unknown effort `{other}`; expected one of: {}",
                                        accepted.join(", ")
                                    )));
                                }
                                Some(normalized)
                            }
                        };
                        conductor
                            .set_effort(val)
                            .await
                            .map_err(RpcError::invalid_params)?
                    }
                    "fast_mode" => {
                        let enabled = match p.value.trim().to_lowercase().as_str() {
                            "true" | "1" | "on" | "fast" => true,
                            "false" | "0" | "off" | "" => false,
                            other => {
                                return Err(RpcError::invalid_params(format!(
                                    "unknown fast_mode `{other}`; expected true or false"
                                )));
                            }
                        };
                        let updated = conductor
                            .set_fast_mode(enabled)
                            .await
                            .map_err(RpcError::internal)?;
                        self.engine.notify_state("sessions");
                        updated
                    }
                    "permission_mode" => {
                        let mode = match p.value.as_str() {
                            "allow_all" => PermissionMode::AllowAll,
                            "forward" => PermissionMode::Forward,
                            "deny_all" => PermissionMode::DenyAll,
                            other => {
                                return Err(RpcError::invalid_params(format!(
                                    "unknown permission_mode `{other}`"
                                )));
                            }
                        };
                        if mode == PermissionMode::Forward {
                            self.attach_permission_forwarder(&conductor).await;
                        }
                        conductor
                            .set_permission_mode(mode)
                            .await
                            .map_err(RpcError::internal)?
                    }
                    "delivery_mode" => {
                        let mode = match p.value.as_str() {
                            "inject" => DeliveryMode::Inject,
                            "queue" => DeliveryMode::Queue,
                            other => {
                                return Err(RpcError::invalid_params(format!(
                                    "unknown delivery_mode `{other}`"
                                )));
                            }
                        };
                        conductor
                            .set_delivery_mode(mode)
                            .await
                            .map_err(RpcError::internal)?
                    }
                    "system_prompt" => {
                        let mode = conductor
                            .meta_snapshot()
                            .await
                            .system_prompt
                            .map(|sp| sp.mode)
                            .unwrap_or_default();
                        let sp = (!p.value.is_empty()).then_some(SystemPromptConfig {
                            mode,
                            text: p.value,
                        });
                        conductor
                            .set_system_prompt(sp)
                            .await
                            .map_err(RpcError::internal)?
                    }
                    "system_prompt_mode" => {
                        let mode = match p.value.as_str() {
                            "overwrite" => SystemPromptMode::Overwrite,
                            "append" => SystemPromptMode::Append,
                            other => {
                                return Err(RpcError::invalid_params(format!(
                                    "unknown system_prompt_mode `{other}`"
                                )));
                            }
                        };
                        let text = conductor
                            .meta_snapshot()
                            .await
                            .system_prompt
                            .map(|sp| sp.text)
                            .unwrap_or_default();
                        let sp = (!text.is_empty()).then_some(SystemPromptConfig { mode, text });
                        conductor
                            .set_system_prompt(sp)
                            .await
                            .map_err(RpcError::internal)?
                    }
                    "cwd" => {
                        let updated = conductor
                            .set_cwd(p.value)
                            .await
                            .map_err(RpcError::invalid_params)?;
                        self.engine.notify_state("sessions");
                        updated
                    }
                    "title" => {
                        let updated = conductor
                            .set_title((!p.value.trim().is_empty()).then_some(p.value))
                            .await
                            .map_err(RpcError::internal)?;
                        self.engine.notify_state("sessions");
                        updated
                    }
                    "fallback_targets" => {
                        let specs: Vec<String> = if p.value.trim().is_empty() {
                            Vec::new()
                        } else if p.value.trim_start().starts_with('[') {
                            serde_json::from_str(&p.value)
                                .map_err(|e| RpcError::invalid_params(e.to_string()))?
                        } else {
                            p.value
                                .split(',')
                                .map(|s| s.trim().to_owned())
                                .filter(|s| !s.is_empty())
                                .collect()
                        };
                        let targets = if specs.is_empty() {
                            Vec::new()
                        } else {
                            let existing_target = conductor.meta_snapshot().await.active_target;
                            let prev_effort = existing_target.as_ref().and_then(|t| t.effort.clone());
                            let prev_fast = existing_target.as_ref().map(|t| t.fast_mode);
                            let res = self
                                .engine
                                .resolve_route_fast(None, &specs, prev_effort.as_deref(), prev_fast, false)
                                .await
                                .map_err(RpcError::invalid_params)?;
                            if !res.matched {
                                return Err(RpcError::invalid_params(
                                    res.error.unwrap_or_else(|| "no fallback targets matched".into()),
                                ));
                            }
                            res.candidates
                                .into_iter()
                                .map(|c| ModelTarget {
                                    account_id: c.account_id,
                                    model: c.model,
                                    effort: c.effort,
                                    fast_mode: c.fast_mode,
                                })
                                .collect()
                        };
                        let updated = conductor
                            .set_fallback_route(specs, targets)
                            .await
                            .map_err(RpcError::invalid_params)?;
                        self.engine.notify_state("sessions");
                        updated
                    }
                    other => {
                        return Err(RpcError::invalid_params(format!(
                            "unknown configId `{other}`"
                        )));
                    }
                };
                let config_options = self.engine.session_config_options(&meta).await;
                to_json(SessionSetConfigOptionResult { config_options })
            }

            // ---- `_omni/*` extension methods ----
            omni_method::HEALTH => {
                let default_cwd = std::env::current_dir()
                    .ok()
                    .map(|p| p.display().to_string())
                    .unwrap_or_else(|| ".".into());
                let home_dir = std::env::var("HOME").ok();
                let metrics = self.engine.metrics().await;
                Ok(json!({
                    "ok": true,
                    "version": env!("CARGO_PKG_VERSION"),
                    "omniHome": self.engine.paths.root.display().to_string(),
                    "socketPath": self.engine.paths.socket_path().display().to_string(),
                    "uptimeSecs": self.engine.started_at.elapsed().as_secs(),
                    "powerState": self.engine.power_state(),
                    "connectedClients": self.engine.connected_clients(),
                    "idleSecs": self.engine.idle_elapsed().as_secs(),
                    "sleepAfterSecs": self.engine.sleep_after_secs(),
                    "sleepingSince": self.engine.sleeping_since(),
                    "warmHarnesses": metrics["warmHarnesses"],
                    "warmPlugins": metrics["warmPlugins"],
                    "busySessions": metrics["busySessions"],
                    "defaultCwd": default_cwd,
                    "homeDir": home_dir,
                }))
            }

            omni_method::DAEMON_SLEEP => {
                let force = params
                    .as_ref()
                    .and_then(|p| p.get("force"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                // Allow a single CLI/admin caller to put an otherwise-idle daemon to sleep.
                let allow_connected = force || self.engine.connected_clients() <= 1;
                self.engine
                    .enter_sleep(allow_connected)
                    .await
                    .map_err(RpcError::invalid_params)
            }

            omni_method::SUBSCRIBE => {
                if !self
                    .subscribed_events
                    .swap(true, std::sync::atomic::Ordering::SeqCst)
                {
                    let mut rx = self.engine.subscribe_dashboard();
                    let out_tx = self.out_tx.clone();
                    tokio::spawn(async move {
                        loop {
                            let ev = match rx.recv().await {
                                Ok(value) => value,
                                Err(broadcast::error::RecvError::Lagged(_)) => continue,
                                Err(broadcast::error::RecvError::Closed) => break,
                            };
                            // Forward Omni state/canonical events as `_omni/event` notifications;
                            // ACP `session/update` already streams separately for subscribed sessions.
                            if !matches!(ev, crate::engine::DashboardEvent::AcpStreamUpdate { .. })
                            {
                                let notif = RpcNotification::new(
                                    omni_method::EVENT,
                                    serde_json::to_value(ev).ok(),
                                );
                                if let Ok(line) = serde_json::to_string(&notif)
                                    && out_tx.send(line).is_err()
                                {
                                    break;
                                }
                            }
                        }
                    });
                }
                Ok(json!({ "subscribed": true }))
            }

            omni_method::PLUGINS_LIST => {
                let force = params
                    .as_ref()
                    .and_then(|p| p.get("force"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                to_json(
                    self.engine
                        .list_plugins_detailed_cached(force)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::PLUGINS_INSTALL => {
                let p: Value = params.unwrap_or(Value::Null);
                let source = p
                    .get("source")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `source`"))?;
                to_json(
                    self.engine
                        .install_plugin(source)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::PLUGINS_REMOVE => {
                let p: Value = params.unwrap_or(Value::Null);
                let id = p
                    .get("pluginId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `pluginId`"))?;
                self.engine
                    .remove_plugin(id)
                    .await
                    .map_err(RpcError::internal)?;
                Ok(json!({ "ok": true }))
            }

            omni_method::PLUGINS_ACTIONS => {
                let p: Value = params.unwrap_or(Value::Null);
                let id = p
                    .get("pluginId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `pluginId`"))?;
                to_json(
                    self.engine
                        .plugin_actions(id)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::PLUGINS_RUN_ACTION => {
                let p: Value = params.unwrap_or(Value::Null);
                let plugin_id = p
                    .get("pluginId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `pluginId`"))?;
                let action_id = p
                    .get("actionId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `actionId`"))?
                    .to_owned();
                let account_id = p.get("accountId").and_then(Value::as_str);
                let payload = p.get("payload").cloned().unwrap_or(Value::Null);
                to_json(
                    self.engine
                        .run_plugin_action(plugin_id, action_id, account_id, payload)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::ACCOUNTS_LIST => {
                let include_auth = params
                    .as_ref()
                    .and_then(|p| p.get("includeAuth"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                let accounts = self.engine.list_accounts().map_err(RpcError::internal)?;
                if !include_auth {
                    to_json(accounts)
                } else {
                    let futs = accounts.into_iter().map(|acct| async move {
                        let mut obj = serde_json::to_value(&acct)
                            .map_err(|e| RpcError::internal(e.to_string()))?;
                        if let Some(map) = obj.as_object_mut() {
                            match self.engine.auth_status(&acct.id).await {
                                Ok(report) => {
                                    map.insert(
                                        "auth".into(),
                                        serde_json::to_value(report).unwrap_or(Value::Null),
                                    );
                                }
                                Err(err) => {
                                    map.insert("authError".into(), Value::String(err));
                                }
                            }
                        }
                        Ok::<Value, RpcError>(obj)
                    });
                    let mut out = Vec::new();
                    for res in join_all(futs).await {
                        out.push(res?);
                    }
                    Ok(Value::Array(out))
                }
            }

            omni_method::ACCOUNTS_CREATE => {
                let p: Value = params.unwrap_or(Value::Null);
                let id = p
                    .get("id")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `id`"))?
                    .to_owned();
                let plugin_id = p
                    .get("pluginId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `pluginId`"))?
                    .to_owned();
                let label = p.get("label").and_then(Value::as_str).map(ToOwned::to_owned);
                to_json(
                    self.engine
                        .create_account(id, plugin_id, label)
                        .map_err(RpcError::invalid_params)?,
                )
            }

            omni_method::ACCOUNTS_DELETE => {
                let p: Value = params.unwrap_or(Value::Null);
                let id = p
                    .get("accountId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `accountId`"))?;
                self.engine
                    .delete_account(id)
                    .map_err(RpcError::invalid_params)?;
                Ok(json!({ "ok": true }))
            }

            omni_method::AUTH_METHODS => {
                let p: Value = params.unwrap_or(Value::Null);
                let plugin_id = p
                    .get("pluginId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `pluginId`"))?;
                to_json(
                    self.engine
                        .auth_methods_for_plugin(plugin_id)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::AUTH_STATUS => {
                let p: Value = params.unwrap_or(Value::Null);
                let account_id = p
                    .get("accountId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `accountId`"))?;
                to_json(
                    self.engine
                        .auth_status(account_id)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::AUTH_START => {
                let p: Value = params.unwrap_or(Value::Null);
                let account_id = p
                    .get("accountId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `accountId`"))?;
                let slot = p
                    .get("slot")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `slot`"))?
                    .to_owned();
                let method_id = p
                    .get("methodId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `methodId`"))?
                    .to_owned();
                to_json(
                    self.engine
                        .auth_start(account_id, slot, method_id)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::AUTH_SUBMIT => {
                let p: Value = params.unwrap_or(Value::Null);
                let account_id = p
                    .get("accountId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `accountId`"))?;
                let step_id = p
                    .get("stepId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `stepId`"))?
                    .to_owned();
                let payload = p.get("payload").cloned().unwrap_or(Value::Null);
                to_json(
                    self.engine
                        .auth_submit(account_id, step_id, payload)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::AUTH_LOGOUT => {
                let p: Value = params.unwrap_or(Value::Null);
                let account_id = p
                    .get("accountId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `accountId`"))?;
                let slot = p.get("slot").and_then(Value::as_str).map(ToOwned::to_owned);
                self.engine
                    .auth_logout(account_id, slot)
                    .await
                    .map_err(RpcError::internal)
            }

            omni_method::LIMITS_GET => {
                let account_id = params
                    .as_ref()
                    .and_then(|p| p.get("accountId"))
                    .and_then(Value::as_str);
                let force = params
                    .as_ref()
                    .and_then(|p| p.get("force"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                to_json(
                    self.engine
                        .limits_cached(account_id, force)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::ACCOUNTS_RECOMMEND => {
                let plugin_id = params
                    .as_ref()
                    .and_then(|p| p.get("pluginId"))
                    .and_then(Value::as_str);
                let force = params
                    .as_ref()
                    .and_then(|p| p.get("force"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                self.engine
                    .recommend_account(plugin_id, force)
                    .await
                    .map_err(RpcError::internal)
            }

            omni_method::METRICS => Ok(self.engine.metrics().await),

            omni_method::MODELS_LIST => {
                let account_id = params
                    .as_ref()
                    .and_then(|p| p.get("accountId"))
                    .and_then(Value::as_str);
                let force = params
                    .as_ref()
                    .and_then(|p| p.get("force"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                to_json(
                    self.engine
                        .list_models_cached(account_id, force)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::MODELS_CATALOG => {
                let account_id = params
                    .as_ref()
                    .and_then(|p| p.get("accountId"))
                    .and_then(Value::as_str);
                let force = params
                    .as_ref()
                    .and_then(|p| p.get("force"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                to_json(
                    self.engine
                        .list_models_catalog(account_id, force)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::SESSIONS_LIST => to_json(
                self.engine
                    .list_sessions()
                    .await
                    .map_err(RpcError::internal)?,
            ),

            omni_method::SESSIONS_INSPECT => {
                let p: Value = params.unwrap_or(Value::Null);
                let session_id = p
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `sessionId`"))?;
                let conductor = self
                    .engine
                    .load_session(session_id)
                    .await
                    .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                // Automatically subscribe the inspecting ACP client to live `session/update` chunks!
                self.ensure_subscribed(session_id).await;
                let meta = conductor.meta_snapshot().await;
                let busy = conductor.is_busy().await;
                let in_flight = conductor.in_flight_snapshot().await;
                let events = self
                    .engine
                    .read_session_events(session_id, None)
                    .map_err(RpcError::internal)?;
                Ok(json!({
                    "meta": meta,
                    "busy": busy,
                    "inFlight": in_flight,
                    "events": events,
                }))
            }

            omni_method::SESSIONS_DELETE => {
                let p: Value = params.unwrap_or(Value::Null);
                let session_id = p
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `sessionId`"))?;
                // Provider conversations go in any case. `everywhere` waits for them and says which
                // ones a provider still has.
                let wait = p.get("everywhere").and_then(Value::as_bool).unwrap_or(false);
                let left = self
                    .engine
                    .delete_session(session_id, wait)
                    .await
                    .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                let mut result = json!({ "ok": true, "sessionId": session_id });
                if wait {
                    result["notDeleted"] = json!(left);
                }
                Ok(result)
            }

            omni_method::SESSIONS_ARCHIVE => {
                let p = params.unwrap_or(Value::Null);
                let level = match p.get("level").and_then(Value::as_str) {
                    Some(name) => Some(StorageLevel::parse(name).map_err(RpcError::invalid_params)?),
                    None => None,
                };
                self.engine
                    .archive_session(session_id_in(&p)?, level)
                    .await
                    .map_err(session_error)
            }

            omni_method::SESSIONS_UNARCHIVE => {
                let p = params.unwrap_or(Value::Null);
                let meta = self
                    .engine
                    .unarchive_session(session_id_in(&p)?)
                    .await
                    .map_err(session_error)?;
                Ok(json!({ "ok": true, "sessionId": meta.session_id, "storage": meta.storage }))
            }

            omni_method::SESSIONS_STORAGE => {
                let p = params.unwrap_or(Value::Null);
                let options = storage_options(&p["storage"])?;
                let meta = self
                    .engine
                    .change_storage(session_id_in(&p)?, |storage| options.apply_to(storage))
                    .await
                    .map_err(session_error)?;
                Ok(json!({
                    "ok": true,
                    "sessionId": meta.session_id,
                    "storage": meta.storage.unwrap_or_default(),
                }))
            }

            omni_method::STORAGE_GET => Ok(self.engine.storage_report().await),

            omni_method::STORAGE_SET => {
                let config = params.as_ref().map_or(&Value::Null, |p| &p["config"]);
                self.engine.set_storage_config(config).await.map_err(RpcError::invalid_params)
            }

            omni_method::STORAGE_APPLY => {
                let is = |key: &str| {
                    params.as_ref().and_then(|p| p.get(key)).and_then(Value::as_bool).unwrap_or(false)
                };
                let options = CleanOptions { dry_run: is("dryRun"), past: is("past"), exact: true };
                to_json(self.engine.clean_storage(options).await)
            }

            omni_method::STORAGE_UNPACK => {
                let id = params.as_ref().and_then(|p| p.get("sessionId")).and_then(Value::as_str);
                let count = self.engine.unpack_sessions(id).await.map_err(session_error)?;
                Ok(json!({ "ok": true, "unpacked": count }))
            }

            omni_method::SESSIONS_FORK => {
                let p: Value = params.unwrap_or(Value::Null);
                let source_id = p
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `sessionId`"))?;
                let new_session_id = p
                    .get("newSessionId")
                    .and_then(Value::as_str)
                    .map(|s| s.trim().to_owned())
                    .filter(|s| !s.is_empty());
                if let Some(ref custom_id) = new_session_id {
                    omni_protocol::validate_session_id(custom_id)
                        .map_err(RpcError::invalid_params)?;
                }
                let at_seq = p.get("atSeq").and_then(Value::as_u64);
                let new_cwd = p.get("cwd").and_then(Value::as_str).map(ToOwned::to_owned);
                let new_title = p.get("title").and_then(Value::as_str).map(ToOwned::to_owned);
                let new_target = match p.get("model").and_then(Value::as_str) {
                    Some(spec) if !spec.trim().is_empty() => {
                        let effort = p.get("effort").and_then(Value::as_str);
                        let fast = p.get("fastMode").and_then(Value::as_bool);
                        let (primary, _, _) = self
                            .engine
                            .resolve_session_targets(None, &[spec.to_owned()], effort, fast, true)
                            .await
                            .map_err(RpcError::invalid_params)?;
                        Some(primary)
                    }
                    _ => None,
                };
                let conductor = self
                    .engine
                    .fork_session(
                        source_id,
                        new_session_id,
                        at_seq,
                        new_cwd,
                        new_target,
                        new_title,
                    )
                    .await
                    .map_err(|e| {
                        if e.contains("already exists") || e.contains("invalid session ID") {
                            RpcError::invalid_params(e)
                        } else {
                            RpcError::internal(e)
                        }
                    })?;
                let sid = conductor.session_id();
                self.ensure_subscribed(&sid).await;
                self.attach_permission_forwarder(&conductor).await;
                let meta = conductor.meta_snapshot().await;
                let config_options = self.engine.session_config_options(&meta).await;
                Ok(json!({
                    "sessionId": sid,
                    "meta": meta,
                    "configOptions": config_options,
                }))
            }

            omni_method::SESSIONS_RENAME => {
                let p: Value = params.unwrap_or(Value::Null);
                let session_id = p
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `sessionId`"))?;
                let new_session_id = p
                    .get("newSessionId")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty());
                let title_opt = p.get("title").and_then(Value::as_str).map(ToOwned::to_owned);

                if new_session_id.is_none() && title_opt.is_none() {
                    return Err(RpcError::invalid_params(
                        "provide `newSessionId` and/or `title`",
                    ));
                }

                let mut effective_id = session_id.to_owned();
                let mut previous_id: Option<String> = None;
                let mut meta = if let Some(target_id) = new_session_id {
                    omni_protocol::validate_session_id(target_id)
                        .map_err(RpcError::invalid_params)?;
                    let renamed = self
                        .engine
                        .rename_session_id(session_id, target_id)
                        .await
                        .map_err(|e| {
                            if e.contains("not found") {
                                RpcError::new(RpcError::NOT_FOUND, e)
                            } else if e.contains("already exists")
                                || e.contains("invalid session ID")
                                || e.contains("while a turn is")
                            {
                                RpcError::invalid_params(e)
                            } else {
                                RpcError::internal(e)
                            }
                        })?;
                    if renamed.session_id != session_id {
                        previous_id = Some(session_id.to_owned());
                    }
                    effective_id = renamed.session_id.clone();
                    renamed
                } else {
                    let conductor = self
                        .engine
                        .load_session(session_id)
                        .await
                        .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                    conductor.meta_snapshot().await
                };

                if let Some(title) = title_opt {
                    let conductor = self
                        .engine
                        .load_session(&effective_id)
                        .await
                        .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                    meta = conductor
                        .set_title(Some(title))
                        .await
                        .map_err(RpcError::internal)?;
                    self.engine.notify_state("sessions");
                }

                Ok(json!({
                    "sessionId": effective_id,
                    "previousSessionId": previous_id,
                    "meta": meta,
                }))
            }

            omni_method::SESSIONS_WARM => {
                let p: Value = params.unwrap_or(Value::Null);
                let session_id = p
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `sessionId`"))?;
                let conductor = self
                    .engine
                    .load_session(session_id)
                    .await
                    .map_err(|e| RpcError::new(RpcError::NOT_FOUND, e))?;
                self.ensure_subscribed(session_id).await;
                self.attach_permission_forwarder(&conductor).await;
                self.engine.enforce_warm_cap(5, Some(session_id)).await;
                conductor.warm().await.map_err(RpcError::internal)
            }

            omni_method::ROUTING_GET => to_json(self.engine.get_routing_config()),

            omni_method::ROUTING_UPDATE => {
                let raw = params.unwrap_or(Value::Null);
                let cfg_val = raw.get("config").cloned().unwrap_or(raw);
                let cfg: RoutingConfig = serde_json::from_value(cfg_val)
                    .map_err(|e| RpcError::invalid_params(e.to_string()))?;
                to_json(
                    self.engine
                        .update_routing_config(cfg)
                        .map_err(RpcError::invalid_params)?,
                )
            }

            omni_method::ROUTING_RESOLVE => {
                let p = params.unwrap_or(Value::Null);
                let mut selectors: Vec<String> = Vec::new();
                if let Some(arr) = p
                    .get("selectors")
                    .or_else(|| p.get("models"))
                    .and_then(Value::as_array)
                {
                    for item in arr {
                        if let Some(s) = item.as_str()
                            && !s.trim().is_empty()
                        {
                            selectors.push(s.trim().to_owned());
                        }
                    }
                }
                if selectors.is_empty()
                    && let Some(q) = p
                        .get("query")
                        .or_else(|| p.get("model"))
                        .and_then(Value::as_str)
                {
                    let trimmed = q.trim();
                    if !trimmed.is_empty() {
                        if trimmed.contains(',') {
                            selectors.extend(
                                trimmed
                                    .split(',')
                                    .map(|s| s.trim().to_owned())
                                    .filter(|s| !s.is_empty()),
                            );
                        } else {
                            selectors.push(trimmed.to_owned());
                        }
                    }
                }
                let effort = p.get("effort").and_then(Value::as_str);
                let fast = p.get("fastMode").and_then(Value::as_bool);
                let advance_rr = p
                    .get("advanceRoundRobin")
                    .and_then(Value::as_bool)
                    .unwrap_or(false);
                to_json(
                    self.engine
                        .resolve_route_fast(None, &selectors, effort, fast, advance_rr)
                        .await
                        .map_err(RpcError::invalid_params)?,
                )
            }

            omni_method::ROUTING_SYNC => {
                let url = params
                    .as_ref()
                    .and_then(|p| p.get("url"))
                    .and_then(Value::as_str);
                to_json(
                    self.engine
                        .sync_routing_categories(url)
                        .await
                        .map_err(RpcError::internal)?,
                )
            }

            omni_method::ROUTING_RESET_CATEGORY => {
                let p = params.unwrap_or(Value::Null);
                let category_id = p
                    .get("categoryId")
                    .and_then(Value::as_str)
                    .ok_or_else(|| RpcError::invalid_params("missing `categoryId`"))?;
                to_json(
                    self.engine
                        .reset_routing_category(category_id)
                        .map_err(RpcError::invalid_params)?,
                )
            }

            omni_method::TRACES_LIST => {
                let session_id = params
                    .as_ref()
                    .and_then(|p| p.get("sessionId"))
                    .and_then(Value::as_str);
                let limit = params
                    .as_ref()
                    .and_then(|p| p.get("limit"))
                    .and_then(Value::as_u64)
                    .unwrap_or(100) as usize;
                to_json(self.engine.traces.list(session_id, limit))
            }

            omni_method::FS_LIST_DIRS => {
                let raw_path = params
                    .as_ref()
                    .and_then(|p| p.get("path"))
                    .and_then(Value::as_str)
                    .unwrap_or("");
                let show_hidden = params
                    .as_ref()
                    .and_then(|p| p.get("showHidden"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false);

                let home = std::env::var("HOME").ok();
                let default_cwd = std::env::current_dir()
                    .ok()
                    .map(|p| p.display().to_string())
                    .or_else(|| home.clone())
                    .unwrap_or_else(|| "/".into());

                let seed = if raw_path.trim().is_empty() {
                    default_cwd.clone()
                } else {
                    raw_path.to_owned()
                };
                let resolved_str = crate::conductor::resolve_cwd(&seed, false)
                    .map_err(RpcError::invalid_params)?;
                let mut dir = PathBuf::from(&resolved_str);
                if dir.is_file()
                    && let Some(parent) = dir.parent()
                {
                    dir = parent.to_path_buf();
                }
                if !dir.is_dir() {
                    return Err(RpcError::invalid_params(format!(
                        "directory does not exist: {}",
                        dir.display()
                    )));
                }

                let read = std::fs::read_dir(&dir)
                    .map_err(|e| RpcError::internal(format!("cannot read {}: {e}", dir.display())))?;
                let mut entries: Vec<(String, String)> = Vec::new();
                for item in read.flatten() {
                    let fname = item.file_name();
                    let Some(name) = fname.to_str() else {
                        continue;
                    };
                    if !show_hidden && name.starts_with('.') {
                        continue;
                    }
                    let path = item.path();
                    if path.is_dir() {
                        entries.push((name.to_owned(), path.display().to_string()));
                    }
                }
                entries.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
                entries.truncate(500);

                let parent = dir.parent().map(|p| p.display().to_string());
                let json_entries: Vec<Value> = entries
                    .into_iter()
                    .map(|(name, path)| json!({ "name": name, "path": path }))
                    .collect();

                Ok(json!({
                    "path": dir.display().to_string(),
                    "parent": parent,
                    "home": home,
                    "defaultCwd": default_cwd,
                    "entries": json_entries,
                }))
            }

            _ => Err(RpcError::method_not_found(method)),
        }
    }
}

/// Serve a line-delimited ACP JSON-RPC 2.0 stream over any `AsyncRead`/`AsyncWrite` pair
/// (stdio, Unix domain socket, or in-memory duplex for tests).
///
/// Client disconnects tear down the socket immediately without aborting in-flight
/// `session/prompt` turns: work completes detached in the background, commits to the
/// canonical session store, and stays ready on warm harnesses for instant reconnect.
pub async fn serve_acp_stream<R, W>(
    engine: Arc<OmniEngine>,
    reader: R,
    mut writer: W,
) -> std::io::Result<()>
where
    R: AsyncBufRead + Unpin,
    W: AsyncWrite + Unpin + Send + 'static,
{
    let client_guard = engine.register_client();
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let conn = AcpConnection::new(engine, out_tx);

    let write_task = tokio::spawn(async move {
        while let Some(mut line) = out_rx.recv().await {
            line.push('\n');
            // Whatever else is ready goes out in the same write.
            while line.len() < 64 * 1024
                && let Ok(next) = out_rx.try_recv()
            {
                line.push_str(&next);
                line.push('\n');
            }
            if writer.write_all(line.as_bytes()).await.is_err() {
                break;
            }
            if writer.flush().await.is_err() {
                break;
            }
        }
    });

    let mut lines = reader.lines();
    let read_res = loop {
        match lines.next_line().await {
            Ok(Some(line)) => conn.handle_line(line),
            Ok(None) => break Ok(()),
            Err(err) => break Err(err),
        }
    };

    // Release client connection count right away while any in-flight turns keep finishing detached.
    drop(client_guard);
    conn.cancel_pending_client_requests().await;
    drop(conn);
    write_task.abort();
    read_res
}

/// Serve ACP over stdin/stdout directly (used for standalone `omni acp --standalone`).
pub async fn serve_acp_stdio(engine: Arc<OmniEngine>) -> std::io::Result<()> {
    serve_acp_stream(engine, BufReader::new(tokio::io::stdin()), tokio::io::stdout()).await
}

/// A notification written straight from its params: this runs for every streamed token.
fn notification_line<T: serde::Serialize>(method: &str, params: &T) -> serde_json::Result<String> {
    #[derive(serde::Serialize)]
    struct Line<'a, T> {
        jsonrpc: &'a str,
        method: &'a str,
        params: &'a T,
    }
    serde_json::to_string(&Line { jsonrpc: omni_protocol::JSONRPC_VERSION, method, params })
}

fn parse<T: DeserializeOwned>(params: Option<Value>) -> Result<T, RpcError> {
    serde_json::from_value(params.unwrap_or(Value::Null))
        .map_err(|e| RpcError::invalid_params(e.to_string()))
}

/// What an app says about storing one session.
fn storage_options(given: &Value) -> Result<SessionStorageOptions, RpcError> {
    if given.is_null() {
        return Ok(SessionStorageOptions::default());
    }
    let options: SessionStorageOptions = serde_json::from_value(given.clone())
        .map_err(|e| RpcError::invalid_params(format!("`storage`: {e}")))?;
    if let Some(name) = options.profile.as_deref().filter(|name| !name.is_empty()) {
        policy::profile(name).map_err(RpcError::invalid_params)?;
    }
    Ok(options)
}

fn session_id_in(params: &Value) -> Result<&str, RpcError> {
    params
        .get("sessionId")
        .and_then(Value::as_str)
        .ok_or_else(|| RpcError::invalid_params("missing `sessionId`"))
}

fn session_error(err: String) -> RpcError {
    if err.contains("not found") {
        RpcError::new(RpcError::NOT_FOUND, err)
    } else if err.contains("while a turn is") {
        RpcError::invalid_params(err)
    } else {
        RpcError::internal(err)
    }
}

fn to_json<T: serde::Serialize>(val: T) -> Result<Value, RpcError> {
    serde_json::to_value(val).map_err(|e| RpcError::internal(e.to_string()))
}
