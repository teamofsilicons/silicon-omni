//! Top-level [`OmniEngine`] uniting Registry, Plugin Host, Session Conductors, and Trace Store.

use std::collections::{HashMap, HashSet};
use std::sync::{Arc, OnceLock, Weak};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use futures::future::join_all;
use omni_protocol::{
    AccountAuthReport, AccountBinding, AccountLimitsReport, AccountRecord, AuthLogoutParams,
    AuthMethodDescriptor, AuthStartParams, AuthStep, AuthSubmitParams, CanonicalModelInfo, CategoriesSyncReport,
    ConfigOptionChoice, CustomModelHint, DeliveryMode, Event, InstalledPluginView,
    MeterState, ModelDescriptor, ModelTarget, PermissionMode, PlanTier, PluginActionDescriptor,
    QuotaKind, RouteResolution, RoutingConfig, RunActionParams, RunActionResult,
    SessionConfigOption, SessionMeta, SessionSummary, SessionUpdateParams,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{Mutex, broadcast};

use crate::conductor::{RouteRequest, RouteResolverFn, SessionBroadcast, SessionConductor};
use crate::paths::{OmniPaths, atomic_write_private};
use crate::plugin_client::PluginClientPool;
use crate::registry::{LoadedPlugin, Registry};
use crate::routing::{
    RoutingStore, classify_model_descriptor, detect_plan_tier, resolve_route_from,
};
use crate::storage::copies::Copies;
use crate::store::{NewSession, SessionStore};
use crate::trace::TraceStore;

/// Default idle duration (no connected clients & no running turns) before entering Sleep mode.
pub const DEFAULT_SLEEP_AFTER_SECS: u64 = 600;
const ACTIVE_PLUGIN_PING_INTERVAL: Duration = Duration::from_secs(45);
/// An idle agent process holds 100-350 MB and starts again in well under a second, so it is let go
/// soon after its turn. `OMNI_WARM_IDLE_SECS` changes how soon.
const DEFAULT_WARM_IDLE_SECS: u64 = 60;
/// How long an agent process stays when something it started is still running.
const MAX_WARM_IDLE: Duration = Duration::from_secs(15 * 60);
/// Plugin helpers are small, and one may be fetching an update, so they stay longer.
const PLUGIN_IDLE: Duration = Duration::from_secs(5 * 60);

/// Power state of the independent background Omni daemon.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PowerState {
    Active,
    Sleeping,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedLimitsEntry {
    fetched_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    ttl_secs: u64,
    report: AccountLimitsReport,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CachedModelsEntry {
    fetched_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
    ttl_secs: u64,
    entries: Vec<AccountModelEntry>,
    allows_custom_models: bool,
    #[serde(default)]
    custom_model_hints: Vec<CustomModelHint>,
}

/// Coalesces per-account background refreshes so stale checks never pile up or block other accounts.
struct InFlightRefresh {
    active: std::sync::Mutex<HashSet<String>>,
    done: tokio::sync::Notify,
}

impl InFlightRefresh {
    fn new() -> Self {
        Self {
            active: std::sync::Mutex::new(HashSet::new()),
            done: tokio::sync::Notify::new(),
        }
    }

    fn claim(&self, ids: impl IntoIterator<Item = String>) -> Vec<String> {
        let mut active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        ids.into_iter()
            .filter(|id| active.insert(id.clone()))
            .collect()
    }

    fn has_any(&self, ids: &[String]) -> bool {
        let active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        ids.iter().any(|id| active.contains(id))
    }

    fn release(&self, ids: &[String]) {
        if ids.is_empty() {
            return;
        }
        let mut active = self.active.lock().unwrap_or_else(|e| e.into_inner());
        for id in ids {
            active.remove(id);
        }
        drop(active);
        self.done.notify_waiters();
    }

    async fn wait_for(&self, ids: &[String]) {
        loop {
            let notified = self.done.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if !self.has_any(ids) {
                return;
            }
            notified.await;
        }
    }
}

struct InFlightGuard {
    tracker: Arc<InFlightRefresh>,
    ids: Vec<String>,
}

impl Drop for InFlightGuard {
    fn drop(&mut self) {
        self.tracker.release(&self.ids);
    }
}

#[derive(Debug, Clone)]
struct CachedPluginEntry {
    expires_at: Instant,
    view: InstalledPluginView,
}

/// RAII guard tracking one live northbound ACP client connection.
/// Decrements `connected_clients` and stamps `last_activity` immediately on disconnect.
pub struct ClientConnectionGuard {
    engine: Arc<OmniEngine>,
}

impl Drop for ClientConnectionGuard {
    fn drop(&mut self) {
        self.engine.connected_clients.fetch_sub(1, Ordering::SeqCst);
        if let Ok(mut ts) = self.engine.last_activity.lock() {
            *ts = Instant::now();
        }
    }
}

/// Aggregated model entry across all enabled Omni accounts.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountModelEntry {
    pub spec: String, // "<account_id>/<model_id>"
    pub account_id: String,
    pub account_label: String,
    pub plugin_id: String,
    pub model: ModelDescriptor,
    /// Canonical 4-key classification (`family`, `name`, `version`, `fixed_effort`, `supports_fast_mode`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canonical: Option<CanonicalModelInfo>,
    /// Inferred or user-overridden plan tier (`20x > 10x > team > 1x > local > api`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan_tier: Option<PlanTier>,
}

/// Per-account model-selection capabilities, including whether arbitrary / private custom model IDs
/// may be supplied directly outside the enumerated catalog.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProviderModelCapabilities {
    pub account_id: String,
    pub account_label: String,
    pub plugin_id: String,
    pub allows_custom_models: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub custom_model_hints: Vec<CustomModelHint>,
}

/// Full model catalog response pairing enumerated models with per-account custom-model metadata.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelsCatalogReport {
    pub models: Vec<AccountModelEntry>,
    pub providers: Vec<ProviderModelCapabilities>,
}

/// Global live event broadcast to connected dashboard WebSockets.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum DashboardEvent {
    SessionEvent { event: Event },
    AcpStreamUpdate { update: SessionUpdateParams },
    StateChanged { scope: String },
}

pub struct OmniEngine {
    pub paths: OmniPaths,
    pub registry: Registry,
    pub store: SessionStore,
    pub plugins: PluginClientPool,
    pub traces: TraceStore,
    pub routing: Arc<RoutingStore>,
    self_weak: OnceLock<Weak<OmniEngine>>,
    pub started_at: std::time::Instant,
    sleep_after: Duration,
    connected_clients: AtomicUsize,
    last_activity: std::sync::Mutex<Instant>,
    power_state: std::sync::Mutex<PowerState>,
    sleeping_since: std::sync::Mutex<Option<String>>,
    last_plugin_ping: std::sync::Mutex<Option<String>>,
    conductors: Mutex<HashMap<String, Arc<SessionConductor>>>,
    /// What the clean-up knows from its last round. Held during a round.
    pub(crate) storage_memory: Mutex<crate::storage::janitor::Memory>,
    plugins_cache: std::sync::Mutex<HashMap<String, CachedPluginEntry>>,
    models_cache: std::sync::Mutex<HashMap<String, CachedModelsEntry>>,
    models_fetch_lock: Mutex<()>,
    models_in_flight: Arc<InFlightRefresh>,
    limits_cache: std::sync::Mutex<HashMap<String, CachedLimitsEntry>>,
    /// Last usage report that said something, per signed-in account. Stands in while checks fail.
    last_good_limits: std::sync::Mutex<HashMap<String, AccountLimitsReport>>,
    limits_fetch_lock: Mutex<()>,
    limits_in_flight: Arc<InFlightRefresh>,
    /// Grows when an account's sign-in changes. An answer asked for before that is thrown away.
    account_changes: std::sync::Mutex<HashMap<String, u64>>,
    dashboard_tx: broadcast::Sender<DashboardEvent>,
    /// OAuth / device-code sign-ins waiting for a person, keyed by account and step. The plugin
    /// holding each one (a login process, a loopback listener) must not be shut down by idle sleep.
    pending_auth: std::sync::Mutex<HashMap<(String, String), Instant>>,
}

/// How long a started sign-in keeps the daemon awake: plugins keep a login session this long.
const PENDING_AUTH_TTL: Duration = Duration::from_secs(15 * 60);

/// How long a turn waits for models and usage that need refreshing before it goes with what is known.
const TURN_ROUTE_WAIT: Duration = Duration::from_secs(2);

/// The step id of a sign-in step that a plugin process holds open while a person acts on it.
fn held_auth_step_id(step: &AuthStep) -> Option<&str> {
    match step {
        AuthStep::OAuth { step_id, .. } | AuthStep::DeviceCode { step_id, .. } => Some(step_id),
        _ => None,
    }
}

impl OmniEngine {
    pub fn open(paths: OmniPaths) -> anyhow::Result<Arc<Self>> {
        let sleep_secs = std::env::var("OMNI_SLEEP_AFTER_SECS")
            .ok()
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(DEFAULT_SLEEP_AFTER_SECS);
        Self::open_with_sleep_timeout(paths, Duration::from_secs(sleep_secs))
    }

    pub fn open_with_sleep_timeout(
        paths: OmniPaths,
        sleep_after: Duration,
    ) -> anyhow::Result<Arc<Self>> {
        paths.ensure_layout()?;
        let registry = Registry::new(paths.clone());
        let store = SessionStore::new(paths.clone());
        crate::turn_file::recover_turns(&store);
        let traces = TraceStore::open(&paths)?;
        let routing = Arc::new(RoutingStore::open(paths.clone()));
        let persisted_limits = load_persisted_limits_cache(&paths);
        let persisted_models = load_persisted_models_cache(&paths);
        let mut last_good_limits = HashMap::new();
        for entry in persisted_limits.values() {
            remember_good_limits(&mut last_good_limits, &entry.report);
        }
        let (dashboard_tx, _) = broadcast::channel(1024);

        let engine = Arc::new(Self {
            paths,
            registry,
            store,
            plugins: PluginClientPool::new(),
            traces,
            routing,
            self_weak: OnceLock::new(),
            started_at: std::time::Instant::now(),
            sleep_after,
            connected_clients: AtomicUsize::new(0),
            last_activity: std::sync::Mutex::new(Instant::now()),
            power_state: std::sync::Mutex::new(PowerState::Active),
            sleeping_since: std::sync::Mutex::new(None),
            last_plugin_ping: std::sync::Mutex::new(None),
            conductors: Mutex::new(HashMap::new()),
            storage_memory: Mutex::default(),
            plugins_cache: std::sync::Mutex::new(HashMap::new()),
            models_cache: std::sync::Mutex::new(persisted_models),
            models_fetch_lock: Mutex::new(()),
            models_in_flight: Arc::new(InFlightRefresh::new()),
            pending_auth: std::sync::Mutex::new(HashMap::new()),
            limits_cache: std::sync::Mutex::new(persisted_limits),
            last_good_limits: std::sync::Mutex::new(last_good_limits),
            limits_fetch_lock: Mutex::new(()),
            limits_in_flight: Arc::new(InFlightRefresh::new()),
            account_changes: std::sync::Mutex::new(HashMap::new()),
            dashboard_tx,
        });

        let _ = engine.self_weak.set(Arc::downgrade(&engine));

        // Background lifecycle supervisor:
        // - Transitions to Sleep mode when idle (no connected clients, no active turns) for `sleep_after`,
        //   shutting down all warm harnesses & plugin helpers while keeping ACP listeners alive.
        // - While Active: reaps stale warm harnesses, enforces LRU cap, and performs lightweight
        //   plugin ping-pong liveness checks (NEVER polls limits/models in the background).
        // - While Sleeping: performs ZERO provider IPC or ping-pong until a client wakes Omni.
        if tokio::runtime::Handle::try_current().is_ok() {
            let weak = Arc::downgrade(&engine);
            let warm_idle = std::env::var("OMNI_WARM_IDLE_SECS")
                .ok()
                .and_then(|v| v.parse().ok())
                .map_or(Duration::from_secs(DEFAULT_WARM_IDLE_SECS), Duration::from_secs);
            let tick_every = sleep_after
                .min(Duration::from_secs(15))
                .max(Duration::from_millis(200));
            tokio::spawn(async move {
                const MAX_WARM_HARNESSES: usize = 6;
                let mut ticker = tokio::time::interval(tick_every);
                ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
                ticker.tick().await; // skip immediate tick
                let mut last_ping_at = Instant::now();
                loop {
                    ticker.tick().await;
                    let Some(eng) = weak.upgrade() else {
                        break;
                    };

                    // Do nothing while asleep — zero provider traffic, zero warm processes.
                    if eng.power_state() == PowerState::Sleeping {
                        continue;
                    }

                    let conductors: Vec<Arc<SessionConductor>> = {
                        eng.conductors.lock().await.values().cloned().collect()
                    };
                    let mut busy_sessions = 0usize;
                    for c in &conductors {
                        if c.is_busy().await {
                            busy_sessions += 1;
                        }
                    }

                    // Active detached turns keep Omni awake until they finish and commit, and so do
                    // sign-ins waiting for a person (sleep would shut down the plugin holding them).
                    if busy_sessions > 0 || eng.has_pending_auth() {
                        eng.touch_activity();
                    } else if eng.sleep_after > Duration::ZERO
                        && eng.connected_clients() == 0
                        && eng.idle_elapsed() >= eng.sleep_after
                    {
                        let _ = eng.enter_sleep(false).await;
                        continue;
                    }

                    let mut reaped = 0usize;
                    for c in &conductors {
                        reaped += c.reap_idle_harnesses(warm_idle, MAX_WARM_IDLE).await;
                    }
                    reaped += eng.enforce_warm_cap(MAX_WARM_HARNESSES, None).await;
                    if reaped > 0 {
                        tracing::info!(reaped, "reaped idle/LRU warm southbound harnesses");
                    }

                    // A client that stays connected keeps Omni from sleeping, so idle plugin helpers
                    // are let go here. A running turn may need its plugin's state to steer.
                    if busy_sessions == 0 && !eng.has_pending_auth() {
                        eng.plugins.reap_idle(PLUGIN_IDLE).await;
                    }

                    // Active-only plugin ping-pong heartbeat (keeps warm plugin control helpers ready
                    // without ever polling limits or models).
                    if last_ping_at.elapsed() >= ACTIVE_PLUGIN_PING_INTERVAL
                        && eng.plugins.warm_count().await > 0
                    {
                        let (alive, evicted) = eng.plugins.ping_warm_processes().await;
                        last_ping_at = Instant::now();
                        if let Ok(mut guard) = eng.last_plugin_ping.lock() {
                            *guard = Some(crate::store::now_iso());
                        }
                        if evicted > 0 {
                            tracing::info!(alive, evicted, "plugin ping-pong evicted dead helper(s)");
                        }
                    }
                }
            });
        }

        Ok(engine)
    }

    /// Register one live northbound ACP connection (wakes daemon if asleep).
    pub fn register_client(self: &Arc<Self>) -> ClientConnectionGuard {
        self.connected_clients.fetch_add(1, Ordering::SeqCst);
        self.touch_activity();
        ClientConnectionGuard {
            engine: Arc::clone(self),
        }
    }

    pub fn connected_clients(&self) -> usize {
        self.connected_clients.load(Ordering::SeqCst)
    }

    pub fn power_state(&self) -> PowerState {
        *self.power_state.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn sleep_after_secs(&self) -> u64 {
        self.sleep_after.as_secs()
    }

    pub fn sleeping_since(&self) -> Option<String> {
        self.sleeping_since
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn idle_elapsed(&self) -> Duration {
        self.last_activity
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .elapsed()
    }

    /// Record live activity and wake Omni automatically if it was in Sleep mode.
    pub fn touch_activity(&self) {
        if let Ok(mut ts) = self.last_activity.lock() {
            *ts = Instant::now();
        }
        let woke = {
            let mut st = self.power_state.lock().unwrap_or_else(|e| e.into_inner());
            if *st == PowerState::Sleeping {
                *st = PowerState::Active;
                true
            } else {
                false
            }
        };
        if woke {
            if let Ok(mut since) = self.sleeping_since.lock() {
                *since = None;
            }
            tracing::info!("omni daemon woke from sleep mode");
            let _ = self.dashboard_tx.send(DashboardEvent::StateChanged {
                scope: "power".to_owned(),
            });
        }
    }

    /// Transition Omni into Sleep mode: shut down all warm southbound harnesses and plugin
    /// helper processes while keeping ACP listeners and cached readings intact.
    pub async fn enter_sleep(&self, allow_connected_clients: bool) -> Result<Value, String> {
        let conductors: Vec<Arc<SessionConductor>> = {
            self.conductors.lock().await.values().cloned().collect()
        };
        let mut busy = 0usize;
        for c in &conductors {
            if c.is_busy().await {
                busy += 1;
            }
        }
        if busy > 0 {
            return Err(format!(
                "cannot enter sleep mode while {busy} session turn(s) are running"
            ));
        }
        let clients = self.connected_clients();
        if !allow_connected_clients && clients > 0 {
            return Err(format!(
                "cannot enter sleep mode while {clients} client(s) are connected"
            ));
        }

        let mut shutdown_harnesses = 0usize;
        for c in &conductors {
            let warm = c.warm_count().await;
            if warm > 0 {
                c.shutdown().await;
                shutdown_harnesses += warm;
            }
        }
        let shutdown_plugins = self.plugins.shutdown_all().await;

        let now = crate::store::now_iso();
        *self.power_state.lock().unwrap_or_else(|e| e.into_inner()) = PowerState::Sleeping;
        *self.sleeping_since.lock().unwrap_or_else(|e| e.into_inner()) = Some(now.clone());

        tracing::info!(
            shutdown_harnesses,
            shutdown_plugins,
            "omni daemon entered sleep mode"
        );
        let _ = self.dashboard_tx.send(DashboardEvent::StateChanged {
            scope: "power".to_owned(),
        });

        Ok(json!({
            "powerState": "sleeping",
            "sleepingSince": now,
            "shutdownHarnesses": shutdown_harnesses,
            "shutdownPlugins": shutdown_plugins,
        }))
    }

    /// Enforce a global LRU cap on warm southbound harnesses across all non-busy sessions
    /// so memory stays bounded and single-DB harnesses (like OpenCode SQLite) never contend.
    pub async fn enforce_warm_cap(&self, max_warm: usize, exempt_session_id: Option<&str>) -> usize {
        let conductors: Vec<Arc<SessionConductor>> = {
            self.conductors.lock().await.values().cloned().collect()
        };
        let mut total_warm = 0usize;
        let mut evictable: Vec<(Instant, Arc<SessionConductor>, String)> = Vec::new();
        for c in conductors {
            let count = c.warm_count().await;
            total_warm += count;
            if exempt_session_id.is_some_and(|ex| ex == c.session_id()) {
                continue;
            }
            for (acct_id, last_used) in c.warm_idle_entries().await {
                evictable.push((last_used, Arc::clone(&c), acct_id));
            }
        }
        if total_warm <= max_warm {
            return 0;
        }
        let mut to_evict = total_warm - max_warm;
        // Evict least-recently-used idle harnesses first.
        evictable.sort_by_key(|(ts, _, _)| *ts);
        let mut evicted = 0usize;
        for (_, c, acct_id) in evictable {
            if to_evict == 0 {
                break;
            }
            if c.evict_warm_harness(&acct_id).await {
                evicted += 1;
                to_evict -= 1;
            }
        }
        evicted
    }

    pub async fn invalidate_models_cache(&self) {
        self.models_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clear();
        let _ = std::fs::remove_file(self.paths.models_cache_file());
    }

    /// Clear cached limits and models for one account without disturbing other accounts.
    fn invalidate_account_caches(&self, account_id: &str) {
        *self
            .account_changes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .entry(account_id.to_owned())
            .or_default() += 1;
        {
            let mut models = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            if models.remove(account_id).is_some() {
                persist_models_cache(&self.paths, &models);
            }
        }
        {
            let mut limits = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            if limits.remove(account_id).is_some() {
                persist_limits_cache(&self.paths, &limits);
            }
        }
        self.last_good_limits
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(account_id);
    }

    fn account_change(&self, account_id: &str) -> u64 {
        self.account_changes
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(account_id)
            .copied()
            .unwrap_or_default()
    }

    /// The accounts, each with its number of sign-in changes so far.
    fn with_changes(&self, accounts: &[AccountRecord]) -> Vec<(String, u64)> {
        accounts
            .iter()
            .map(|a| (a.id.clone(), self.account_change(&a.id)))
            .collect()
    }

    /// The accounts whose sign-in changed while they were asked.
    fn changed_since(&self, asked: Vec<(String, u64)>) -> HashSet<String> {
        asked
            .into_iter()
            .filter(|(id, change)| self.account_change(id) != *change)
            .map(|(id, _)| id)
            .collect()
    }

    fn existing(&self, ids: HashSet<String>) -> Vec<AccountRecord> {
        ids.iter()
            .filter_map(|id| self.registry.get_account(id).ok())
            .collect()
    }

    /// Clear cached health for one plugin and cached limits/models for its accounts only.
    fn invalidate_plugin_caches(&self, plugin_id: &str) {
        self.plugins_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(plugin_id);
        let account_ids: Vec<String> = self
            .registry
            .list_accounts()
            .unwrap_or_default()
            .into_iter()
            .filter(|a| a.plugin_id == plugin_id)
            .map(|a| a.id)
            .collect();
        for id in account_ids {
            self.invalidate_account_caches(&id);
        }
    }

    pub fn with_extra_plugin_dir(mut self, dir: impl Into<std::path::PathBuf>) -> Self {
        self.registry = self.registry.with_extra_plugin_dir(dir);
        self
    }

    pub fn subscribe_dashboard(&self) -> broadcast::Receiver<DashboardEvent> {
        self.dashboard_tx.subscribe()
    }

    pub fn notify_state(&self, scope: &str) {
        let _ = self.dashboard_tx.send(DashboardEvent::StateChanged {
            scope: scope.to_owned(),
        });
    }

    // ---- Plugins ----

    pub async fn list_plugins_detailed(&self) -> Result<Vec<InstalledPluginView>, String> {
        self.list_plugins_detailed_cached(false).await
    }

    /// Return installed plugins using per-plugin provider-declared `health.cache_ttl_secs` caching.
    /// Pass `force = true` to query every plugin freshly.
    pub async fn list_plugins_detailed_cached(
        &self,
        force: bool,
    ) -> Result<Vec<InstalledPluginView>, String> {
        const DEFAULT_HEALTH_TTL_SECS: u64 = 60;
        let loaded = self.registry.list_plugins().map_err(|e| e.to_string())?;
        let now = Instant::now();

        let mut stale_plugins = Vec::new();
        {
            let cache = self.plugins_cache.lock().unwrap_or_else(|e| e.into_inner());
            for p in &loaded {
                let fresh = !force
                    && cache
                        .get(&p.manifest.id)
                        .is_some_and(|e| now < e.expires_at);
                if !fresh {
                    stale_plugins.push(p.clone());
                }
            }
        }

        if !stale_plugins.is_empty() {
            let futs = stale_plugins.into_iter().map(|p| async move {
                let (health_res, auth_res, actions_res) = tokio::join!(
                    self.plugins.health(&p),
                    self.plugins.auth_methods(&p),
                    self.plugins.actions(&p),
                );
                let health = health_res.unwrap_or_else(|e| omni_protocol::PluginHealth {
                    ready: false,
                    harness_installed: false,
                    harness_version: None,
                    harness_path: None,
                    message: Some(e.to_string()),
                    cache_ttl_secs: Some(15),
                });
                let ttl_secs = health
                    .cache_ttl_secs
                    .unwrap_or(DEFAULT_HEALTH_TTL_SECS)
                    .max(5);
                let id = p.manifest.id.clone();
                let view = InstalledPluginView {
                    manifest: p.manifest,
                    path: p.dir.display().to_string(),
                    health,
                    auth_methods: auth_res.unwrap_or_default(),
                    actions: actions_res.unwrap_or_default(),
                };
                (id, ttl_secs, view)
            });
            let refreshed = join_all(futs).await;
            let fetched_at = Instant::now();
            let mut cache = self.plugins_cache.lock().unwrap_or_else(|e| e.into_inner());
            for (id, ttl_secs, view) in refreshed {
                cache.insert(
                    id,
                    CachedPluginEntry {
                        expires_at: fetched_at + Duration::from_secs(ttl_secs),
                        view,
                    },
                );
            }
        }

        let cache = self.plugins_cache.lock().unwrap_or_else(|e| e.into_inner());
        Ok(loaded
            .into_iter()
            .filter_map(|p| cache.get(&p.manifest.id).map(|e| e.view.clone()))
            .collect())
    }

    pub async fn plugin_actions(
        &self,
        plugin_id: &str,
    ) -> Result<Vec<PluginActionDescriptor>, String> {
        let plugin = self
            .registry
            .get_plugin(plugin_id)
            .map_err(|e| e.to_string())?;
        self.plugins
            .actions(&plugin)
            .await
            .map_err(|e| e.to_string())
    }

    pub async fn run_plugin_action(
        &self,
        plugin_id: &str,
        action_id: String,
        account_id: Option<&str>,
        payload: Value,
    ) -> Result<RunActionResult, String> {
        let plugin = self
            .registry
            .get_plugin(plugin_id)
            .map_err(|e| e.to_string())?;
        let account_dir = match account_id {
            Some(aid) => {
                let acct = self.registry.get_account(aid).map_err(|e| e.to_string())?;
                if acct.plugin_id != plugin_id {
                    return Err(format!(
                        "account `{aid}` belongs to plugin `{}`, not `{plugin_id}`",
                        acct.plugin_id
                    ));
                }
                Some(self.registry.account_dir(aid).display().to_string())
            }
            None => None,
        };
        let res = self
            .plugins
            .run_action(
                &plugin,
                &RunActionParams {
                    action_id,
                    account_dir,
                    payload,
                },
            )
            .await
            .map_err(|e| e.to_string())?;
        if let Some(aid) = account_id {
            self.invalidate_account_caches(aid);
            self.notify_state("accounts");
        } else {
            self.invalidate_plugin_caches(plugin_id);
        }
        self.notify_state("plugins");
        Ok(res)
    }

    /// Downloads a plugin from the Omni plugin store (`id` or `id@version`) and installs it.
    /// `session` is a store session token, needed only for private plugins.
    pub async fn add_plugin(
        &self,
        spec: &str,
        session: Option<&str>,
    ) -> Result<InstalledPluginView, String> {
        let (id, version) = match spec.split_once('@') {
            Some((id, version)) => (id, Some(version)),
            None => (spec, None),
        };
        let (_tmp, dir) = crate::plugin_store::fetch(id, version, session).await?;
        self.install_plugin(&dir.display().to_string()).await
    }

    pub async fn install_plugin(&self, source: &str) -> Result<InstalledPluginView, String> {
        let loaded = self.registry.install_plugin(source).map_err(|e| e.to_string())?;
        self.plugins.evict(&loaded.manifest.id).await;
        let health = self.plugins.health(&loaded).await.unwrap_or_else(|e| {
            omni_protocol::PluginHealth {
                ready: false,
                harness_installed: false,
                harness_version: None,
                harness_path: None,
                message: Some(e.to_string()),
                cache_ttl_secs: Some(15),
            }
        });
        let auth_methods = self.plugins.auth_methods(&loaded).await.unwrap_or_default();
        let actions = self.plugins.actions(&loaded).await.unwrap_or_default();
        self.invalidate_plugin_caches(&loaded.manifest.id);
        self.notify_state("plugins");
        Ok(InstalledPluginView {
            manifest: loaded.manifest,
            path: loaded.dir.display().to_string(),
            health,
            auth_methods,
            actions,
        })
    }

    pub async fn remove_plugin(&self, plugin_id: &str) -> Result<(), String> {
        self.plugins.evict(plugin_id).await;
        self.registry
            .remove_plugin(plugin_id)
            .map_err(|e| e.to_string())?;
        self.invalidate_plugin_caches(plugin_id);
        self.notify_state("plugins");
        Ok(())
    }

    // ---- Accounts & Auth ----

    pub fn list_accounts(&self) -> Result<Vec<AccountRecord>, String> {
        self.registry.list_accounts().map_err(|e| e.to_string())
    }

    pub fn create_account(
        &self,
        id: String,
        plugin_id: String,
        label: Option<String>,
    ) -> Result<AccountRecord, String> {
        let rec = self
            .registry
            .create_account(id, plugin_id, label)
            .map_err(|e| e.to_string())?;
        self.invalidate_account_caches(&rec.id);
        self.notify_state("accounts");
        Ok(rec)
    }

    pub fn delete_account(&self, account_id: &str) -> Result<(), String> {
        self.registry
            .delete_account(account_id)
            .map_err(|e| e.to_string())?;
        self.invalidate_account_caches(account_id);
        self.notify_state("accounts");
        Ok(())
    }

    fn resolve_account_plugin(&self, account_id: &str) -> Result<(AccountRecord, LoadedPlugin, String), String> {
        let acct = self
            .registry
            .get_account(account_id)
            .map_err(|e| e.to_string())?;
        let plugin = self
            .registry
            .get_plugin(&acct.plugin_id)
            .map_err(|e| e.to_string())?;
        let dir = self.registry.account_dir(&acct.id).display().to_string();
        Ok((acct, plugin, dir))
    }

    pub async fn auth_methods_for_plugin(
        &self,
        plugin_id: &str,
    ) -> Result<Vec<AuthMethodDescriptor>, String> {
        let plugin = self
            .registry
            .get_plugin(plugin_id)
            .map_err(|e| e.to_string())?;
        self.plugins
            .auth_methods(&plugin)
            .await
            .map_err(|e| e.to_string())
    }

    pub async fn auth_status(&self, account_id: &str) -> Result<AccountAuthReport, String> {
        let (_, plugin, dir) = self.resolve_account_plugin(account_id)?;
        self.plugins
            .auth_status(&plugin, &dir)
            .await
            .map_err(|e| e.to_string())
    }

    pub async fn auth_start(
        &self,
        account_id: &str,
        slot: String,
        method_id: String,
    ) -> Result<AuthStep, String> {
        let (_, plugin, dir) = self.resolve_account_plugin(account_id)?;
        let step = self
            .plugins
            .auth_start(
                &plugin,
                &AuthStartParams {
                    account_dir: dir,
                    slot,
                    method_id,
                },
            )
            .await
            .map_err(|e| e.to_string())?;
        self.track_auth_step(account_id, None, Some(&step));
        self.notify_state("auth");
        Ok(step)
    }

    /// Remember sign-ins a plugin holds open for a person, and forget finished ones.
    fn track_auth_step(&self, account_id: &str, submitted: Option<&str>, step: Option<&AuthStep>) {
        let mut pending = self.pending_auth.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(old) = submitted {
            pending.remove(&(account_id.to_owned(), old.to_owned()));
        }
        if let Some(id) = step.and_then(held_auth_step_id) {
            pending.insert((account_id.to_owned(), id.to_owned()), Instant::now());
        }
    }

    /// True while a started OAuth or device-code sign-in may still be completed.
    pub fn has_pending_auth(&self) -> bool {
        let mut pending = self.pending_auth.lock().unwrap_or_else(|e| e.into_inner());
        pending.retain(|_, started| started.elapsed() < PENDING_AUTH_TTL);
        !pending.is_empty()
    }

    pub async fn auth_submit(
        &self,
        account_id: &str,
        step_id: String,
        payload: Value,
    ) -> Result<AuthStep, String> {
        let (_, plugin, dir) = self.resolve_account_plugin(account_id)?;
        let is_poll = payload.get("poll").and_then(Value::as_bool) == Some(true);
        let submitted = step_id.clone();
        let result = self
            .plugins
            .auth_submit(
                &plugin,
                &AuthSubmitParams {
                    account_dir: dir,
                    step_id,
                    payload,
                },
            )
            .await
            .map_err(|e| e.to_string());
        let step = match result {
            Ok(step) => step,
            Err(err) => {
                self.track_auth_step(account_id, Some(&submitted), None);
                return Err(err);
            }
        };
        let still_open = held_auth_step_id(&step) == Some(submitted.as_str());
        if !still_open {
            self.track_auth_step(account_id, Some(&submitted), Some(&step));
        }
        if !is_poll || matches!(step, AuthStep::Done { .. }) {
            if matches!(step, AuthStep::Done { .. }) {
                self.invalidate_account_caches(account_id);
            }
            self.notify_state("auth");
        }
        if matches!(step, AuthStep::Done { .. }) {
            for conductor in self.conductors.lock().await.values() {
                conductor.forget_failures(Some(account_id));
            }
        }
        Ok(step)
    }

    pub async fn auth_logout(&self, account_id: &str, slot: Option<String>) -> Result<Value, String> {
        let (_, plugin, dir) = self.resolve_account_plugin(account_id)?;
        let res = self
            .plugins
            .auth_logout(
                &plugin,
                &AuthLogoutParams {
                    account_dir: dir,
                    slot,
                },
            )
            .await
            .map_err(|e| e.to_string())?;
        self.invalidate_account_caches(account_id);
        self.notify_state("auth");
        Ok(res)
    }

    // ---- Limits & Models ----

    pub async fn limits(&self, account_filter: Option<&str>) -> Result<Vec<AccountLimitsReport>, String> {
        self.limits_cached(account_filter, false).await
    }

    /// Fetch limits for the given accounts directly from their plugins and update caches.
    async fn fetch_limits_accounts(
        &self,
        accounts: Vec<AccountRecord>,
        force: bool,
    ) -> HashSet<String> {
        const DEFAULT_LIMITS_TTL_SECS: u64 = 60;
        const ERROR_LIMITS_TTL_SECS: u64 = 15;

        if accounts.is_empty() {
            return HashSet::new();
        }
        let asked = self.with_changes(&accounts);
        let futs = accounts.into_iter().map(|acct| async move {
            let dir = self.registry.account_dir(&acct.id).display().to_string();
            let fetched_at = Utc::now();
            let fetched_iso = fetched_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
            let (ttl_secs, report) = match self.registry.get_plugin(&acct.plugin_id) {
                Ok(plugin) => match self.plugins.limits_get(&plugin, &dir, force).await {
                    Ok(res) => {
                        let ttl = res
                            .cache_ttl_secs
                            .unwrap_or(DEFAULT_LIMITS_TTL_SECS)
                            .max(1);
                        let expires_at = fetched_at + chrono::Duration::seconds(ttl as i64);
                        let expires_iso =
                            expires_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
                        (
                            ttl,
                            AccountLimitsReport {
                                account_id: acct.id.clone(),
                                plugin_id: acct.plugin_id,
                                authenticated: res.authenticated,
                                plan: res.plan,
                                meters: res.meters,
                                error: None,
                                fetched_at: Some(fetched_iso),
                                expires_at: Some(expires_iso),
                                cache_ttl_secs: Some(ttl),
                                from_cache: false,
                            },
                        )
                    }
                    Err(err) => {
                        let ttl = ERROR_LIMITS_TTL_SECS;
                        let expires_at = fetched_at + chrono::Duration::seconds(ttl as i64);
                        let expires_iso =
                            expires_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
                        (
                            ttl,
                            AccountLimitsReport {
                                account_id: acct.id.clone(),
                                plugin_id: acct.plugin_id,
                                authenticated: false,
                                plan: None,
                                meters: vec![],
                                error: Some(err.to_string()),
                                fetched_at: Some(fetched_iso),
                                expires_at: Some(expires_iso),
                                cache_ttl_secs: Some(ttl),
                                from_cache: false,
                            },
                        )
                    }
                },
                Err(err) => {
                    let ttl = ERROR_LIMITS_TTL_SECS;
                    let expires_at = fetched_at + chrono::Duration::seconds(ttl as i64);
                    let expires_iso =
                        expires_at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
                    (
                        ttl,
                        AccountLimitsReport {
                            account_id: acct.id.clone(),
                            plugin_id: acct.plugin_id,
                            authenticated: false,
                            plan: None,
                            meters: vec![],
                            error: Some(err.to_string()),
                            fetched_at: Some(fetched_iso),
                            expires_at: Some(expires_iso),
                            cache_ttl_secs: Some(ttl),
                            from_cache: false,
                        },
                    )
                }
            };
            let expires_at = fetched_at + chrono::Duration::seconds(ttl_secs as i64);
            (
                acct.id,
                CachedLimitsEntry {
                    fetched_at,
                    expires_at,
                    ttl_secs,
                    report,
                },
            )
        });
        let fresh = join_all(futs).await;
        let mut fetched_ids = HashSet::new();
        let changed = {
            let mut last_good = self.last_good_limits.lock().unwrap_or_else(|e| e.into_inner());
            let mut cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            let changed = self.changed_since(asked);
            for (id, entry) in fresh {
                if changed.contains(&id) {
                    continue;
                }
                remember_good_limits(&mut last_good, &entry.report);
                fetched_ids.insert(id.clone());
                cache.insert(id, entry);
            }
            persist_limits_cache(&self.paths, &cache);
            self.existing(changed)
        };
        if !changed.is_empty() {
            fetched_ids.extend(Box::pin(self.fetch_limits_accounts(changed, force)).await);
        }
        fetched_ids
    }

    /// Refresh stale account limits in the background (coalesced per account).
    fn spawn_limits_refresh(&self, accounts: Vec<AccountRecord>) {
        if accounts.is_empty() || tokio::runtime::Handle::try_current().is_err() {
            return;
        }
        let Some(eng) = self.self_weak.get().and_then(Weak::upgrade) else {
            return;
        };
        let claimed = self
            .limits_in_flight
            .claim(accounts.iter().map(|a| a.id.clone()));
        if claimed.is_empty() {
            return;
        }
        let claimed_set: HashSet<&str> = claimed.iter().map(String::as_str).collect();
        let to_fetch: Vec<AccountRecord> = accounts
            .into_iter()
            .filter(|a| claimed_set.contains(a.id.as_str()))
            .collect();
        let guard = InFlightGuard {
            tracker: Arc::clone(&self.limits_in_flight),
            ids: claimed,
        };
        tokio::spawn(async move {
            let _guard = guard;
            eng.fetch_limits_accounts(to_fetch, false).await;
        });
    }

    /// Fetch missing (never-seen) account limits, coalescing with any already in flight.
    async fn fetch_missing_limits(&self, missing: Vec<AccountRecord>) -> HashSet<String> {
        if missing.is_empty() {
            return HashSet::new();
        }
        let all_ids: Vec<String> = missing.iter().map(|a| a.id.clone()).collect();
        let claimed = self.limits_in_flight.claim(all_ids.clone());
        let fetched = if !claimed.is_empty() {
            let claimed_set: HashSet<&str> = claimed.iter().map(String::as_str).collect();
            let to_fetch: Vec<AccountRecord> = missing
                .into_iter()
                .filter(|a| claimed_set.contains(a.id.as_str()))
                .collect();
            let _guard = InFlightGuard {
                tracker: Arc::clone(&self.limits_in_flight),
                ids: claimed,
            };
            self.fetch_limits_accounts(to_fetch, false).await
        } else {
            HashSet::new()
        };
        self.limits_in_flight.wait_for(&all_ids).await;
        fetched
    }

    /// Return known limits immediately (even if stale) while refreshing stale accounts in the
    /// background. Waits only for accounts that have never been seen before.
    pub async fn limits_or_refresh(
        &self,
        account_filter: Option<&str>,
    ) -> Result<Vec<AccountLimitsReport>, String> {
        let accounts = match account_filter {
            Some(id) => vec![self.registry.get_account(id).map_err(|e| e.to_string())?],
            None => self.registry.list_accounts().map_err(|e| e.to_string())?,
        };
        let now = Utc::now();
        let (missing, stale) = {
            let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            missing_and_stale(&accounts, |id| cache.get(id).map(|e| now >= e.expires_at))
        };
        if !stale.is_empty() {
            self.spawn_limits_refresh(stale);
        }
        let freshly_fetched_ids = self.fetch_missing_limits(missing).await;
        let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
        Ok(accounts
            .into_iter()
            .filter_map(|a| {
                cache.get(&a.id).map(|entry| {
                    let mut rep = entry.report.clone();
                    rep.from_cache = !freshly_fetched_ids.contains(&a.id);
                    rep
                })
            })
            .collect())
    }

    /// Fetch account usage limits using each provider's declared `cache_ttl_secs` lazily on demand
    /// (zero background polling!). Returns cached readings immediately while valid (`fromCache: true`);
    /// pass `force = true` to bypass the cache and query providers freshly.
    pub async fn limits_cached(
        &self,
        account_filter: Option<&str>,
        force: bool,
    ) -> Result<Vec<AccountLimitsReport>, String> {
        let accounts = match account_filter {
            Some(id) => vec![self.registry.get_account(id).map_err(|e| e.to_string())?],
            None => self.registry.list_accounts().map_err(|e| e.to_string())?,
        };

        if !force {
            let now = Utc::now();
            let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            let all_fresh = accounts.iter().all(|a| {
                cache
                    .get(&a.id)
                    .is_some_and(|entry| now < entry.expires_at)
            });
            if all_fresh {
                return Ok(accounts
                    .into_iter()
                    .filter_map(|a| {
                        cache.get(&a.id).map(|entry| {
                            let mut rep = entry.report.clone();
                            rep.from_cache = true;
                            rep
                        })
                    })
                    .collect());
            }
        }

        // Coalesce concurrent requests so multiple callers share a single provider query.
        let call_started = Utc::now();
        let _fetch_guard = self.limits_fetch_lock.lock().await;
        if !force {
            let waiting_ids: Vec<String> = {
                let now_check = Utc::now();
                let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
                accounts
                    .iter()
                    .filter(|a| {
                        !cache
                            .get(&a.id)
                            .is_some_and(|entry| now_check < entry.expires_at)
                    })
                    .map(|a| a.id.clone())
                    .collect()
            };
            self.limits_in_flight.wait_for(&waiting_ids).await;
        }
        let now_check = Utc::now();
        let stale_accounts: Vec<AccountRecord> = {
            let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            accounts
                .iter()
                .filter(|a| {
                    force
                        || !cache
                            .get(&a.id)
                            .is_some_and(|entry| now_check < entry.expires_at)
                })
                .cloned()
                .collect()
        };

        let freshly_fetched_ids = if stale_accounts.is_empty() {
            HashSet::new()
        } else if force {
            self.fetch_limits_accounts(stale_accounts, true).await
        } else {
            let ids: Vec<String> = stale_accounts.iter().map(|a| a.id.clone()).collect();
            let claimed = self.limits_in_flight.claim(ids);
            let claimed_set: HashSet<&str> = claimed.iter().map(String::as_str).collect();
            let to_fetch: Vec<AccountRecord> = stale_accounts
                .into_iter()
                .filter(|a| claimed_set.contains(a.id.as_str()))
                .collect();
            let _guard = InFlightGuard {
                tracker: Arc::clone(&self.limits_in_flight),
                ids: claimed,
            };
            self.fetch_limits_accounts(to_fetch, false).await
        };

        let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
        Ok(accounts
            .into_iter()
            .filter_map(|a| {
                cache.get(&a.id).map(|entry| {
                    let mut rep = entry.report.clone();
                    rep.from_cache = !freshly_fetched_ids.contains(&a.id)
                        && entry.fetched_at < call_started;
                    rep
                })
            })
            .collect())
    }

    /// Rank enabled accounts by remaining quota headroom so clients (like t3code) can pick
    /// the healthiest account automatically before creating or failing over a session.
    pub async fn recommend_account(
        &self,
        plugin_filter: Option<&str>,
        force: bool,
    ) -> Result<Value, String> {
        let accounts = self.list_accounts()?;
        let enabled_map: HashMap<String, AccountRecord> = accounts
            .into_iter()
            .filter(|a| a.enabled && plugin_filter.is_none_or(|p| a.plugin_id == p))
            .map(|a| (a.id.clone(), a))
            .collect();

        let limits = self.limits_cached(None, force).await?;
        let mut ranked: Vec<(f64, Value)> = Vec::new();
        for rep in limits {
            let Some(acct) = enabled_map.get(&rep.account_id) else {
                continue;
            };
            let (score, status, bottleneck) = score_account_headroom(&rep);
            ranked.push((
                score,
                json!({
                    "accountId": acct.id,
                    "label": acct.label,
                    "pluginId": acct.plugin_id,
                    "authenticated": rep.authenticated,
                    "score": (score * 1000.0).round() / 1000.0,
                    "status": status,
                    "bottleneck": bottleneck,
                    "plan": rep.plan,
                    "error": rep.error,
                }),
            ));
        }
        ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
        let recommended = ranked
            .iter()
            .find(|(score, _)| *score > 0.0)
            .map(|(_, v)| v.clone());
        let candidates: Vec<Value> = ranked.into_iter().map(|(_, v)| v).collect();
        Ok(json!({
            "recommended": recommended,
            "candidates": candidates,
        }))
    }

    /// Live runtime health, power state, warm harness/plugin pool, and lazy cache telemetry snapshot.
    pub async fn metrics(&self) -> Value {
        let conductors: Vec<Arc<SessionConductor>> = {
            self.conductors.lock().await.values().cloned().collect()
        };
        let mut warm_harnesses = 0usize;
        let mut busy_sessions = 0usize;
        for c in &conductors {
            warm_harnesses += c.warm_count().await;
            if c.is_busy().await {
                busy_sessions += 1;
            }
        }
        let warm_plugins = self.plugins.warm_count().await;
        let session_count = self
            .store
            .list_sessions(&[])
            .map(|s| s.len())
            .unwrap_or(0);
        let account_count = self.registry.list_accounts().map(|a| a.len()).unwrap_or(0);
        let plugin_count = self.registry.list_plugins().map(|p| p.len()).unwrap_or(0);

        let now_utc = Utc::now();
        let now_inst = Instant::now();
        let (limits_cache_entries, limits_valid_entries) = {
            let guard = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            (
                guard.len(),
                guard.values().filter(|e| now_utc < e.expires_at).count(),
            )
        };
        let (models_cache_accounts, models_valid_accounts) = {
            let guard = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            (
                guard.len(),
                guard.values().filter(|e| now_utc < e.expires_at).count(),
            )
        };
        let (plugins_cache_entries, plugins_valid_entries) = {
            let guard = self.plugins_cache.lock().unwrap_or_else(|e| e.into_inner());
            (
                guard.len(),
                guard.values().filter(|e| now_inst < e.expires_at).count(),
            )
        };
        let last_ping = self
            .last_plugin_ping
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();

        json!({
            "uptimeSecs": self.started_at.elapsed().as_secs(),
            "powerState": self.power_state(),
            "connectedClients": self.connected_clients(),
            "idleSecs": self.idle_elapsed().as_secs(),
            "sleepAfterSecs": self.sleep_after_secs(),
            "sleepingSince": self.sleeping_since(),
            "lastPluginPingAt": last_ping,
            "sessionCount": session_count,
            "loadedConductors": conductors.len(),
            "warmHarnesses": warm_harnesses,
            "warmPlugins": warm_plugins,
            "busySessions": busy_sessions,
            "accountCount": account_count,
            "pluginCount": plugin_count,
            "caches": {
                "limitsEntries": limits_cache_entries,
                "limitsValid": limits_valid_entries,
                "modelsAccounts": models_cache_accounts,
                "modelsValid": models_valid_accounts,
                "modelsWarm": models_valid_accounts > 0,
                "pluginsEntries": plugins_cache_entries,
                "pluginsValid": plugins_valid_entries,
                "pluginsWarm": plugins_valid_entries > 0,
            }
        })
    }

    pub async fn list_models(
        &self,
        account_filter: Option<&str>,
    ) -> Result<Vec<AccountModelEntry>, String> {
        self.list_models_cached(account_filter, false).await
    }

    /// Return addressable models across enabled accounts using per-account provider-declared TTLs.
    /// Pass `force = true` to query the provider freshly.
    pub async fn list_models_cached(
        &self,
        account_filter: Option<&str>,
        force: bool,
    ) -> Result<Vec<AccountModelEntry>, String> {
        Ok(self.list_models_catalog(account_filter, force).await?.models)
    }

    /// Fetch models for the given accounts directly from their plugins and persist the cache.
    async fn fetch_models_accounts(&self, accounts: Vec<AccountRecord>, force: bool) {
        const DEFAULT_MODELS_TTL_SECS: u64 = 300;
        if accounts.is_empty() {
            return;
        }
        let asked = self.with_changes(&accounts);
        let futs = accounts.into_iter().map(|acct| async move {
            let Ok(plugin) = self.registry.get_plugin(&acct.plugin_id) else {
                return (acct.id, Some((30u64, Vec::new(), false, Vec::new())));
            };
            let dir = self.registry.account_dir(&acct.id).display().to_string();
            match self.plugins.models_list(&plugin, &dir, force).await {
                Ok(res) => {
                    let ttl = res
                        .cache_ttl_secs
                        .unwrap_or(DEFAULT_MODELS_TTL_SECS)
                        .max(10);
                    let allows_custom = res.allows_custom_models;
                    let custom_hints = res.custom_model_hints;
                    let entries: Vec<AccountModelEntry> = res
                        .models
                        .into_iter()
                        .map(|model| {
                            let canonical = classify_model_descriptor(&acct.plugin_id, &model);
                            AccountModelEntry {
                                spec: format!("{}/{}", acct.id, model.id),
                                account_id: acct.id.clone(),
                                account_label: acct.label.clone(),
                                plugin_id: acct.plugin_id.clone(),
                                model,
                                canonical: Some(canonical),
                                plan_tier: None,
                            }
                        })
                        .collect();
                    (acct.id, Some((ttl, entries, allows_custom, custom_hints)))
                }
                Err(_) => (acct.id, None),
            }
        });
        let refreshed = join_all(futs).await;
        let now_done = Utc::now();
        let changed = {
            let mut cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            let changed = self.changed_since(asked);
            for (acct_id, found) in refreshed {
                if changed.contains(&acct_id) {
                    continue;
                }
                // A failed lookup says nothing about the models: keep the known ones for now.
                if found.is_none()
                    && let Some(known) = cache.get_mut(&acct_id)
                {
                    known.expires_at = now_done + chrono::Duration::seconds(30);
                    continue;
                }
                let (ttl_secs, entries, allows_custom_models, custom_model_hints) =
                    found.unwrap_or((30, Vec::new(), false, Vec::new()));
                cache.insert(
                    acct_id,
                    CachedModelsEntry {
                        fetched_at: now_done,
                        expires_at: now_done + chrono::Duration::seconds(ttl_secs as i64),
                        ttl_secs,
                        entries,
                        allows_custom_models,
                        custom_model_hints,
                    },
                );
            }
            persist_models_cache(&self.paths, &cache);
            self.existing(changed)
        };
        if !changed.is_empty() {
            Box::pin(self.fetch_models_accounts(changed, force)).await;
        }
    }

    /// Refresh stale account models in the background (coalesced per account).
    fn spawn_models_refresh(&self, accounts: Vec<AccountRecord>) {
        if accounts.is_empty() || tokio::runtime::Handle::try_current().is_err() {
            return;
        }
        let Some(eng) = self.self_weak.get().and_then(Weak::upgrade) else {
            return;
        };
        let claimed = self
            .models_in_flight
            .claim(accounts.iter().map(|a| a.id.clone()));
        if claimed.is_empty() {
            return;
        }
        let claimed_set: HashSet<&str> = claimed.iter().map(String::as_str).collect();
        let to_fetch: Vec<AccountRecord> = accounts
            .into_iter()
            .filter(|a| claimed_set.contains(a.id.as_str()))
            .collect();
        let guard = InFlightGuard {
            tracker: Arc::clone(&self.models_in_flight),
            ids: claimed,
        };
        tokio::spawn(async move {
            let _guard = guard;
            eng.fetch_models_accounts(to_fetch, false).await;
        });
    }

    async fn fetch_missing_models(&self, missing: Vec<AccountRecord>) {
        if missing.is_empty() {
            return;
        }
        let all_ids: Vec<String> = missing.iter().map(|a| a.id.clone()).collect();
        let claimed = self.models_in_flight.claim(all_ids.clone());
        if !claimed.is_empty() {
            let claimed_set: HashSet<&str> = claimed.iter().map(String::as_str).collect();
            let to_fetch: Vec<AccountRecord> = missing
                .into_iter()
                .filter(|a| claimed_set.contains(a.id.as_str()))
                .collect();
            let _guard = InFlightGuard {
                tracker: Arc::clone(&self.models_in_flight),
                ids: claimed,
            };
            self.fetch_models_accounts(to_fetch, false).await;
        }
        self.models_in_flight.wait_for(&all_ids).await;
    }

    /// Return known models immediately (even if stale) while refreshing stale accounts in the
    /// background. Waits only for accounts that have never been seen before.
    pub async fn models_or_refresh(
        &self,
        account_filter: Option<&str>,
    ) -> Result<Vec<AccountModelEntry>, String> {
        let accounts: Vec<AccountRecord> = match account_filter {
            Some(id) => vec![self.registry.get_account(id).map_err(|e| e.to_string())?],
            None => self.registry.list_accounts().map_err(|e| e.to_string())?,
        }
        .into_iter()
        .filter(|a| a.enabled)
        .collect();

        let now = Utc::now();
        let (missing, stale) = {
            let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            missing_and_stale(&accounts, |id| cache.get(id).map(|e| now >= e.expires_at))
        };
        if !stale.is_empty() {
            self.spawn_models_refresh(stale);
        }
        self.fetch_missing_models(missing).await;
        let lim_map = self.cached_limits_snapshot();
        let routing_cfg = self.routing.get_config();
        let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
        Ok(build_models_catalog(&accounts, &cache, &lim_map, &routing_cfg).models)
    }

    /// Return the full model catalog (discovered models + per-account custom-model capabilities)
    /// using per-account provider-declared TTLs. Pass `force = true` to query freshly.
    pub async fn list_models_catalog(
        &self,
        account_filter: Option<&str>,
        force: bool,
    ) -> Result<ModelsCatalogReport, String> {
        let accounts: Vec<AccountRecord> = match account_filter {
            Some(id) => vec![self.registry.get_account(id).map_err(|e| e.to_string())?],
            None => self.registry.list_accounts().map_err(|e| e.to_string())?,
        }
        .into_iter()
        .filter(|a| a.enabled)
        .collect();

        if !force {
            let now = Utc::now();
            let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            let all_fresh = accounts
                .iter()
                .all(|a| cache.get(&a.id).is_some_and(|e| now < e.expires_at));
            if all_fresh {
                let lim_map = self.cached_limits_snapshot();
                let routing_cfg = self.routing.get_config();
                return Ok(build_models_catalog(&accounts, &cache, &lim_map, &routing_cfg));
            }
        }

        // Singleflight lock so concurrent requests never stampede plugins.
        let _fetch_guard = self.models_fetch_lock.lock().await;
        if !force {
            let waiting_ids: Vec<String> = {
                let now_check = Utc::now();
                let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
                accounts
                    .iter()
                    .filter(|a| !cache.get(&a.id).is_some_and(|e| now_check < e.expires_at))
                    .map(|a| a.id.clone())
                    .collect()
            };
            self.models_in_flight.wait_for(&waiting_ids).await;
        }
        let now_check = Utc::now();
        let stale_accounts: Vec<AccountRecord> = {
            let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            accounts
                .iter()
                .filter(|a| force || !cache.get(&a.id).is_some_and(|e| now_check < e.expires_at))
                .cloned()
                .collect()
        };

        if !stale_accounts.is_empty() {
            if force {
                self.fetch_models_accounts(stale_accounts, true).await;
            } else {
                let ids: Vec<String> = stale_accounts.iter().map(|a| a.id.clone()).collect();
                let claimed = self.models_in_flight.claim(ids);
                let claimed_set: HashSet<&str> = claimed.iter().map(String::as_str).collect();
                let to_fetch: Vec<AccountRecord> = stale_accounts
                    .into_iter()
                    .filter(|a| claimed_set.contains(a.id.as_str()))
                    .collect();
                let _guard = InFlightGuard {
                    tracker: Arc::clone(&self.models_in_flight),
                    ids: claimed,
                };
                self.fetch_models_accounts(to_fetch, false).await;
            }
        }

        let lim_map = self.cached_limits_snapshot();
        let routing_cfg = self.routing.get_config();
        let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
        Ok(build_models_catalog(&accounts, &cache, &lim_map, &routing_cfg))
    }

    fn cached_limits_snapshot(&self) -> HashMap<String, AccountLimitsReport> {
        self.limits_cache
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|(k, v)| (k.clone(), v.report.clone()))
            .collect()
    }

    // ---- Canonical Routing, Work Categories, Replacement Rules & Tiers ----

    pub fn get_routing_config(&self) -> RoutingConfig {
        self.routing.get_config()
    }

    pub fn update_routing_config(&self, cfg: RoutingConfig) -> Result<RoutingConfig, String> {
        let updated = self.routing.update_config(cfg)?;
        self.notify_state("routing");
        Ok(updated)
    }

    pub fn reset_routing_category(&self, category_id: &str) -> Result<RoutingConfig, String> {
        let updated = self.routing.reset_category(category_id)?;
        self.notify_state("routing");
        Ok(updated)
    }

    pub async fn sync_routing_categories(
        &self,
        override_url: Option<&str>,
    ) -> Result<CategoriesSyncReport, String> {
        let report = self.routing.sync_from_upstream(override_url).await?;
        self.notify_state("routing");
        Ok(report)
    }

    /// Resolve one or more canonical model selectors, work categories, or explicit `<account>/<model>`
    /// specs into concrete ranked candidates using replacement rules, plan tiers (`20x > 10x > team > 1x > local > api`),
    /// per-session round-robin, and live limits.
    pub async fn resolve_route(
        &self,
        selectors: &[String],
        effort: Option<&str>,
        fast: Option<bool>,
        advance_rr: bool,
    ) -> Result<RouteResolution, String> {
        self.resolve_route_from(None, selectors, effort, fast, advance_rr).await
    }

    /// Like [`Self::resolve_route`], keeping a session on `current` when nothing beats it.
    pub async fn resolve_route_from(
        &self,
        current: Option<&ModelTarget>,
        selectors: &[String],
        effort: Option<&str>,
        fast: Option<bool>,
        advance_rr: bool,
    ) -> Result<RouteResolution, String> {
        // Per-provider TTL caches make repeated resolves instant.
        let limits = self.limits_cached(None, false).await.unwrap_or_default();
        let models = self.list_models_cached(None, false).await.unwrap_or_default();
        self.route_with(current, selectors, effort, fast, advance_rr, limits, models)
    }

    #[allow(clippy::too_many_arguments)]
    fn route_with(
        &self,
        current: Option<&ModelTarget>,
        selectors: &[String],
        effort: Option<&str>,
        fast: Option<bool>,
        advance_rr: bool,
        limits: Vec<AccountLimitsReport>,
        models: Vec<AccountModelEntry>,
    ) -> Result<RouteResolution, String> {
        let known_ids: HashSet<String> = self
            .list_accounts()?
            .into_iter()
            .filter(|a| a.enabled)
            .map(|a| a.id)
            .collect();
        let limits: HashMap<String, AccountLimitsReport> = limits
            .into_iter()
            .map(|r| (r.account_id.clone(), r))
            .collect();
        let cfg = self.routing.get_config();
        Ok(resolve_route_from(
            current,
            selectors,
            effort,
            fast,
            &models,
            &known_ids,
            &limits,
            &cfg,
            &self.routing,
            advance_rr,
        ))
    }

    /// Like [`Self::resolve_route`], but with what is known now, while old answers are refreshed in
    /// the background. Waits for accounts never seen before, and when what is known leaves no usable
    /// model: that may have changed.
    pub async fn resolve_route_fast(
        &self,
        current: Option<&ModelTarget>,
        selectors: &[String],
        effort: Option<&str>,
        fast: Option<bool>,
        advance_rr: bool,
    ) -> Result<RouteResolution, String> {
        let (limits, models) =
            tokio::join!(self.limits_or_refresh(None), self.models_or_refresh(None));
        let known = self.route_with(
            current,
            selectors,
            effort,
            fast,
            advance_rr,
            limits.unwrap_or_default(),
            models.unwrap_or_default(),
        )?;
        if known.matched && known.candidates.first().is_some_and(|best| best.healthy) {
            return Ok(known);
        }
        self.resolve_route_from(current, selectors, effort, fast, advance_rr)
            .await
    }

    /// While a usage check fails, the last one that said something stands in.
    fn fill_in_last_good(&self, limits: &mut HashMap<String, AccountLimitsReport>) {
        let last_good = self.last_good_limits.lock().unwrap_or_else(|e| e.into_inner());
        for (id, report) in limits.iter_mut() {
            if !says_something(report)
                && let Some(good) = last_good.get(id)
            {
                *report = good.clone();
            }
        }
    }

    /// Resolve a running session's route right before a turn. Uses known limits and models at once
    /// and refreshes stale accounts in the background; waits (up to `TURN_ROUTE_WAIT`) only for
    /// accounts never seen before.
    async fn resolve_route_for_turn(
        self: &Arc<Self>,
        current: &ModelTarget,
        selectors: &[String],
        effort: Option<&str>,
        fast: Option<bool>,
    ) -> Result<RouteResolution, String> {
        let accounts: Vec<AccountRecord> =
            self.list_accounts()?.into_iter().filter(|a| a.enabled).collect();
        let now = Utc::now();

        let (missing_limits, stale_limits) = {
            let cache = self.limits_cache.lock().unwrap_or_else(|e| e.into_inner());
            missing_and_stale(&accounts, |id| cache.get(id).map(|e| now >= e.expires_at))
        };
        let (missing_models, stale_models) = {
            let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            missing_and_stale(&accounts, |id| cache.get(id).map(|e| now >= e.expires_at))
        };

        if !stale_limits.is_empty() {
            self.spawn_limits_refresh(stale_limits);
        }
        if !stale_models.is_empty() {
            self.spawn_models_refresh(stale_models);
        }

        if !missing_limits.is_empty() || !missing_models.is_empty() {
            let eng = Arc::clone(self);
            let refresh = tokio::spawn(async move {
                let _ = tokio::join!(
                    eng.fetch_missing_limits(missing_limits),
                    eng.fetch_missing_models(missing_models),
                );
            });
            let _ = tokio::time::timeout(TURN_ROUTE_WAIT, refresh).await;
        }

        let mut limits = self.cached_limits_snapshot();
        self.fill_in_last_good(&mut limits);
        if limits.get(&current.account_id).is_some_and(|r| r.error.is_some()) {
            limits.remove(&current.account_id);
        }

        let cfg = self.routing.get_config();
        let models = {
            let cache = self.models_cache.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(unknown) = accounts.iter().find(|a| !cache.contains_key(&a.id)) {
                return Err(format!("the models of `{}` are not known yet", unknown.id));
            }
            build_models_catalog(&accounts, &cache, &limits, &cfg).models
        };
        let known_ids = accounts.into_iter().map(|a| a.id).collect();
        let mut resolution = resolve_route_from(
            Some(current),
            selectors,
            effort,
            fast,
            &models,
            &known_ids,
            &limits,
            &cfg,
            &self.routing,
            false,
        );
        // With every account exhausted there is nothing better to move to.
        let found = &mut resolution.candidates;
        if found.first().is_some_and(|best| !best.healthy)
            && let Some(at) = found
                .iter()
                .position(|c| c.account_id == current.account_id && c.model == current.model)
        {
            found[..=at].rotate_right(1);
        }
        Ok(resolution)
    }

    /// Resolve selectors into `(primary_target, fallback_targets, full_resolution)`.
    /// A session that is already running passes its `current` target.
    /// Returns a descriptive error if nothing in the list matches any available model/account.
    pub async fn resolve_session_targets(
        &self,
        current: Option<&ModelTarget>,
        selectors: &[String],
        effort: Option<&str>,
        fast: Option<bool>,
        advance_rr: bool,
    ) -> Result<(ModelTarget, Vec<ModelTarget>, RouteResolution), String> {
        let res = self
            .resolve_route_fast(current, selectors, effort, fast, advance_rr)
            .await?;
        targets_from_resolution(selectors, res)
    }

    /// The first model of any account, for a session that names none.
    async fn first_model(&self) -> Option<AccountModelEntry> {
        let known = self.models_or_refresh(None).await.unwrap_or_default();
        if let Some(first) = known.into_iter().next() {
            return Some(first);
        }
        self.list_models(None).await.ok()?.into_iter().next()
    }

    // ---- Sessions ----

    pub async fn create_session(&self, mut new: NewSession) -> Result<Arc<SessionConductor>, String> {
        if let Ok(cwd) = crate::conductor::resolve_cwd(&new.cwd, false) {
            new.cwd = cwd;
        }
        // Validate any explicitly provided fallback target accounts exist.
        for fb in &new.fallback_targets {
            self.registry
                .get_account(&fb.account_id)
                .map_err(|e| e.to_string())?;
        }
        // If no model was explicitly passed, default to the first available model across accounts.
        if new.active_target.is_none()
            && let Some(first) = self.first_model().await
        {
            new.active_target = Some(ModelTarget {
                account_id: first.account_id.clone(),
                model: first.model.id.clone(),
                effort: None,
                fast_mode: false,
            });
        }

        let meta = self
            .store
            .create_session(new)
            .map_err(|e| e.to_string())?;
        let sid = meta.session_id.clone();
        let conductor = self.register_conductor(meta).await;
        self.notify_state("sessions");
        tracing::info!(session_id = %sid, "created omni session");
        Ok(conductor)
    }

    /// Delete a session everywhere: its history, its pictures, its words in the request history, and
    /// every conversation that providers have of it. With `wait`, returns those that a provider still
    /// has. The clean-up tries them again.
    pub async fn delete_session(&self, session_id: &str, wait: bool) -> Result<Vec<Value>, String> {
        let copies = self.delete_history(session_id).await?;
        // First on the list, so that a later round finds them if Omni stops now.
        self.let_go_of(&copies).await;
        if wait {
            return Ok(self.delete_copies(copies).await);
        }
        if let Some(engine) = self.self_weak.get().and_then(Weak::upgrade) {
            tokio::spawn(async move { engine.delete_copies(copies).await });
        }
        Ok(vec![])
    }

    /// Delete what Omni itself has of a session. Returns what providers still have of it.
    pub(crate) async fn delete_history(&self, session_id: &str) -> Result<Copies, String> {
        let existing = self.conductors.lock().await.remove(session_id);
        if let Some(conductor) = existing {
            conductor.cancel().await;
            conductor.shutdown().await;
        }
        // Its log says which ones there are, so look before it goes.
        let copies = self.copies_of(session_id).await?;
        self.store
            .delete_session(session_id)
            .map_err(|e| e.to_string())?;
        self.traces.forget_session(session_id);
        self.notify_state("sessions");
        tracing::info!(session_id, "deleted omni session");
        Ok(copies)
    }

    pub(crate) async fn open_sessions(&self) -> Vec<Arc<SessionConductor>> {
        self.conductors.lock().await.values().cloned().collect()
    }

    pub(crate) async fn conductor_of(&self, session_id: &str) -> Option<Arc<SessionConductor>> {
        self.conductors.lock().await.get(session_id).cloned()
    }

    /// Let go of the provider conversations of a session that were not used since `before`.
    pub(crate) async fn drop_idle_bindings(
        &self,
        session_id: &str,
        before: i64,
    ) -> Result<Vec<AccountBinding>, String> {
        // Held, so that nobody opens the session while its file changes.
        let open = self.conductors.lock().await;
        if let Some(conductor) = open.get(session_id).cloned() {
            drop(open);
            return conductor.drop_idle_copies(before).await;
        }
        // Another process may have it open, and stops the provider's program a while after a turn.
        let before = before.min(chrono::Utc::now().timestamp_millis() - 3_600_000);
        let mut meta = self.store.load_meta(session_id).map_err(|e| e.to_string())?;
        let dropped = crate::conductor::idle_bindings(&meta, before, |_| false);
        for binding in &dropped {
            meta.bindings.remove(&binding.account_id);
        }
        if !dropped.is_empty() {
            self.store.save_meta(&meta).map_err(|e| e.to_string())?;
        }
        Ok(dropped)
    }

    /// Atomically rename an Omni session ID while keeping all canonical history,
    /// warm harnesses, and per-account native provider bindings intact.
    pub async fn rename_session_id(&self, old_id: &str, new_id: &str) -> Result<SessionMeta, String> {
        omni_protocol::validate_session_id(new_id)?;
        if old_id == new_id {
            let conductor = self.load_session(old_id).await?;
            return Ok(conductor.meta_snapshot().await);
        }

        let loaded = {
            let map = self.conductors.lock().await;
            let case_only = old_id.eq_ignore_ascii_case(new_id);
            if !case_only && map.contains_key(new_id) {
                return Err(format!("session already exists: {new_id}"));
            }
            map.get(old_id).cloned()
        };

        let updated = if let Some(conductor) = loaded {
            let meta = conductor.rename_id(new_id).await?;
            let mut map = self.conductors.lock().await;
            map.remove(old_id);
            map.insert(meta.session_id.clone(), conductor);
            meta
        } else {
            self.store
                .rename_session_id(old_id, new_id)
                .map_err(|e| e.to_string())?
        };

        self.traces.rename_session(old_id, &updated.session_id);
        self.store.copies.rename_session(old_id, &updated.session_id);
        self.notify_state("sessions");
        tracing::info!(old_id, new_id = %updated.session_id, "renamed omni session ID");
        Ok(updated)
    }

    /// Fork an existing session at `at_seq` (or tip) into an independent new session,
    /// optionally specifying a custom `new_session_id`, worktree/cwd, model target, or title.
    pub async fn fork_session(
        &self,
        source_id: &str,
        new_session_id: Option<String>,
        at_seq: Option<u64>,
        new_cwd: Option<String>,
        new_target: Option<ModelTarget>,
        new_title: Option<String>,
    ) -> Result<Arc<SessionConductor>, String> {
        let resolved_cwd = match new_cwd {
            Some(raw) if !raw.trim().is_empty() => Some(crate::conductor::resolve_cwd(&raw, true)?),
            _ => None,
        };
        if let Some(ref target) = new_target {
            self.registry
                .get_account(&target.account_id)
                .map_err(|e| e.to_string())?;
        }
        let meta = self
            .store
            .fork_session(
                source_id,
                new_session_id,
                at_seq,
                resolved_cwd,
                new_target,
                new_title,
            )
            .map_err(|e| e.to_string())?;
        let sid = meta.session_id.clone();
        let conductor = self.register_conductor(meta).await;
        self.notify_state("sessions");
        tracing::info!(source_id, forked_id = %sid, ?at_seq, "forked omni session");
        Ok(conductor)
    }

    pub async fn load_session(&self, session_id: &str) -> Result<Arc<SessionConductor>, String> {
        // Held while loading, so that two requests cannot open the same session twice.
        let mut open = self.conductors.lock().await;
        if let Some(existing) = open.get(session_id) {
            return Ok(Arc::clone(existing));
        }
        let meta = self
            .store
            .open_session(session_id)
            .map_err(|e| e.to_string())?;
        let conductor = self.build_conductor(meta).await;
        open.insert(session_id.to_owned(), Arc::clone(&conductor));
        Ok(conductor)
    }

    async fn register_conductor(&self, meta: SessionMeta) -> Arc<SessionConductor> {
        let sid = meta.session_id.clone();
        let conductor = self.build_conductor(meta).await;
        self.conductors.lock().await.insert(sid, Arc::clone(&conductor));
        conductor
    }

    async fn build_conductor(&self, meta: SessionMeta) -> Arc<SessionConductor> {
        let conductor = SessionConductor::new(
            meta,
            self.store.clone(),
            self.registry.clone(),
            self.plugins.clone(),
            self.traces.clone(),
        );
        if let Some(weak_eng) = self.self_weak.get().cloned() {
            let resolver: RouteResolverFn = Arc::new(move |req: RouteRequest| {
                let weak_eng = weak_eng.clone();
                Box::pin(async move {
                    let Some(eng) = weak_eng.upgrade() else {
                        return Err("omni engine shut down".to_owned());
                    };
                    let RouteRequest { current, selectors, effort, fast_mode } = req;
                    let res = match &current {
                        Some(current) => {
                            eng.resolve_route_for_turn(current, &selectors, effort.as_deref(), fast_mode)
                                .await?
                        }
                        None => {
                            eng.resolve_route_fast(None, &selectors, effort.as_deref(), fast_mode, false)
                                .await?
                        }
                    };
                    if !res.matched || res.candidates.is_empty() {
                        return Err(res
                            .error
                            .unwrap_or_else(|| "no matching model candidate available".to_owned()));
                    }
                    Ok(res
                        .candidates
                        .into_iter()
                        .map(|c| ModelTarget {
                            account_id: c.account_id,
                            model: c.model,
                            effort: c.effort,
                            fast_mode: c.fast_mode,
                        })
                        .collect())
                })
            });
            conductor.set_route_resolver(Some(resolver)).await;
        }
        // Forward both live ACP stream chunks and committed canonical events to the dashboard WS,
        // if one is listening.
        let mut rx = conductor.subscribe();
        let dash_tx = self.dashboard_tx.clone();
        tokio::spawn(async move {
            loop {
                let msg = match rx.recv().await {
                    Ok(value) => value,
                    Err(broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(broadcast::error::RecvError::Closed) => break,
                };
                if dash_tx.receiver_count() == 0 {
                    continue;
                }
                let _ = dash_tx.send(match msg.as_ref().clone() {
                    SessionBroadcast::CanonicalEvent(event) => DashboardEvent::SessionEvent { event },
                    SessionBroadcast::AcpUpdate(update) => DashboardEvent::AcpStreamUpdate { update },
                });
            }
        });
        conductor
    }

    pub async fn list_sessions(&self) -> Result<Vec<SessionSummary>, String> {
        let busy_ids = {
            let map = self.conductors.lock().await;
            let mut ids = Vec::new();
            for (id, c) in map.iter() {
                if c.is_busy().await {
                    ids.push(id.clone());
                }
            }
            ids
        };
        self.store
            .list_sessions(&busy_ids)
            .map_err(|e| e.to_string())
    }

    pub fn read_session_events(&self, session_id: &str, since_seq: Option<u64>) -> Result<Vec<Event>, String> {
        self.store
            .read_events(session_id, since_seq)
            .map_err(|e| e.to_string())
    }

    /// The thinking levels a target takes: Omni's own, then those only its model has.
    pub async fn effort_levels(&self, target: Option<&ModelTarget>) -> Vec<String> {
        let models = match target {
            Some(t) => self.models_or_refresh(Some(&t.account_id)).await.unwrap_or_default(),
            None => Vec::new(),
        };
        effort_levels(target, &models)
    }

    pub async fn session_config_options(&self, meta: &SessionMeta) -> Vec<SessionConfigOption> {
        let models = self.models_or_refresh(None).await.unwrap_or_default();
        let efforts = effort_levels(meta.active_target.as_ref(), &models);
        let mut model_choices: Vec<ConfigOptionChoice> = Vec::new();
        let routing_cfg = self.routing.get_config();
        for cat in routing_cfg.categories.values() {
            model_choices.push(ConfigOptionChoice {
                value: cat.id.clone(),
                name: format!("Category: {}", cat.label),
                description: Some(format!(
                    "{} ({})",
                    cat.description,
                    cat.models.join(" -> ")
                )),
            });
        }
        model_choices.extend(models.into_iter().map(|m| {
            let tier_str = m
                .plan_tier
                .map(|t| format!(" · {}", t.as_str()))
                .unwrap_or_default();
            let canon_str = m
                .canonical
                .as_ref()
                .map(|c| format!(" · {}", c.canonical_id))
                .unwrap_or_default();
            ConfigOptionChoice {
                value: m.spec,
                name: format!("{} ({})", m.model.name, m.account_label),
                description: Some(format!("plugin: {}{}{}", m.plugin_id, tier_str, canon_str)),
            }
        }));
        let current_model = meta
            .active_target
            .as_ref()
            .map(ModelTarget::to_spec)
            .unwrap_or_default();
        if !current_model.is_empty() && !model_choices.iter().any(|c| c.value == current_model) {
            model_choices.insert(
                0,
                ConfigOptionChoice {
                    value: current_model.clone(),
                    name: format!("{current_model} (custom)"),
                    description: Some("custom model ID".into()),
                },
            );
        }
        let current_effort = meta
            .active_target
            .as_ref()
            .and_then(|t| t.effort.clone())
            .unwrap_or_else(|| "medium".into());
        let current_fast_mode = meta
            .active_target
            .as_ref()
            .is_some_and(|t| t.fast_mode);

        vec![
            SessionConfigOption {
                id: "model".into(),
                name: "Model".into(),
                description: Some("Target <account_id>/<model_id>".into()),
                category: Some("model".into()),
                option_type: "select".into(),
                current_value: current_model,
                options: model_choices,
            },
            SessionConfigOption {
                id: "effort".into(),
                name: "Thinking Effort".into(),
                description: Some(
                    "Model-agnostic thinking effort (none..max), plus the levels only this model has; unsupported levels fall back deterministically per model".into(),
                ),
                category: Some("thought_level".into()),
                option_type: "select".into(),
                current_value: current_effort,
                options: efforts
                    .into_iter()
                    .map(|value| ConfigOptionChoice {
                        name: effort_name(&value),
                        value,
                        description: None,
                    })
                    .collect(),
            },
            SessionConfigOption {
                id: "fast_mode".into(),
                name: "Fast Mode".into(),
                description: Some("Enable high-speed priority tier on models that support it (higher cost)".into()),
                category: Some("mode".into()),
                option_type: "select".into(),
                current_value: if current_fast_mode { "true" } else { "false" }.into(),
                options: vec![
                    ConfigOptionChoice {
                        value: "false".into(),
                        name: "Standard (default)".into(),
                        description: None,
                    },
                    ConfigOptionChoice {
                        value: "true".into(),
                        name: "Fast mode".into(),
                        description: None,
                    },
                ],
            },
            SessionConfigOption {
                id: "permission_mode".into(),
                name: "Permissions".into(),
                description: Some("How southbound tool permissions are handled".into()),
                category: Some("mode".into()),
                option_type: "select".into(),
                current_value: match meta.permission_mode {
                    PermissionMode::AllowAll => "allow_all",
                    PermissionMode::Forward => "forward",
                    PermissionMode::DenyAll => "deny_all",
                }
                .into(),
                options: vec![
                    ConfigOptionChoice {
                        value: "allow_all".into(),
                        name: "Allow all (default)".into(),
                        description: None,
                    },
                    ConfigOptionChoice {
                        value: "forward".into(),
                        name: "Forward to client".into(),
                        description: None,
                    },
                    ConfigOptionChoice {
                        value: "deny_all".into(),
                        name: "Deny all".into(),
                        description: None,
                    },
                ],
            },
            SessionConfigOption {
                id: "delivery_mode".into(),
                name: "Mid-turn Delivery".into(),
                description: Some("Immediate inject/cancel vs. wait in queue".into()),
                category: Some("mode".into()),
                option_type: "select".into(),
                current_value: match meta.delivery_mode {
                    DeliveryMode::Inject => "inject",
                    DeliveryMode::Queue => "queue",
                }
                .into(),
                options: vec![
                    ConfigOptionChoice {
                        value: "inject".into(),
                        name: "Inject immediately (default)".into(),
                        description: None,
                    },
                    ConfigOptionChoice {
                        value: "queue".into(),
                        name: "Queue until turn ends".into(),
                        description: None,
                    },
                ],
            },
        ]
    }

    pub async fn shutdown(&self) {
        let mut map = self.conductors.lock().await;
        for (_, c) in map.drain() {
            c.shutdown().await;
        }
        drop(map);
        let _ = self.plugins.shutdown_all().await;
    }
}

/// The accounts nothing is known about yet, and those whose answer is old.
fn missing_and_stale(
    accounts: &[AccountRecord],
    is_old: impl Fn(&str) -> Option<bool>,
) -> (Vec<AccountRecord>, Vec<AccountRecord>) {
    let with = |wanted: Option<bool>| {
        accounts
            .iter()
            .filter(|a| is_old(&a.id) == wanted)
            .cloned()
            .collect()
    };
    (with(None), with(Some(true)))
}

fn targets_from_resolution(
    selectors: &[String],
    res: RouteResolution,
) -> Result<(ModelTarget, Vec<ModelTarget>, RouteResolution), String> {
    if !res.matched || res.candidates.is_empty() {
        return Err(res.error.unwrap_or_else(|| {
            format!("no available model matched [{}]", selectors.join(", "))
        }));
    }
    let mut iter = res.candidates.iter().map(|c| ModelTarget {
        account_id: c.account_id.clone(),
        model: c.model.clone(),
        effort: c.effort.clone(),
        fast_mode: c.fast_mode,
    });
    let primary = iter.next().unwrap();
    let fallbacks: Vec<ModelTarget> = iter.collect();
    Ok((primary, fallbacks, res))
}

fn build_models_catalog(
    accounts: &[AccountRecord],
    cache: &HashMap<String, CachedModelsEntry>,
    limits_map: &HashMap<String, AccountLimitsReport>,
    routing_cfg: &RoutingConfig,
) -> ModelsCatalogReport {
    let mut models = Vec::new();
    let mut providers = Vec::with_capacity(accounts.len());
    for acct in accounts {
        let lim = limits_map.get(&acct.id);
        if let Some(entry) = cache.get(&acct.id) {
            for item in &entry.entries {
                let mut cloned = item.clone();
                cloned.account_label = acct.label.clone();
                let is_local = cloned.canonical.as_ref().is_some_and(|c| c.is_local);
                cloned.plan_tier = Some(detect_plan_tier(
                    &acct.id,
                    &acct.plugin_id,
                    cloned.model.slot.as_deref(),
                    is_local,
                    lim,
                    routing_cfg,
                ));
                models.push(cloned);
            }
            providers.push(ProviderModelCapabilities {
                account_id: acct.id.clone(),
                account_label: acct.label.clone(),
                plugin_id: acct.plugin_id.clone(),
                allows_custom_models: entry.allows_custom_models,
                custom_model_hints: entry.custom_model_hints.clone(),
            });
        } else {
            providers.push(ProviderModelCapabilities {
                account_id: acct.id.clone(),
                account_label: acct.label.clone(),
                plugin_id: acct.plugin_id.clone(),
                allows_custom_models: false,
                custom_model_hints: Vec::new(),
            });
        }
    }
    ModelsCatalogReport { models, providers }
}

fn effort_levels(target: Option<&ModelTarget>, models: &[AccountModelEntry]) -> Vec<String> {
    let mut levels: Vec<String> =
        ["none", "low", "medium", "high", "xhigh", "max"].map(String::from).to_vec();
    let model = target
        .and_then(|t| models.iter().find(|m| m.account_id == t.account_id && m.model.id == t.model));
    for level in model.into_iter().flat_map(|m| &m.model.efforts) {
        let level = level.to_lowercase();
        if !levels.contains(&level) {
            levels.push(level);
        }
    }
    levels
}

fn effort_name(level: &str) -> String {
    match level {
        "none" => "No thinking".into(),
        "xhigh" => "XHigh".into(),
        _ => {
            let mut chars = level.chars();
            chars.next().map(|c| c.to_uppercase().chain(chars).collect()).unwrap_or_default()
        }
    }
}

/// False for a check that failed, or that came back signed in but without a plan or any usage.
fn says_something(report: &AccountLimitsReport) -> bool {
    report.error.is_none()
        && (!report.authenticated || report.plan.is_some() || !report.meters.is_empty())
}

fn remember_good_limits(
    last_good: &mut HashMap<String, AccountLimitsReport>,
    report: &AccountLimitsReport,
) {
    if !says_something(report) {
        return;
    }
    if report.authenticated {
        last_good.insert(report.account_id.clone(), report.clone());
    } else {
        last_good.remove(&report.account_id);
    }
}

fn load_persisted_limits_cache(paths: &OmniPaths) -> HashMap<String, CachedLimitsEntry> {
    let path = paths.limits_cache_file();
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return HashMap::new();
    };
    serde_json::from_str::<HashMap<String, CachedLimitsEntry>>(&raw).unwrap_or_default()
}

fn persist_limits_cache(paths: &OmniPaths, cache: &HashMap<String, CachedLimitsEntry>) {
    if let Ok(bytes) = serde_json::to_vec_pretty(cache) {
        let _ = atomic_write_private(&paths.limits_cache_file(), &bytes);
    }
}

fn load_persisted_models_cache(paths: &OmniPaths) -> HashMap<String, CachedModelsEntry> {
    let path = paths.models_cache_file();
    let Ok(raw) = std::fs::read_to_string(&path) else {
        return HashMap::new();
    };
    serde_json::from_str::<HashMap<String, CachedModelsEntry>>(&raw).unwrap_or_default()
}

fn persist_models_cache(paths: &OmniPaths, cache: &HashMap<String, CachedModelsEntry>) {
    if let Ok(bytes) = serde_json::to_vec_pretty(cache) {
        let _ = atomic_write_private(&paths.models_cache_file(), &bytes);
    }
}

fn score_account_headroom(rep: &AccountLimitsReport) -> (f64, &'static str, Option<String>) {
    if !rep.authenticated || rep.error.is_some() {
        return (-1.0, "unauthenticated", rep.error.clone());
    }
    let primary_meters: Vec<_> = rep
        .meters
        .iter()
        .filter(|m| !m.is_overage && m.state != MeterState::Disabled && m.state != MeterState::Locked)
        .collect();
    if primary_meters.is_empty() {
        return (0.85, "available", None);
    }
    if primary_meters.iter().any(|m| m.state == MeterState::Exhausted) {
        let label = primary_meters
            .iter()
            .find(|m| m.state == MeterState::Exhausted)
            .map(|m| m.label.clone());
        return (0.0, "exhausted", label);
    }
    if primary_meters
        .iter()
        .all(|m| matches!(m.kind, QuotaKind::Unlimited))
    {
        return (1.0, "unlimited", None);
    }
    let mut min_free = 1.0_f64;
    let mut bottleneck: Option<String> = None;
    let mut saw_ratio = false;
    for m in primary_meters {
        if let Some(used_ratio) = m.used_ratio {
            saw_ratio = true;
            let free = (1.0 - used_ratio).clamp(0.0, 1.0);
            if free < min_free {
                min_free = free;
                bottleneck = Some(m.label.clone());
            }
        }
    }
    if !saw_ratio {
        return (0.85, "available", None);
    }
    if min_free <= 0.0 {
        (0.0, "exhausted", bottleneck)
    } else if min_free < 0.15 {
        (min_free, "low", bottleneck)
    } else {
        (min_free, "healthy", bottleneck)
    }
}
