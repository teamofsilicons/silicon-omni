//! Out-of-process JSON-RPC 2.0 client pool for talking to Omni plugin executables.
//!
//! Keeps one warm control process per plugin so multi-step interactive auth flows
//! (OAuth PKCE state, local callback listeners, device-code sessions) persist across
//! `auth/start` -> `auth/submit` calls and control RPCs avoid cold process startup.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::{Duration, Instant};

use omni_protocol::{
    AccountAuthReport, AccountDirParams, AuthLogoutParams, AuthMethodDescriptor,
    AuthMethodsResult, AuthStartParams, AuthStep, AuthSubmitParams, DiscardSessionParams, DiscardSessionResult,
    LimitsGetResult, ModelsListResult, PluginActionDescriptor, PluginActionsResult, PluginHealth, PluginPong,
    PrepareSpawnParams, RpcError, RpcMessage, RpcRequest, RunActionParams, RunActionResult,
    SeedSessionParams, SeedSessionResult, SpawnSpec, SteerParams, TransformBlocksParams,
    TransformBlocksResult, pcp_method,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{Mutex, oneshot};

use crate::env;
use crate::registry::LoadedPlugin;

const DEFAULT_RPC_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, thiserror::Error)]
pub enum PluginClientError {
    #[error("failed to spawn plugin `{plugin}`: {source}")]
    Spawn {
        plugin: String,
        source: std::io::Error,
    },
    #[error("plugin `{plugin}` closed unexpectedly")]
    Closed { plugin: String },
    #[error("plugin `{plugin}` RPC `{method}` timed out after {secs}s")]
    Timeout {
        plugin: String,
        method: String,
        secs: u64,
    },
    #[error("plugin `{plugin}` RPC `{method}` failed ({code}): {message}")]
    Rpc {
        plugin: String,
        method: String,
        code: i64,
        message: String,
    },
    #[error("serialization error: {0}")]
    Json(#[from] serde_json::Error),
}

impl PluginClientError {
    pub fn to_rpc_error(&self) -> RpcError {
        match self {
            Self::Rpc { code, message, .. } => RpcError::new(*code, message.clone()),
            _ => RpcError::internal(self.to_string()),
        }
    }
}

struct LivePluginProcess {
    plugin_id: String,
    stdin: Mutex<ChildStdin>,
    pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>>,
    next_id: AtomicI64,
    alive: Arc<AtomicBool>,
    /// When a call other than a ping last started or ended.
    last_used: std::sync::Mutex<Instant>,
    _child: Mutex<Child>,
}

impl LivePluginProcess {
    fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    fn touch(&self) {
        *self.last_used.lock().unwrap_or_else(|e| e.into_inner()) = Instant::now();
    }

    async fn is_idle_for(&self, idle: Duration) -> bool {
        self.pending.lock().await.is_empty()
            && self.last_used.lock().unwrap_or_else(|e| e.into_inner()).elapsed() >= idle
    }

    fn spawn(plugin: &LoadedPlugin) -> Result<Arc<Self>, PluginClientError> {
        let mut cmd = Command::new(&plugin.executable);
        cmd.args(&plugin.manifest.args)
            .current_dir(&plugin.dir)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);

        cmd.env_clear();
        for (k, v) in env::child_env() {
            cmd.env(k, v);
        }

        let mut child = cmd.spawn().map_err(|source| PluginClientError::Spawn {
            plugin: plugin.manifest.id.clone(),
            source,
        })?;

        let stdin = child.stdin.take().ok_or_else(|| PluginClientError::Closed {
            plugin: plugin.manifest.id.clone(),
        })?;
        let stdout = child.stdout.take().ok_or_else(|| PluginClientError::Closed {
            plugin: plugin.manifest.id.clone(),
        })?;
        let stderr = child.stderr.take();

        let pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let alive = Arc::new(AtomicBool::new(true));

        let plugin_id = plugin.manifest.id.clone();

        // Drain stderr to tracing logs.
        if let Some(stderr) = stderr {
            let pid = plugin_id.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if !line.trim().is_empty() {
                        tracing::debug!(plugin = %pid, stderr = %line, "plugin stderr");
                    }
                }
            });
        }

        // Background stdout reader resolving pending RPC calls.
        let reader_pending = Arc::clone(&pending);
        let reader_alive = Arc::clone(&alive);
        let pid_reader = plugin_id.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                match RpcMessage::parse_line(trimmed) {
                    Ok(RpcMessage::Response(resp)) => {
                        if let omni_protocol::RpcId::Number(id) = resp.id {
                            let tx = reader_pending.lock().await.remove(&id);
                            if let Some(tx) = tx {
                                let res = match resp.error {
                                    Some(err) => Err(err),
                                    None => Ok(resp.result.unwrap_or(Value::Null)),
                                };
                                let _ = tx.send(res);
                            }
                        }
                    }
                    Ok(_) => {}
                    Err(err) => {
                        tracing::warn!(plugin = %pid_reader, "unparseable plugin line: {err}");
                    }
                }
            }
            // Mark process dead and drop all remaining waiters so callers observe `Closed`
            // and `PluginClientPool::call_with_retry` automatically respawns cleanly.
            reader_alive.store(false, Ordering::SeqCst);
            let mut map = reader_pending.lock().await;
            map.clear();
        });

        Ok(Arc::new(Self {
            plugin_id,
            stdin: Mutex::new(stdin),
            pending,
            next_id: AtomicI64::new(1),
            alive,
            last_used: std::sync::Mutex::new(Instant::now()),
            _child: Mutex::new(child),
        }))
    }

    async fn call<P: Serialize, R: DeserializeOwned>(
        &self,
        method: &str,
        params: Option<&P>,
        timeout: Duration,
    ) -> Result<R, PluginClientError> {
        if !self.is_alive() {
            return Err(PluginClientError::Closed {
                plugin: self.plugin_id.clone(),
            });
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let params_val = match params {
            Some(p) => Some(serde_json::to_value(p)?),
            None => None,
        };
        let req = RpcRequest::new(id, method, params_val);
        let mut line = serde_json::to_string(&req)?;
        line.push('\n');

        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);

        {
            let mut stdin = self.stdin.lock().await;
            if stdin.write_all(line.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                self.pending.lock().await.remove(&id);
                return Err(PluginClientError::Closed {
                    plugin: self.plugin_id.clone(),
                });
            }
        }

        let resp = match tokio::time::timeout(timeout, rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => {
                return Err(PluginClientError::Closed {
                    plugin: self.plugin_id.clone(),
                });
            }
            Err(_) => {
                self.pending.lock().await.remove(&id);
                return Err(PluginClientError::Timeout {
                    plugin: self.plugin_id.clone(),
                    method: method.to_owned(),
                    secs: timeout.as_secs(),
                });
            }
        };

        let val = resp.map_err(|err| PluginClientError::Rpc {
            plugin: self.plugin_id.clone(),
            method: method.to_owned(),
            code: err.code,
            message: err.message,
        })?;
        Ok(serde_json::from_value(val)?)
    }
}

/// Pool of warm plugin control processes keyed by `plugin_id`.
#[derive(Clone, Default)]
pub struct PluginClientPool {
    processes: Arc<Mutex<HashMap<String, Arc<LivePluginProcess>>>>,
}

impl PluginClientPool {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn evict(&self, plugin_id: &str) {
        self.processes.lock().await.remove(plugin_id);
    }

    /// Number of currently running warm plugin control processes.
    pub async fn warm_count(&self) -> usize {
        self.processes
            .lock()
            .await
            .values()
            .filter(|p| p.is_alive())
            .count()
    }

    /// Shut down all warm plugin control processes (used when entering Sleep mode or daemon shutdown).
    pub async fn shutdown_all(&self) -> usize {
        let mut map = self.processes.lock().await;
        let drained: Vec<(String, Arc<LivePluginProcess>)> = map.drain().collect();
        drop(map);
        let count = drained.len();
        for (_, proc) in drained {
            proc.alive.store(false, Ordering::SeqCst);
            let mut child = proc._child.lock().await;
            let _ = child.kill().await;
        }
        count
    }

    /// Shut down plugin control processes nobody has called for `idle`. The next call starts them again.
    pub async fn reap_idle(&self, idle: Duration) {
        let mut map = self.processes.lock().await;
        let mut stale = Vec::new();
        for (plugin_id, proc) in map.iter() {
            if proc.is_idle_for(idle).await {
                stale.push(plugin_id.clone());
            }
        }
        for plugin_id in stale {
            tracing::debug!(plugin = %plugin_id, "shutting down an idle plugin helper");
            map.remove(&plugin_id); // killed on drop
        }
    }

    /// Lightweight ping-pong check across currently warm plugin processes (only run while Omni is Active).
    /// Evicts any unresponsive or dead plugin process so the next RPC auto-respawns cleanly.
    pub async fn ping_warm_processes(&self) -> (usize, usize) {
        let snapshot: Vec<(String, Arc<LivePluginProcess>)> = {
            let map = self.processes.lock().await;
            map.iter().map(|(k, v)| (k.clone(), Arc::clone(v))).collect()
        };
        let mut alive_ok = 0usize;
        let mut evicted = 0usize;
        for (plugin_id, proc) in snapshot {
            if !proc.is_alive() {
                self.evict(&plugin_id).await;
                evicted += 1;
                continue;
            }
            match proc
                .call::<Value, PluginPong>(pcp_method::PING, None, Duration::from_secs(5))
                .await
            {
                Ok(pong) if pong.pong => {
                    alive_ok += 1;
                }
                Ok(_) | Err(PluginClientError::Rpc { code: -32601, .. }) => {
                    // Older third-party plugins that don't implement `plugin/ping` yet still replied on stdio.
                    alive_ok += 1;
                }
                Err(err) => {
                    tracing::warn!(
                        plugin = %plugin_id,
                        "plugin ping failed ({err}); evicting warm control process"
                    );
                    self.evict(&plugin_id).await;
                    evicted += 1;
                }
            }
        }
        (alive_ok, evicted)
    }

    pub async fn ping(&self, plugin: &LoadedPlugin) -> Result<PluginPong, PluginClientError> {
        self.call_with_retry::<Value, _>(plugin, pcp_method::PING, None, Duration::from_secs(5))
            .await
    }

    async fn get_or_spawn(
        &self,
        plugin: &LoadedPlugin,
    ) -> Result<Arc<LivePluginProcess>, PluginClientError> {
        let mut map = self.processes.lock().await;
        if let Some(existing) = map.get(&plugin.manifest.id)
            && existing.is_alive()
        {
            existing.touch();
            return Ok(Arc::clone(existing));
        }
        let proc = LivePluginProcess::spawn(plugin)?;
        map.insert(plugin.manifest.id.clone(), Arc::clone(&proc));
        Ok(proc)
    }

    async fn call_with_retry<P: Serialize, R: DeserializeOwned>(
        &self,
        plugin: &LoadedPlugin,
        method: &str,
        params: Option<&P>,
        timeout: Duration,
    ) -> Result<R, PluginClientError> {
        let proc = self.get_or_spawn(plugin).await?;
        let result = proc.call(method, params, timeout).await;
        proc.touch();
        match result {
            Ok(val) => Ok(val),
            Err(PluginClientError::Closed { .. }) => {
                self.evict(&plugin.manifest.id).await;
                let fresh = self.get_or_spawn(plugin).await?;
                fresh.call(method, params, timeout).await
            }
            Err(err @ PluginClientError::Timeout { .. }) => {
                // Evict wedged plugin processes (except interactive auth flows) so one hung RPC
                // never poisons subsequent spawn/model/limit calls.
                if !method.starts_with("auth/") {
                    tracing::warn!(plugin = %plugin.manifest.id, method, "evicting timed-out plugin process");
                    self.evict(&plugin.manifest.id).await;
                }
                Err(err)
            }
            Err(err) => Err(err),
        }
    }

    pub async fn health(&self, plugin: &LoadedPlugin) -> Result<PluginHealth, PluginClientError> {
        self.call_with_retry::<Value, _>(plugin, pcp_method::HEALTH, None, Duration::from_secs(20))
            .await
    }

    pub async fn actions(
        &self,
        plugin: &LoadedPlugin,
    ) -> Result<Vec<PluginActionDescriptor>, PluginClientError> {
        let res: PluginActionsResult = self
            .call_with_retry::<Value, _>(
                plugin,
                pcp_method::ACTIONS,
                None,
                Duration::from_secs(15),
            )
            .await?;
        Ok(res.actions)
    }

    pub async fn run_action(
        &self,
        plugin: &LoadedPlugin,
        params: &RunActionParams,
    ) -> Result<RunActionResult, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::RUN_ACTION,
            Some(params),
            Duration::from_secs(60),
        )
        .await
    }

    pub async fn auth_methods(
        &self,
        plugin: &LoadedPlugin,
    ) -> Result<Vec<AuthMethodDescriptor>, PluginClientError> {
        let res: AuthMethodsResult = self
            .call_with_retry::<Value, _>(
                plugin,
                pcp_method::AUTH_METHODS,
                None,
                Duration::from_secs(15),
            )
            .await?;
        Ok(res.methods)
    }

    pub async fn auth_status(
        &self,
        plugin: &LoadedPlugin,
        account_dir: &str,
    ) -> Result<AccountAuthReport, PluginClientError> {
        let params = AccountDirParams {
            account_dir: account_dir.to_owned(),
            force: false,
        };
        self.call_with_retry(
            plugin,
            pcp_method::AUTH_STATUS,
            Some(&params),
            Duration::from_secs(30),
        )
        .await
    }

    pub async fn auth_start(
        &self,
        plugin: &LoadedPlugin,
        params: &AuthStartParams,
    ) -> Result<AuthStep, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::AUTH_START,
            Some(params),
            Duration::from_secs(60),
        )
        .await
    }

    pub async fn auth_submit(
        &self,
        plugin: &LoadedPlugin,
        params: &AuthSubmitParams,
    ) -> Result<AuthStep, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::AUTH_SUBMIT,
            Some(params),
            Duration::from_secs(180),
        )
        .await
    }

    pub async fn auth_logout(
        &self,
        plugin: &LoadedPlugin,
        params: &AuthLogoutParams,
    ) -> Result<Value, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::AUTH_LOGOUT,
            Some(params),
            Duration::from_secs(20),
        )
        .await
    }

    pub async fn limits_get(
        &self,
        plugin: &LoadedPlugin,
        account_dir: &str,
        force: bool,
    ) -> Result<LimitsGetResult, PluginClientError> {
        let params = AccountDirParams {
            account_dir: account_dir.to_owned(),
            force,
        };
        self.call_with_retry(
            plugin,
            pcp_method::LIMITS_GET,
            Some(&params),
            Duration::from_secs(45),
        )
        .await
    }

    pub async fn models_list(
        &self,
        plugin: &LoadedPlugin,
        account_dir: &str,
        force: bool,
    ) -> Result<ModelsListResult, PluginClientError> {
        let params = AccountDirParams {
            account_dir: account_dir.to_owned(),
            force,
        };
        self.call_with_retry(
            plugin,
            pcp_method::MODELS_LIST,
            Some(&params),
            Duration::from_secs(45),
        )
        .await
    }

    pub async fn prepare_spawn(
        &self,
        plugin: &LoadedPlugin,
        params: &PrepareSpawnParams,
    ) -> Result<SpawnSpec, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::PREPARE_SPAWN,
            Some(params),
            DEFAULT_RPC_TIMEOUT,
        )
        .await
    }

    pub async fn transform_blocks(
        &self,
        plugin: &LoadedPlugin,
        params: &TransformBlocksParams,
    ) -> Result<TransformBlocksResult, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::TRANSFORM_BLOCKS,
            Some(params),
            DEFAULT_RPC_TIMEOUT,
        )
        .await
    }

    pub async fn seed_session(
        &self,
        plugin: &LoadedPlugin,
        params: &SeedSessionParams,
    ) -> Result<SeedSessionResult, PluginClientError> {
        self.call_with_retry(plugin, pcp_method::SEED, Some(params), DEFAULT_RPC_TIMEOUT)
            .await
    }

    pub async fn discard_session(
        &self,
        plugin: &LoadedPlugin,
        params: &DiscardSessionParams,
        timeout: Duration,
    ) -> Result<DiscardSessionResult, PluginClientError> {
        self.call_with_retry(plugin, pcp_method::DISCARD, Some(params), timeout).await
    }

    pub async fn steer(
        &self,
        plugin: &LoadedPlugin,
        params: &SteerParams,
    ) -> Result<Value, PluginClientError> {
        self.call_with_retry(
            plugin,
            pcp_method::STEER,
            Some(params),
            Duration::from_secs(15),
        )
        .await
    }
}
