//! Southbound ACP v1 JSON-RPC 2.0 client over stdio.
//!
//! Spawns any ACP-compliant harness directly from a plugin's [`SpawnSpec`],
//! handles bidirectional requests (including `session/request_permission`),
//! streams live `session/update` notifications, and cleans up the child cleanly on drop.

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::Duration;

use omni_protocol::{
    ACP_PROTOCOL_VERSION, AcpContentBlock, AcpSessionUpdate, AcpSystemPromptParam,
    ImplementationInfo, InitializeParams, InitializeResult, McpServerConfig, PermissionMode,
    PermissionOutcome, RequestPermissionParams, RequestPermissionResult, RpcError, RpcMessage,
    RpcNotification, RpcRequest, RpcResponse, SessionCancelParams, SessionLoadParams,
    SessionLoadResult, SessionNewParams, SessionNewResult, SessionPromptParams,
    SessionPromptResult, SessionSetConfigOptionParams, SessionSetConfigOptionResult,
    SessionUpdateParams, SpawnSpec, SystemPromptConfig, acp_method,
};
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdin, Command};
use tokio::sync::{Mutex, RwLock, mpsc, oneshot};

use crate::env;

#[derive(Debug, thiserror::Error)]
pub enum AcpClientError {
    #[error("failed to spawn ACP harness `{command}`: {source}")]
    Spawn {
        command: String,
        source: std::io::Error,
    },
    #[error("ACP harness closed connection")]
    Closed,
    #[error("ACP request `{method}` timed out")]
    Timeout { method: String },
    #[error("ACP error on `{method}` ({code}): {message}")]
    Rpc {
        method: String,
        code: i64,
        message: String,
    },
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

/// Optional callback invoked when `PermissionMode::Forward` is active.
pub type PermissionCallback = Arc<
    dyn Fn(RequestPermissionParams) -> futures::future::BoxFuture<'static, RequestPermissionResult>
        + Send
        + Sync,
>;

/// Live southbound ACP harness connection.
pub struct AcpClient {
    stdin: Arc<Mutex<ChildStdin>>,
    pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>>,
    update_sink: Arc<RwLock<Option<mpsc::UnboundedSender<SessionUpdateParams>>>>,
    permission_mode: Arc<RwLock<PermissionMode>>,
    permission_forwarder: Arc<RwLock<Option<PermissionCallback>>>,
    next_id: AtomicI64,
    alive: Arc<AtomicBool>,
    child: Mutex<Child>,
    pub initialize_result: Option<InitializeResult>,
}

impl AcpClient {
    pub async fn spawn(
        spec: &SpawnSpec,
        permission_mode: PermissionMode,
        permission_forwarder: Option<PermissionCallback>,
    ) -> Result<Self, AcpClientError> {
        let mut cmd = Command::new(&spec.command);
        cmd.args(&spec.args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);

        if let Some(cwd) = &spec.cwd {
            cmd.current_dir(cwd);
        }

        cmd.env_clear();
        let mut env_vars = env::child_env();
        for (k, v) in &spec.env {
            env_vars.insert(k.clone(), v.clone());
        }
        for (k, v) in env_vars {
            cmd.env(k, v);
        }

        let mut child = cmd.spawn().map_err(|source| AcpClientError::Spawn {
            command: spec.command.clone(),
            source,
        })?;

        let stdin = Arc::new(Mutex::new(
            child.stdin.take().ok_or(AcpClientError::Closed)?,
        ));
        let stdout = child.stdout.take().ok_or(AcpClientError::Closed)?;
        let stderr = child.stderr.take();

        let pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let update_sink: Arc<RwLock<Option<mpsc::UnboundedSender<SessionUpdateParams>>>> =
            Arc::new(RwLock::new(None));
        let perm_mode = Arc::new(RwLock::new(permission_mode));
        let perm_cb = Arc::new(RwLock::new(permission_forwarder));
        let alive = Arc::new(AtomicBool::new(true));

        if let Some(stderr) = stderr {
            let cmd_name = spec.command.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    if !line.trim().is_empty() {
                        tracing::debug!(harness = %cmd_name, stderr = %line, "acp harness stderr");
                    }
                }
            });
        }

        // Bidirectional stdout reader loop.
        let r_pending = Arc::clone(&pending);
        let r_updates = Arc::clone(&update_sink);
        let r_stdin = Arc::clone(&stdin);
        let r_perm_mode = Arc::clone(&perm_mode);
        let r_perm_cb = Arc::clone(&perm_cb);
        let r_alive = Arc::clone(&alive);

        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                match RpcMessage::parse_line(trimmed) {
                    Ok(RpcMessage::Response(resp)) => {
                        if let omni_protocol::RpcId::Number(id) = resp.id
                            && let Some(tx) = r_pending.lock().await.remove(&id)
                        {
                            let res = match resp.error {
                                Some(err) => Err(err),
                                None => Ok(resp.result.unwrap_or(Value::Null)),
                            };
                            let _ = tx.send(res);
                        }
                    }
                    Ok(RpcMessage::Notification(notif)) => {
                        if notif.method == acp_method::SESSION_UPDATE
                            && let Some(params) = notif.params
                        {
                            match serde_json::from_value::<SessionUpdateParams>(params) {
                                Ok(parsed) => {
                                    if let Some(tx) = r_updates.read().await.as_ref() {
                                        let _ = tx.send(parsed);
                                    }
                                }
                                Err(err) => {
                                    tracing::debug!(
                                        "ignoring unrecognized session/update payload: {err} ({trimmed})"
                                    );
                                }
                            }
                        }
                    }
                    Ok(RpcMessage::Request(req)) => {
                        let stdin_reply = Arc::clone(&r_stdin);
                        let pm = r_perm_mode.read().await.clone();
                        let cb = r_perm_cb.read().await.clone();
                        tokio::spawn(async move {
                            let response = handle_agent_request(req, pm, cb).await;
                            if let Ok(mut encoded) = serde_json::to_string(&response) {
                                encoded.push('\n');
                                let mut w = stdin_reply.lock().await;
                                let _ = w.write_all(encoded.as_bytes()).await;
                                let _ = w.flush().await;
                            }
                        });
                    }
                    Err(err) => {
                        tracing::debug!("non-JSON-RPC harness stdout line: {err}");
                    }
                }
            }

            r_alive.store(false, Ordering::SeqCst);
            let mut map = r_pending.lock().await;
            for (_, tx) in map.drain() {
                let _ = tx.send(Err(RpcError::internal("ACP harness exited unexpectedly")));
            }
        });

        let mut client = Self {
            stdin,
            pending,
            update_sink,
            permission_mode: perm_mode,
            permission_forwarder: perm_cb,
            next_id: AtomicI64::new(1),
            alive,
            child: Mutex::new(child),
            initialize_result: None,
        };

        let init = client.initialize().await?;
        client.initialize_result = Some(init);
        Ok(client)
    }

    pub fn is_alive(&self) -> bool {
        self.alive.load(Ordering::SeqCst)
    }

    pub fn supports_load_session(&self) -> bool {
        let Some(init) = &self.initialize_result else {
            return false;
        };
        init.agent_capabilities
            .get("loadSession")
            .and_then(Value::as_bool)
            .or_else(|| {
                init.agent_capabilities
                    .get("load_session")
                    .and_then(Value::as_bool)
            })
            .unwrap_or(false)
    }

    /// Whether the agent takes pictures in a prompt. In ACP, one that does not say so does not.
    pub fn supports_pictures(&self) -> bool {
        self.initialize_result.as_ref().is_some_and(|init| {
            init.agent_capabilities.pointer("/promptCapabilities/image") == Some(&Value::Bool(true))
        })
    }

    pub async fn set_permission_mode(&self, mode: PermissionMode) {
        *self.permission_mode.write().await = mode;
    }

    pub async fn set_permission_forwarder(&self, forwarder: Option<PermissionCallback>) {
        *self.permission_forwarder.write().await = forwarder;
    }

    pub async fn set_update_sink(&self, sink: Option<mpsc::UnboundedSender<SessionUpdateParams>>) {
        *self.update_sink.write().await = sink;
    }

    async fn send_request<P: Serialize, R: DeserializeOwned>(
        &self,
        method: &str,
        params: &P,
        timeout: Option<Duration>,
    ) -> Result<R, AcpClientError> {
        if !self.is_alive() {
            return Err(AcpClientError::Closed);
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let req = RpcRequest::new(id, method, Some(serde_json::to_value(params)?));
        let mut line = serde_json::to_string(&req)?;
        line.push('\n');

        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);

        {
            let mut stdin = self.stdin.lock().await;
            if stdin.write_all(line.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
                self.pending.lock().await.remove(&id);
                self.alive.store(false, Ordering::SeqCst);
                return Err(AcpClientError::Closed);
            }
        }

        let result = match timeout {
            Some(dur) => match tokio::time::timeout(dur, rx).await {
                Ok(Ok(r)) => r,
                Ok(Err(_)) => return Err(AcpClientError::Closed),
                Err(_) => {
                    self.pending.lock().await.remove(&id);
                    return Err(AcpClientError::Timeout {
                        method: method.to_owned(),
                    });
                }
            },
            None => rx.await.map_err(|_| AcpClientError::Closed)?,
        };

        let val = result.map_err(|err| AcpClientError::Rpc {
            method: method.to_owned(),
            code: err.code,
            message: err.message,
        })?;
        Ok(serde_json::from_value(val)?)
    }

    async fn send_notification<P: Serialize>(
        &self,
        method: &str,
        params: &P,
    ) -> Result<(), AcpClientError> {
        let notif = RpcNotification::new(method, Some(serde_json::to_value(params)?));
        let mut line = serde_json::to_string(&notif)?;
        line.push('\n');
        let mut stdin = self.stdin.lock().await;
        stdin
            .write_all(line.as_bytes())
            .await
            .map_err(|_| AcpClientError::Closed)?;
        stdin.flush().await.map_err(|_| AcpClientError::Closed)?;
        Ok(())
    }

    pub async fn initialize(&self) -> Result<InitializeResult, AcpClientError> {
        let params = InitializeParams {
            protocol_version: ACP_PROTOCOL_VERSION,
            client_capabilities: json!({
                "fs": { "readTextFile": false, "writeTextFile": false },
                "terminal": false
            }),
            client_info: Some(ImplementationInfo {
                name: "omni".into(),
                version: env!("CARGO_PKG_VERSION").into(),
                title: Some("Omni Orchestrator".into()),
            }),
            meta: None,
        };
        self.send_request(acp_method::INITIALIZE, &params, Some(Duration::from_secs(60)))
            .await
    }

    pub async fn session_new(
        &self,
        cwd: String,
        mcp_servers: Vec<McpServerConfig>,
        system_prompt: Option<SystemPromptConfig>,
    ) -> Result<SessionNewResult, AcpClientError> {
        let params = SessionNewParams {
            cwd,
            mcp_servers,
            system_prompt: system_prompt.map(AcpSystemPromptParam::Config),
            meta: None,
        };
        self.send_request(
            acp_method::SESSION_NEW,
            &params,
            Some(Duration::from_secs(60)),
        )
        .await
    }

    pub async fn session_load(
        &self,
        session_id: String,
        cwd: String,
        mcp_servers: Vec<McpServerConfig>,
    ) -> Result<SessionLoadResult, AcpClientError> {
        let params = SessionLoadParams {
            session_id,
            cwd,
            mcp_servers,
            meta: None,
        };
        self.send_request(
            acp_method::SESSION_LOAD,
            &params,
            Some(Duration::from_secs(60)),
        )
        .await
    }

    pub async fn set_config_option(
        &self,
        session_id: String,
        config_id: String,
        value: String,
    ) -> Result<SessionSetConfigOptionResult, AcpClientError> {
        let params = SessionSetConfigOptionParams {
            session_id,
            config_id,
            value,
        };
        self.send_request(
            acp_method::SESSION_SET_CONFIG_OPTION,
            &params,
            Some(Duration::from_secs(20)),
        )
        .await
    }

    /// Run a prompt turn (no fixed timeout; turns may run arbitrarily long until completion or cancel).
    pub async fn prompt(
        &self,
        session_id: String,
        prompt: Vec<AcpContentBlock>,
    ) -> Result<SessionPromptResult, AcpClientError> {
        let params = SessionPromptParams {
            session_id,
            prompt,
            meta: None,
        };
        let result: SessionPromptResult = self
            .send_request(acp_method::SESSION_PROMPT, &params, None)
            .await?;
        // Some adapters signal a failed turn in the result instead of a JSON-RPC error.
        // Only inspect explicit failure signals, never the assistant's text.
        match result.stop_reason.as_str() {
            "error" | "failed" | "rate_limit" | "rate_limited" | "quota_exceeded"
            | "usage_limit_reached" | "usage_limit_exceeded" | "limit_reached"
            | "auth_required" | "unauthenticated" | "unauthorized"
            | "provider_unavailable" | "unavailable" | "overloaded" => {
                let detail = result.meta.as_ref().and_then(|meta| {
                    meta.pointer("/error/message").or_else(|| meta.get("error"))?.as_str()
                });
                Err(AcpClientError::Rpc {
                    method: acp_method::SESSION_PROMPT.into(),
                    code: RpcError::INTERNAL_ERROR,
                    message: match detail {
                        Some(detail) => format!("{}: {detail}", result.stop_reason),
                        None => result.stop_reason,
                    },
                })
            }
            _ => Ok(result),
        }
    }

    /// Cancel an active prompt turn on the harness.
    pub async fn cancel(&self, session_id: &str) -> Result<(), AcpClientError> {
        self.send_notification(
            acp_method::SESSION_CANCEL,
            &SessionCancelParams {
                session_id: session_id.to_owned(),
            },
        )
        .await
    }

    /// True if the harness runs anything besides itself: background commands, but also MCP servers
    /// and helpers, which look the same from here. A bridge and its agent count as the harness.
    pub async fn has_background_work(&self) -> bool {
        let Some(pid) = self.child.lock().await.id() else {
            return false;
        };
        // Without an answer, assume there is something to lose.
        descendants(pid).await.is_none_or(|count| count > 1)
    }

    /// Terminate the underlying harness process cleanly.
    pub async fn shutdown(&self) {
        self.alive.store(false, Ordering::SeqCst);
        let mut child = self.child.lock().await;
        let _ = child.start_kill();
        let _ = tokio::time::timeout(Duration::from_secs(3), child.wait()).await;
    }
}

/// How many processes run below `pid`, or `None` if `ps` cannot tell.
async fn descendants(pid: u32) -> Option<usize> {
    let out = Command::new("ps").args(["-A", "-o", "pid=,ppid="]).output().await.ok()?;
    let table: Vec<(u32, u32)> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|row| {
            let mut cols = row.split_whitespace().map(|c| c.parse().ok());
            Some((cols.next()??, cols.next()??))
        })
        .collect();
    if !out.status.success() || table.is_empty() {
        return None;
    }
    let mut family = vec![pid];
    let mut at = 0;
    while let Some(parent) = family.get(at).copied() {
        family.extend(table.iter().filter(|(_, ppid)| *ppid == parent).map(|(pid, _)| pid));
        at += 1;
    }
    Some(family.len() - 1)
}

async fn handle_agent_request(
    req: RpcRequest,
    permission_mode: PermissionMode,
    forwarder: Option<PermissionCallback>,
) -> RpcResponse {
    if req.method == acp_method::SESSION_REQUEST_PERMISSION {
        let parsed = req
            .params
            .and_then(|v| serde_json::from_value::<RequestPermissionParams>(v).ok());
        let Some(params) = parsed else {
            return RpcResponse::err(req.id, RpcError::invalid_params("invalid permission params"));
        };
        let result = match permission_mode {
            PermissionMode::AllowAll => {
                let chosen = params
                    .options
                    .iter()
                    .find(|o| o.kind == "allow_always")
                    .or_else(|| params.options.iter().find(|o| o.kind == "allow_once"))
                    .or_else(|| params.options.first());
                match chosen {
                    Some(opt) => RequestPermissionResult {
                        outcome: PermissionOutcome::Selected {
                            option_id: opt.option_id.clone(),
                        },
                    },
                    None => RequestPermissionResult {
                        outcome: PermissionOutcome::Cancelled,
                    },
                }
            }
            PermissionMode::DenyAll => {
                let chosen = params
                    .options
                    .iter()
                    .find(|o| o.kind == "reject_once" || o.kind == "reject_always");
                match chosen {
                    Some(opt) => RequestPermissionResult {
                        outcome: PermissionOutcome::Selected {
                            option_id: opt.option_id.clone(),
                        },
                    },
                    None => RequestPermissionResult {
                        outcome: PermissionOutcome::Cancelled,
                    },
                }
            }
            PermissionMode::Forward => match forwarder {
                Some(cb) => cb(params).await,
                None => RequestPermissionResult {
                    outcome: PermissionOutcome::Cancelled,
                },
            },
        };
        return match serde_json::to_value(result) {
            Ok(v) => RpcResponse::ok(req.id, v),
            Err(e) => RpcResponse::err(req.id, RpcError::internal(e.to_string())),
        };
    }

    // Unsupported client callbacks (e.g., fs/terminal when clientCapabilities disabled them).
    RpcResponse::err(req.id, RpcError::method_not_found(&req.method))
}

/// Helper for checking if an update is purely streaming text that should be buffered
/// into a committed canonical `EventPayload::Text` block.
pub fn is_text_chunk(update: &AcpSessionUpdate) -> Option<&str> {
    match update {
        AcpSessionUpdate::AgentMessageChunk {
            content: AcpContentBlock::Text { text },
        } => Some(text.as_str()),
        _ => None,
    }
}
