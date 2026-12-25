//! Out-of-process OpenAI Codex plugin for Omni.
//!
//! - Multi-account isolated via `CODEX_HOME=<account_dir>` (supports N Codex accounts simultaneously).
//! - Bare-bones by default: disables apps, plugins, skill search/MCP auto-install,
//!   memories, multi-agent subagents, browser_use, and `AGENTS.md` (`project_doc_max_bytes=0`),
//!   writes a clean minimal `config.toml` containing ONLY consumer-supplied MCP servers, and
//!   disables shared host skills via `skills/list` + `skills/config/write` on connect.
//! - System prompts are always written to a private `0600` file (never CLI argv text) and
//!   delivered over JSON-RPC (`baseInstructions` in `thread/start`), avoiding `ARG_MAX`.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::{TimeZone, Utc};
use omni_plugin_sdk::{
    PluginHandler,
    oauth::{
        CliAuthSession, extract_redirect_uri, extract_submitted_callback, replay_local_redirect,
        resolve_local_redirect_url,
    },
    serve_stdio,
};
use omni_protocol::{
    ACP_PROTOCOL_VERSION, AccountAuthReport, AccountDirParams, AcpContentBlock, AcpSessionUpdate,
    ActionScope, AuthLogoutParams, AuthMethodDescriptor, AuthMethodKind, AuthSlotStatus,
    AuthStartParams, AuthStatus, AuthStep, AuthSubmitParams, BillingModel, FormField,
    FormFieldKind, ImplementationInfo, InitializeResult, LimitsGetResult, McpServerConfig,
    MeterState, ModelDescriptor, ModelsListResult, OAuthCallback, PermissionMode, PlanInfo,
    PluginActionDescriptor, PluginHealth, PrepareSpawnParams, QuotaKind, QuotaMeter, QuotaScope,
    PermissionOption, PermissionOutcome, RequestPermissionParams, RequestPermissionResult,
    RpcError, RpcId, RpcMessage, RpcNotification, RpcRequest, RpcResponse, RunActionParams,
    RunActionResult, SessionLoadParams, SessionLoadResult, SessionNewParams, SessionNewResult,
    SessionPromptParams, SessionPromptResult, SessionSetConfigOptionParams,
    SessionSetConfigOptionResult, SessionUpdateParams, SpawnSpec, ToolKind, ToolStatus, TurnUsage,
    acp_method, omni_method,
};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};
use tokio::sync::{Mutex, mpsc, oneshot};

const BARE_CODEX_FLAGS: &[&str] = &[
    "app-server",
    "--stdio",
    "--disable",
    "apps",
    "--disable",
    "plugins",
    "--disable",
    "skill_search",
    "--disable",
    "skill_mcp_dependency_install",
    "--disable",
    "memories",
    "--disable",
    "multi_agent",
    "--disable",
    "browser_use",
    "-c",
    "agents.enabled=false",
    "-c",
    "project_doc_max_bytes=0",
];

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--acp-bridge") {
        run_acp_bridge(&args).await
    } else {
        serve_stdio(CodexPlugin::new()).await
    }
}

fn find_bin(name: &str) -> Option<PathBuf> {
    if let Ok(path) = std::env::var("PATH") {
        for dir in path.split(':').filter(|s| !s.is_empty()) {
            let cand = Path::new(dir).join(name);
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

fn api_key_file(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("openai_api_key")
}

fn read_api_key(account_dir: &str) -> Option<String> {
    fs::read_to_string(api_key_file(account_dir))
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn write_private_file(path: &Path, bytes: &[u8]) -> Result<(), RpcError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| RpcError::internal(e.to_string()))?;
    }
    fs::write(path, bytes).map_err(|e| RpcError::internal(e.to_string()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn sanitize_filename(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect();
    if cleaned.is_empty() {
        "session".into()
    } else {
        cleaned
    }
}

fn write_prompt_file(account_dir: &str, session_id: &str, text: &str) -> Result<PathBuf, RpcError> {
    let safe = sanitize_filename(session_id);
    let path = Path::new(account_dir)
        .join("prompts")
        .join(format!("{safe}.txt"));
    write_private_file(&path, text.as_bytes())?;
    Ok(path)
}

/// Write a clean, minimal `CODEX_HOME/config.toml` with zero ambient MCP/hooks/AGENTS.md,
/// declaring ONLY the MCP servers explicitly passed by the consumer app.
fn write_bare_config_toml(account_dir: &str, mcp_servers: &[McpServerConfig]) -> Result<(), RpcError> {
    let mut toml = String::from(
        "# written by omni — bare-bones isolated codex home\n\
         project_doc_max_bytes = 0\n\n\
         [agents]\n\
         enabled = false\n",
    );
    for s in mcp_servers {
        let key = sanitize_filename(&s.name);
        toml.push_str(&format!("\n[mcp_servers.{key}]\n"));
        if let Some(url) = &s.url {
            toml.push_str(&format!("url = {:?}\n", url));
        } else if let Some(cmd) = &s.command {
            toml.push_str(&format!("command = {:?}\n", cmd));
            let args_list: Vec<String> = s.args.iter().map(|a| format!("{a:?}")).collect();
            toml.push_str(&format!("args = [{}]\n", args_list.join(", ")));
            if !s.env.is_empty() {
                toml.push_str(&format!("[mcp_servers.{key}.env]\n"));
                for e in &s.env {
                    toml.push_str(&format!("{} = {:?}\n", e.name, e.value));
                }
            }
        }
    }
    write_private_file(&Path::new(account_dir).join("config.toml"), toml.as_bytes())
}

fn codex_env(account_dir: &str) -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    env.insert("CODEX_HOME".into(), account_dir.to_owned());
    if let Some(key) = read_api_key(account_dir) {
        env.insert("OPENAI_API_KEY".into(), key);
    }
    env
}

enum CodexAuthSession {
    AppServer {
        step: AuthStep,
        completed: Arc<Mutex<Option<Result<(), String>>>>,
        cancel_tx: Mutex<Option<oneshot::Sender<()>>>,
    },
    DeviceCode {
        cli: Arc<CliAuthSession>,
    },
}

impl CodexAuthSession {
    async fn cancel(&self) {
        match self {
            Self::AppServer { cancel_tx, .. } => {
                if let Some(tx) = cancel_tx.lock().await.take() {
                    let _ = tx.send(());
                }
            }
            Self::DeviceCode { cli } => cli.cancel().await,
        }
    }
}

struct CodexPlugin {
    auth_sessions: Mutex<HashMap<String, Arc<CodexAuthSession>>>,
    health_cache: Mutex<Option<(Instant, PluginHealth)>>,
}

impl CodexPlugin {
    fn new() -> Self {
        Self {
            auth_sessions: Mutex::new(HashMap::new()),
            health_cache: Mutex::new(None),
        }
    }

    async fn cancel_all_app_server_logins(&self) {
        let existing: Vec<Arc<CodexAuthSession>> = {
            let mut map = self.auth_sessions.lock().await;
            let keys: Vec<String> = map
                .iter()
                .filter(|(_, s)| matches!(s.as_ref(), CodexAuthSession::AppServer { .. }))
                .map(|(k, _)| k.clone())
                .collect();
            keys.into_iter().filter_map(|k| map.remove(&k)).collect()
        };
        for s in existing {
            s.cancel().await;
        }
    }
}

#[async_trait]
impl PluginHandler for CodexPlugin {
    async fn health(&self) -> Result<PluginHealth, RpcError> {
        const HEALTH_TTL: Duration = Duration::from_secs(30);
        {
            let guard = self.health_cache.lock().await;
            if let Some((at, cached)) = guard.as_ref()
                && at.elapsed() < HEALTH_TTL
            {
                return Ok(cached.clone());
            }
        }
        let Some(bin) = find_bin("codex") else {
            return Ok(PluginHealth {
                ready: false,
                harness_installed: false,
                harness_version: None,
                harness_path: None,
                message: Some("`codex` CLI not found on PATH".into()),
                cache_ttl_secs: Some(30),
            });
        };
        let out = tokio::time::timeout(
            Duration::from_secs(5),
            Command::new(&bin).arg("--version").output(),
        )
        .await
        .ok()
        .and_then(Result::ok);
        let version = out
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
            .filter(|s| !s.is_empty());
        let h = PluginHealth {
            ready: true,
            harness_installed: true,
            harness_version: version,
            harness_path: Some(bin.display().to_string()),
            message: Some("Bare-bones Codex app-server ACP bridge ready".into()),
            cache_ttl_secs: Some(60),
        };
        *self.health_cache.lock().await = Some((Instant::now(), h.clone()));
        Ok(h)
    }

    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![
            PluginActionDescriptor {
                id: "import_local_auth".into(),
                label: "Import ~/.codex/auth.json".into(),
                description: Some("Copy your existing ~/.codex/auth.json into this isolated CODEX_HOME".into()),
                scope: ActionScope::Account,
                dangerous: false,
                fields: vec![],
            },
            PluginActionDescriptor {
                id: "probe_limits".into(),
                label: "Probe Raw Rate Limits".into(),
                description: Some("Query codex app-server account/rateLimits/read directly".into()),
                scope: ActionScope::Account,
                dangerous: false,
                fields: vec![],
            },
        ])
    }

    async fn run_action(&self, params: RunActionParams) -> Result<RunActionResult, RpcError> {
        let dir = params
            .account_dir
            .ok_or_else(|| RpcError::invalid_params("account_dir is required"))?;
        match params.action_id.as_str() {
            "import_local_auth" => {
                let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
                let src = Path::new(&home).join(".codex").join("auth.json");
                if !src.is_file() {
                    return Ok(RunActionResult {
                        ok: false,
                        message: format!("No file found at {}", src.display()),
                        data: Value::Null,
                    });
                }
                let bytes = fs::read(&src).map_err(|e| RpcError::internal(e.to_string()))?;
                let dest = Path::new(&dir).join("auth.json");
                write_private_file(&dest, &bytes)?;
                let status = self
                    .auth_status(AccountDirParams { account_dir: dir, force: false })
                    .await?;
                Ok(RunActionResult {
                    ok: true,
                    message: format!("Imported ~/.codex/auth.json ({:?})", status.status),
                    data: json!({ "auth": status }),
                })
            }
            "probe_limits" => {
                let raw = query_codex_rate_limits(&dir).await;
                Ok(RunActionResult {
                    ok: raw.is_some(),
                    message: if raw.is_some() {
                        "Fetched raw Codex rate limits".into()
                    } else {
                        "Codex rate limits probe returned empty".into()
                    },
                    data: raw.unwrap_or(Value::Null),
                })
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown codex action `{other}`"
            ))),
        }
    }

    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError> {
        Ok(vec![
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "oauth".into(),
                label: "ChatGPT / Codex Subscription (OAuth)".into(),
                description: Some("Sign in with ChatGPT/Codex via browser OAuth (auto-detects local redirect)".into()),
                kind: AuthMethodKind::OAuth,
            },
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "device_code".into(),
                label: "ChatGPT / Codex Device Code".into(),
                description: Some("Sign in with a one-time device code (ideal for remote or headless setups)".into()),
                kind: AuthMethodKind::DeviceCode,
            },
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "api_key".into(),
                label: "OpenAI API Key".into(),
                description: Some("Use Codex with an OpenAI API key".into()),
                kind: AuthMethodKind::ApiKey,
            },
        ])
    }

    async fn auth_status(&self, params: AccountDirParams) -> Result<AccountAuthReport, RpcError> {
        if let Some(key) = read_api_key(&params.account_dir) {
            let masked = format!(
                "{}...{}",
                &key[..key.len().min(7)],
                &key[key.len().saturating_sub(4)..]
            );
            return Ok(AccountAuthReport {
                status: AuthStatus::Authenticated,
                slots: vec![AuthSlotStatus {
                    slot: "openai".into(),
                    status: AuthStatus::Authenticated,
                    method_id: Some("api_key".into()),
                    identity: Some(masked),
                    expires_at: None,
                    detail: None,
                }],
            });
        }
        let auth_json = Path::new(&params.account_dir).join("auth.json");
        if auth_json.is_file() {
            let identity = fs::read_to_string(&auth_json)
                .ok()
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .and_then(|v| {
                    v.get("email")
                        .and_then(Value::as_str)
                        .or_else(|| v.pointer("/tokens/account_id").and_then(Value::as_str))
                        .map(ToOwned::to_owned)
                })
                .or_else(|| Some("codex-oauth".into()));
            return Ok(AccountAuthReport {
                status: AuthStatus::Authenticated,
                slots: vec![AuthSlotStatus {
                    slot: "openai".into(),
                    status: AuthStatus::Authenticated,
                    method_id: Some("oauth".into()),
                    identity,
                    expires_at: None,
                    detail: None,
                }],
            });
        }

        Ok(AccountAuthReport {
            status: AuthStatus::Unauthenticated,
            slots: vec![AuthSlotStatus {
                slot: "openai".into(),
                status: AuthStatus::Unauthenticated,
                method_id: None,
                identity: None,
                expires_at: None,
                detail: None,
            }],
        })
    }

    async fn auth_start(&self, params: AuthStartParams) -> Result<AuthStep, RpcError> {
        match params.method_id.as_str() {
            "api_key" => Ok(AuthStep::Form {
                step_id: "codex:api_key".into(),
                title: "OpenAI API Key".into(),
                description: Some("Stored privately inside this isolated Codex account.".into()),
                fields: vec![FormField {
                    name: "api_key".into(),
                    label: "OPENAI_API_KEY".into(),
                    kind: FormFieldKind::Secret,
                    required: true,
                    placeholder: Some("sk-...".into()),
                    default_value: None,
                    options: vec![],
                }],
            }),
            "oauth" => {
                let bin = find_bin("codex")
                    .ok_or_else(|| RpcError::internal("`codex` CLI not found on PATH"))?;
                fs::create_dir_all(&params.account_dir)
                    .map_err(|e| RpcError::internal(e.to_string()))?;

                // Codex OAuth binds local port 1455, so cancel any abandoned OAuth listener first.
                self.cancel_all_app_server_logins().await;

                let mut env = codex_env(&params.account_dir);
                env.remove("OPENAI_API_KEY");
                env.insert("BROWSER".into(), "/usr/bin/true".into());

                let mut child = Command::new(&bin)
                    .args(["app-server", "--stdio"])
                    .envs(&env)
                    .stdin(std::process::Stdio::piped())
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::null())
                    .kill_on_drop(true)
                    .spawn()
                    .map_err(|e| RpcError::internal(format!("failed to start codex login: {e}")))?;

                let mut stdin = child
                    .stdin
                    .take()
                    .ok_or_else(|| RpcError::internal("missing codex stdin"))?;
                let stdout = child
                    .stdout
                    .take()
                    .ok_or_else(|| RpcError::internal("missing codex stdout"))?;

                let init = json!({
                    "jsonrpc": "2.0",
                    "id": 1,
                    "method": "initialize",
                    "params": { "clientInfo": { "name": "omni", "version": env!("CARGO_PKG_VERSION") } }
                });
                let start_req = json!({
                    "jsonrpc": "2.0",
                    "id": 2,
                    "method": "account/login/start",
                    "params": { "type": "chatgpt" }
                });
                let batch = format!("{init}\n{start_req}\n");
                stdin
                    .write_all(batch.as_bytes())
                    .await
                    .map_err(|e| RpcError::internal(e.to_string()))?;
                stdin
                    .flush()
                    .await
                    .map_err(|e| RpcError::internal(e.to_string()))?;

                let mut lines = BufReader::new(stdout).lines();
                let auth_url_res = tokio::time::timeout(Duration::from_secs(15), async {
                    while let Ok(Some(line)) = lines.next_line().await {
                        let Ok(val) = serde_json::from_str::<Value>(&line) else {
                            continue;
                        };
                        if val.get("id").and_then(Value::as_i64) == Some(2) {
                            if let Some(err) = val.get("error") {
                                let msg = err
                                    .get("message")
                                    .and_then(Value::as_str)
                                    .unwrap_or("codex account/login/start failed");
                                return Err(RpcError::internal(msg));
                            }
                            if let Some(url) = val.pointer("/result/authUrl").and_then(Value::as_str)
                            {
                                return Ok(url.to_owned());
                            }
                            return Err(RpcError::internal("codex did not return an authUrl"));
                        }
                    }
                    Err(RpcError::internal("codex login server exited unexpectedly"))
                })
                .await;

                let auth_url = match auth_url_res {
                    Ok(Ok(u)) => u,
                    Ok(Err(e)) => {
                        let _ = child.start_kill();
                        return Err(e);
                    }
                    Err(_) => {
                        let _ = child.start_kill();
                        return Err(RpcError::internal("timed out waiting for Codex OAuth URL"));
                    }
                };

                let completed: Arc<Mutex<Option<Result<(), String>>>> = Arc::new(Mutex::new(None));
                let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
                let comp_clone = Arc::clone(&completed);

                tokio::spawn(async move {
                    let _stdin = stdin;
                    loop {
                        tokio::select! {
                            _ = &mut cancel_rx => {
                                let _ = child.start_kill();
                                let _ = child.wait().await;
                                break;
                            }
                            line = lines.next_line() => {
                                match line {
                                    Ok(Some(l)) => {
                                        let Ok(val) = serde_json::from_str::<Value>(&l) else {
                                            continue;
                                        };
                                        let method = val.get("method").and_then(Value::as_str).unwrap_or("");
                                        if method == "account/login/completed" {
                                            let ok = val.pointer("/params/success").and_then(Value::as_bool).unwrap_or(true);
                                            let res = if ok {
                                                Ok(())
                                            } else {
                                                let err = val
                                                    .pointer("/params/error")
                                                    .and_then(Value::as_str)
                                                    .unwrap_or("Codex OAuth login failed");
                                                Err(err.to_owned())
                                            };
                                            *comp_clone.lock().await = Some(res);
                                            let _ = child.start_kill();
                                            let _ = child.wait().await;
                                            break;
                                        }
                                        if method == "account/updated"
                                            && val.pointer("/params/authMode").is_some_and(|v| !v.is_null())
                                        {
                                            *comp_clone.lock().await = Some(Ok(()));
                                            let _ = child.start_kill();
                                            let _ = child.wait().await;
                                            break;
                                        }
                                    }
                                    _ => {
                                        if comp_clone.lock().await.is_none() {
                                            *comp_clone.lock().await = Some(Err(
                                                "Codex OAuth listener closed before completion".into(),
                                            ));
                                        }
                                        break;
                                    }
                                }
                            }
                        }
                    }
                });

                let step_id = format!("codex:oauth:{}", uuid::Uuid::new_v4());
                let redirect_uri = extract_redirect_uri(&auth_url);
                let step = AuthStep::OAuth {
                    step_id: step_id.clone(),
                    title: "Sign in with ChatGPT / Codex".into(),
                    description: Some(
                        "Open the link below to sign in. Omni detects completion automatically once your browser redirects."
                            .into(),
                    ),
                    authorize_url: auth_url,
                    callback: OAuthCallback::LocalRedirect {
                        redirect_uri,
                        poll_interval_ms: 1500,
                        paste_prompt: Some(
                            "Paste the http://127.0.0.1:1455/auth/callback?... redirect URL or code (only needed if signing in from another device or remote server)"
                                .into(),
                        ),
                    },
                };

                self.auth_sessions.lock().await.insert(
                    step_id,
                    Arc::new(CodexAuthSession::AppServer {
                        step: step.clone(),
                        completed,
                        cancel_tx: Mutex::new(Some(cancel_tx)),
                    }),
                );

                Ok(step)
            }
            "device_code" => {
                let bin = find_bin("codex")
                    .ok_or_else(|| RpcError::internal("`codex` CLI not found on PATH"))?;
                fs::create_dir_all(&params.account_dir)
                    .map_err(|e| RpcError::internal(e.to_string()))?;

                let mut env = codex_env(&params.account_dir);
                env.remove("OPENAI_API_KEY");

                let cli = CliAuthSession::spawn(
                    &bin.display().to_string(),
                    &["login", "--device-auth"],
                    &env,
                    &params.account_dir,
                )?;

                let captured = match cli.wait_for_device_code(Duration::from_secs(15)).await {
                    Ok(c) => c,
                    Err(err) => {
                        cli.cancel().await;
                        return Err(err);
                    }
                };

                let step_id = format!("codex:device:{}", uuid::Uuid::new_v4());
                let step = AuthStep::DeviceCode {
                    step_id: step_id.clone(),
                    title: "Codex Device Code Login".into(),
                    description: Some(
                        "Open the link below and enter this one-time code. Omni will detect completion automatically."
                            .into(),
                    ),
                    verification_uri: captured.verification_uri,
                    user_code: captured.user_code,
                    poll_interval_ms: 2000,
                };
                cli.set_step(step.clone()).await;

                self.auth_sessions
                    .lock()
                    .await
                    .insert(step_id, Arc::new(CodexAuthSession::DeviceCode { cli }));
                Ok(step)
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown codex auth method `{other}`"
            ))),
        }
    }

    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError> {
        if params.step_id == "codex:api_key" {
            let key = params
                .payload
                .get("api_key")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if key.is_empty() {
                return Err(RpcError::invalid_params("api_key is required"));
            }
            write_private_file(&api_key_file(&params.account_dir), key.as_bytes())?;
            return Ok(AuthStep::Done {
                status: AuthStatus::Authenticated,
                identity: Some("openai-api-key".into()),
                message: Some("Saved OpenAI API key".into()),
            });
        }

        if params.step_id.starts_with("codex:oauth:")
            || params.step_id.starts_with("codex:device:")
        {
            let is_cancel = params
                .payload
                .get("cancel")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if is_cancel {
                if let Some(session) = self.auth_sessions.lock().await.remove(&params.step_id) {
                    session.cancel().await;
                }
                return Ok(AuthStep::Done {
                    status: AuthStatus::Unauthenticated,
                    identity: None,
                    message: Some("Cancelled Codex sign-in".into()),
                });
            }

            let session = self.auth_sessions.lock().await.get(&params.step_id).cloned();
            let Some(session) = session else {
                let report = self
                    .auth_status(AccountDirParams {
                        account_dir: params.account_dir,
                        force: false,
                    })
                    .await?;
                if report.status == AuthStatus::Authenticated {
                    return Ok(AuthStep::Done {
                        status: AuthStatus::Authenticated,
                        identity: report.slots.first().and_then(|s| s.identity.clone()),
                        message: Some("Signed in to Codex".into()),
                    });
                }
                return Err(RpcError::invalid_params(
                    "Codex login session expired — please start sign-in again",
                ));
            };

            match session.as_ref() {
                CodexAuthSession::AppServer {
                    step, completed, ..
                } => {
                    if let Some(raw) = extract_submitted_callback(&params.payload) {
                        let auth_url = match step {
                            AuthStep::OAuth { authorize_url, .. } => Some(authorize_url.as_str()),
                            _ => None,
                        };
                        let replay_url =
                            resolve_local_redirect_url(&raw, auth_url).ok_or_else(|| {
                                RpcError::invalid_params(
                                    "Paste the full http://127.0.0.1:1455/auth/callback?... redirect URL from your browser",
                                )
                            })?;
                        replay_local_redirect(&replay_url).await?;
                        let deadline = tokio::time::Instant::now() + Duration::from_secs(15);
                        while tokio::time::Instant::now() < deadline {
                            if completed.lock().await.is_some() {
                                break;
                            }
                            tokio::time::sleep(Duration::from_millis(120)).await;
                        }
                    }

                    let done = completed.lock().await.clone();
                    match done {
                        Some(Ok(())) => {
                            self.auth_sessions.lock().await.remove(&params.step_id);
                            let _ = fs::remove_file(api_key_file(&params.account_dir));
                            let report = self
                                .auth_status(AccountDirParams {
                                    account_dir: params.account_dir,
                                    force: false,
                                })
                                .await?;
                            Ok(AuthStep::Done {
                                status: report.status,
                                identity: report.slots.first().and_then(|s| s.identity.clone()),
                                message: Some("Signed in to Codex".into()),
                            })
                        }
                        Some(Err(err)) => {
                            self.auth_sessions.lock().await.remove(&params.step_id);
                            Err(RpcError::internal(err))
                        }
                        None => Ok(step.clone()),
                    }
                }
                CodexAuthSession::DeviceCode { cli } => {
                    if let Some(ex) = cli.exit_outcome().await {
                        self.auth_sessions.lock().await.remove(&params.step_id);
                        if ex.success {
                            let _ = fs::remove_file(api_key_file(&params.account_dir));
                            let report = self
                                .auth_status(AccountDirParams {
                                    account_dir: params.account_dir,
                                    force: false,
                                })
                                .await?;
                            return Ok(AuthStep::Done {
                                status: report.status,
                                identity: report.slots.first().and_then(|s| s.identity.clone()),
                                message: Some("Signed in to Codex".into()),
                            });
                        }
                        let detail = cli.combined_output().await;
                        return Err(RpcError::internal(if detail.is_empty() {
                            format!("Codex device-code login failed (exit {:?})", ex.code)
                        } else {
                            detail
                        }));
                    }
                    cli.step()
                        .await
                        .ok_or_else(|| RpcError::internal("missing device-code step state"))
                }
            }
        } else {
            Err(RpcError::invalid_params(format!(
                "unknown step_id `{}`",
                params.step_id
            )))
        }
    }

    async fn auth_logout(&self, params: AuthLogoutParams) -> Result<Value, RpcError> {
        let _ = fs::remove_file(api_key_file(&params.account_dir));
        let _ = fs::remove_file(Path::new(&params.account_dir).join("auth.json"));
        Ok(json!({ "ok": true }))
    }

    async fn limits_get(&self, params: AccountDirParams) -> Result<LimitsGetResult, RpcError> {
        let auth = self.auth_status(params.clone()).await?;
        if auth.status != AuthStatus::Authenticated {
            return Ok(LimitsGetResult {
                authenticated: false,
                plan: None,
                meters: vec![],
                cache_ttl_secs: Some(60),
            });
        }
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        if read_api_key(&params.account_dir).is_some() {
            let mut m = QuotaMeter::new("openai_api", "OpenAI API", QuotaKind::PayAsYouGo, now);
            m.slot = Some("openai".into());
            m.unit = "usd".into();
            return Ok(LimitsGetResult {
                authenticated: true,
                plan: Some(PlanInfo {
                    tier_id: Some("api_key".into()),
                    display_name: Some("OpenAI API".into()),
                    billing_model: BillingModel::PayAsYouGo,
                    extra_usage_enabled: None,
                }),
                meters: vec![m],
                cache_ttl_secs: Some(300),
            });
        }

        let payload = query_codex_rate_limits(&params.account_dir).await;
        let (plan, meters) = parse_codex_limits(payload.as_ref(), &now);
        Ok(LimitsGetResult {
            authenticated: true,
            plan,
            meters,
            cache_ttl_secs: Some(120),
        })
    }

    async fn models_list(&self, _params: AccountDirParams) -> Result<ModelsListResult, RpcError> {
        let fast_note = Some("Priority tier · ~1.5–2.5× faster · ~2× token cost".into());
        let xhigh_set = ["low", "medium", "high", "xhigh"];
        let std_set = ["low", "medium", "high"];
        Ok(ModelsListResult {
            models: vec![
                ModelDescriptor {
                    id: "gpt-5.3-codex".into(),
                    name: "GPT-5.3 Codex".into(),
                    slot: Some("openai".into()),
                    efforts: xhigh_set.iter().map(|&s| s.into()).collect(),
                    effort_map: omni_protocol::build_effort_map(
                        &xhigh_set,
                        false,
                        None,
                        Some(("minimal", "Uses Codex minimal reasoning effort")),
                        None,
                    ),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: true,
                    fast_mode_note: fast_note.clone(),
                },
                ModelDescriptor {
                    id: "gpt-5.2-codex".into(),
                    name: "GPT-5.2 Codex".into(),
                    slot: Some("openai".into()),
                    efforts: std_set.iter().map(|&s| s.into()).collect(),
                    effort_map: omni_protocol::build_effort_map(
                        &std_set,
                        false,
                        None,
                        Some(("minimal", "Uses Codex minimal reasoning effort")),
                        None,
                    ),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: true,
                    fast_mode_note: fast_note,
                },
                ModelDescriptor {
                    id: "o4-mini".into(),
                    name: "o4-mini".into(),
                    slot: Some("openai".into()),
                    efforts: std_set.iter().map(|&s| s.into()).collect(),
                    effort_map: omni_protocol::build_effort_map(&std_set, false, None, None, None),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                },
            ],
            allows_custom_models: true,
            custom_model_hints: vec![omni_protocol::CustomModelHint {
                prefix: String::new(),
                label: "Codex / OpenAI model ID".into(),
                placeholder: "gpt-5.3-codex".into(),
                slot: Some("openai".into()),
            }],
            cache_ttl_secs: Some(600),
        })
    }

    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError> {
        let _ = find_bin("codex")
            .ok_or_else(|| RpcError::internal("`codex` CLI not found on PATH"))?;
        write_bare_config_toml(&params.account_dir, &params.mcp_servers)?;
        let env = codex_env(&params.account_dir);
        let exe = std::env::current_exe()
            .map_err(|e| RpcError::internal(e.to_string()))?
            .display()
            .to_string();

        let normalized_effort = params.effort.as_deref().map(map_codex_effort);
        let mut args = vec![
            "--acp-bridge".into(),
            "--account-dir".into(),
            params.account_dir.clone(),
            "--model".into(),
            params.model.clone(),
        ];
        if let Some(effort) = &normalized_effort {
            args.push("--effort".into());
            args.push(effort.clone());
        }
        if params.fast_mode {
            args.push("--fast-mode".into());
        }
        if params.permission_mode == PermissionMode::AllowAll {
            args.push("--allow-all".into());
        }
        // Pass system prompt via a private file (never raw argv text) to avoid ARG_MAX.
        if let Some(sp) = &params.system_prompt
            && !sp.text.is_empty()
        {
            let prompt_path = write_prompt_file(&params.account_dir, &params.session_id, &sp.text)?;
            args.push("--system-prompt-file".into());
            args.push(prompt_path.display().to_string());
        }

        Ok(SpawnSpec {
            command: exe,
            args,
            env,
            cwd: Some(params.cwd),
            system_prompt_applied: true,
            acp_model_config_id: Some("model".into()),
            acp_model_value: Some(params.model),
            acp_effort_config_id: normalized_effort.as_ref().map(|_| "effort".into()),
            acp_effort_value: normalized_effort,
            warning: None,
        })
    }
}

fn map_codex_effort(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "none" | "off" => "minimal".into(),
        "max" => "xhigh".into(),
        other => other.to_owned(),
    }
}

fn format_window_label(mins: u64) -> String {
    match mins {
        300 => "5-hour window".into(),
        1440 => "24-hour window".into(),
        10080 => "7-day window".into(),
        m if m % 1440 == 0 => format!("{}-day window", m / 1440),
        m if m % 60 == 0 => format!("{}-hour window", m / 60),
        m => format!("{m}-minute window"),
    }
}

fn parse_codex_limits(payload: Option<&Value>, now: &str) -> (Option<PlanInfo>, Vec<QuotaMeter>) {
    let mut out = Vec::new();
    let Some(p) = payload else {
        return (
            Some(PlanInfo {
                tier_id: Some("chatgpt".into()),
                display_name: Some("ChatGPT / Codex".into()),
                billing_model: BillingModel::Subscription,
                extra_usage_enabled: None,
            }),
            out,
        );
    };

    let plan_type = p
        .pointer("/rateLimits/planType")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let display_name = plan_type.as_deref().map(|t| match t {
        "plus" => "ChatGPT Plus".into(),
        "pro" => "ChatGPT Pro".into(),
        "team" | "business" => "ChatGPT Business".into(),
        "enterprise" => "ChatGPT Enterprise".into(),
        "free" => "ChatGPT Free".into(),
        other => format!("ChatGPT {other}"),
    });

    let mut groups: Vec<(Option<String>, &Value)> = Vec::new();
    if let Some(map) = p.get("rateLimitsByLimitId").and_then(Value::as_object)
        && !map.is_empty()
    {
        for (limit_id, bucket) in map {
            let group_name = if map.len() == 1 || limit_id == "codex" || limit_id == "default" {
                None
            } else {
                bucket
                    .get("limitName")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned)
                    .or_else(|| Some(limit_id.clone()))
            };
            groups.push((group_name, bucket));
        }
    } else if let Some(rl) = p.get("rateLimits") {
        groups.push((None, rl));
    }

    let mut has_credits = false;
    for (g_idx, (group_name, bucket)) in groups.into_iter().enumerate() {
        for key in ["primary", "secondary"] {
            let Some(win) = bucket.get(key).filter(|v| v.is_object()) else {
                continue;
            };
            let Some(pct) = win.get("usedPercent").and_then(Value::as_f64) else {
                continue;
            };
            let mins = win
                .get("windowDurationMins")
                .and_then(Value::as_u64)
                .unwrap_or(if key == "primary" { 300 } else { 10080 });
            let used = ((pct / 100.0).clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0;
            let reset = win
                .get("resetsAt")
                .and_then(Value::as_i64)
                .filter(|&ts| ts > 0)
                .and_then(|ts| Utc.timestamp_opt(ts, 0).single())
                .map(|dt| dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
            let win_label = format_window_label(mins);
            let label = match &group_name {
                Some(g) => format!("{g} · {win_label}"),
                None => win_label,
            };
            let id = format!(
                "{}_{key}_{mins}m",
                group_name
                    .as_deref()
                    .map(sanitize_filename)
                    .unwrap_or_else(|| format!("g{g_idx}"))
            );

            let mut m = QuotaMeter::new(id, label, QuotaKind::RollingWindow, now);
            m.slot = Some("openai".into());
            m.scope = match &group_name {
                Some(g) => QuotaScope::ModelGroup {
                    name: g.clone(),
                    models: vec![],
                },
                None => QuotaScope::Account,
            };
            m.window_secs = Some(mins * 60);
            m.used = Some(used);
            m.limit = Some(1.0);
            m.remaining = Some(((1.0 - used) * 10_000.0).round() / 10_000.0);
            m.used_ratio = Some(used);
            m.reset_at = reset;
            m.state = if used >= 0.9999 {
                MeterState::Exhausted
            } else {
                MeterState::Active
            };
            out.push(m);
        }

        // Capture Codex overage/bundled credits if present on the primary bucket.
        if !has_credits
            && let Some(cred) = bucket.get("credits").filter(|v| v.is_object())
            && cred.get("hasCredits").and_then(Value::as_bool) == Some(true)
        {
            has_credits = true;
            let unlimited = cred.get("unlimited").and_then(Value::as_bool) == Some(true);
            let balance = cred
                .get("balance")
                .and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok())));
            let mut m = QuotaMeter::new(
                "codex_credits",
                "Codex Overage Credits",
                if unlimited {
                    QuotaKind::Unlimited
                } else {
                    QuotaKind::PrepaidBalance
                },
                now,
            );
            m.slot = Some("openai".into());
            m.is_overage = true;
            m.unit = if unlimited { "credits".into() } else { "usd".into() };
            m.remaining = balance;
            out.push(m);
        }
    }

    let plan = Some(PlanInfo {
        tier_id: plan_type,
        display_name: display_name.or_else(|| Some("ChatGPT / Codex".into())),
        billing_model: if has_credits {
            BillingModel::HybridOverage
        } else {
            BillingModel::Subscription
        },
        extra_usage_enabled: has_credits.then_some(true),
    });

    (plan, out)
}

async fn query_codex_rate_limits(account_dir: &str) -> Option<Value> {
    let bin = find_bin("codex")?;
    let mut child = Command::new(bin)
        .args(BARE_CODEX_FLAGS)
        .envs(codex_env(account_dir))
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;

    let init = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": { "clientInfo": { "name": "omni", "version": env!("CARGO_PKG_VERSION") } }
    });
    let read = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "account/rateLimits/read",
        "params": {}
    });
    let batch = format!("{init}\n{read}\n");
    stdin.write_all(batch.as_bytes()).await.ok()?;
    stdin.flush().await.ok()?;

    let mut lines = BufReader::new(stdout).lines();
    let res = tokio::time::timeout(Duration::from_secs(15), async {
        while let Ok(Some(l)) = lines.next_line().await {
            if let Ok(v) = serde_json::from_str::<Value>(&l)
                && v.get("id").and_then(Value::as_i64) == Some(2)
            {
                return v.get("result").cloned();
            }
        }
        None
    })
    .await
    .ok()
    .flatten();

    let _ = child.start_kill();
    res
}

// ---- Bare-bones ACP v1 Bridge over `codex app-server --stdio` ----

struct AppServerConn {
    stdin: Arc<Mutex<ChildStdin>>,
    pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>>,
    turn_done: Arc<Mutex<Option<oneshot::Sender<Result<SessionPromptResult, RpcError>>>>>,
    active_thread: Arc<Mutex<Option<String>>>,
    next_id: AtomicI64,
}

impl AppServerConn {
    async fn start(
        account_dir: &str,
        cwd: &str,
        out_tx: mpsc::UnboundedSender<String>,
        pending_client_reqs: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>>,
        next_client_req_id: Arc<AtomicI64>,
    ) -> Result<Arc<Self>, RpcError> {
        let bin = find_bin("codex").ok_or_else(|| RpcError::internal("codex binary not found"))?;
        let mut child = Command::new(bin)
            .args(BARE_CODEX_FLAGS)
            .current_dir(cwd)
            .envs(codex_env(account_dir))
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| RpcError::internal(e.to_string()))?;

        let stdin = Arc::new(Mutex::new(
            child
                .stdin
                .take()
                .ok_or_else(|| RpcError::internal("no codex stdin"))?,
        ));
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| RpcError::internal("no codex stdout"))?;
        let stderr = child.stderr.take();

        let stderr_tail: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        if let Some(stderr) = stderr {
            let tail = Arc::clone(&stderr_tail);
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(l)) = lines.next_line().await {
                    let t = l.trim();
                    if !t.is_empty() {
                        eprintln!("[codex] {t}");
                        let mut buf = tail.lock().await;
                        buf.push(t.to_owned());
                        if buf.len() > 20 {
                            let excess = buf.len() - 20;
                            buf.drain(0..excess);
                        }
                    }
                }
            });
        }

        let pending: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let turn_done: Arc<Mutex<Option<oneshot::Sender<Result<SessionPromptResult, RpcError>>>>> =
            Arc::new(Mutex::new(None));
        let active_thread: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));

        let p_clone = Arc::clone(&pending);
        let d_clone = Arc::clone(&turn_done);
        let t_clone = Arc::clone(&active_thread);
        let stdin_for_perm = Arc::clone(&stdin);
        let err_tail = Arc::clone(&stderr_tail);

        tokio::spawn(async move {
            let _child = child;
            let mut lines = BufReader::new(stdout).lines();
            let mut latest_usage: Option<TurnUsage> = None;

            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(val) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                // Response to our outbound request to codex app-server
                if let Some(id) = val.get("id").and_then(Value::as_i64)
                    && val.get("method").is_none()
                {
                    if let Some(tx) = p_clone.lock().await.remove(&id) {
                        if let Some(err) = val.get("error") {
                            let msg = err
                                .get("message")
                                .and_then(Value::as_str)
                                .unwrap_or("codex error");
                            let _ = tx.send(Err(RpcError::internal(msg)));
                        } else {
                            let _ = tx.send(Ok(val.get("result").cloned().unwrap_or(Value::Null)));
                        }
                    }
                    continue;
                }

                // Server-initiated approval request from codex app-server (`id` + `method`)
                let method = val.get("method").and_then(Value::as_str).unwrap_or("");
                let params = val.get("params").unwrap_or(&Value::Null);
                let sid = t_clone
                    .lock()
                    .await
                    .clone()
                    .unwrap_or_else(|| "codex".into());

                if let Some(codex_req_id) = val.get("id").cloned()
                    && (method == "item/commandExecution/requestApproval"
                        || method == "item/fileChange/requestApproval")
                {
                    let out_perm = out_tx.clone();
                    let pend_perm = Arc::clone(&pending_client_reqs);
                    let next_id_perm = Arc::clone(&next_client_req_id);
                    let stdin_perm = Arc::clone(&stdin_for_perm);
                    let sid_perm = sid.clone();
                    let method_owned = method.to_owned();
                    let params_owned = params.clone();
                    tokio::spawn(async move {
                        let acp_id = next_id_perm.fetch_add(1, Ordering::Relaxed);
                        let (tx, rx) = oneshot::channel();
                        pend_perm.lock().await.insert(acp_id, tx);
                        let perm_params = RequestPermissionParams {
                            session_id: sid_perm,
                            tool_call: json!({
                                "toolCallId": params_owned.get("itemId").and_then(Value::as_str).unwrap_or("codex_tool"),
                                "title": method_owned,
                                "rawInput": params_owned,
                            }),
                            options: vec![
                                PermissionOption {
                                    option_id: "allow_once".into(),
                                    name: "Allow once".into(),
                                    kind: "allow_once".into(),
                                },
                                PermissionOption {
                                    option_id: "allow_always".into(),
                                    name: "Allow for session".into(),
                                    kind: "allow_always".into(),
                                },
                                PermissionOption {
                                    option_id: "reject_once".into(),
                                    name: "Decline".into(),
                                    kind: "reject_once".into(),
                                },
                            ],
                        };
                        let req = RpcRequest::new(
                            acp_id,
                            acp_method::SESSION_REQUEST_PERMISSION,
                            serde_json::to_value(perm_params).ok(),
                        );
                        if let Ok(line) = serde_json::to_string(&req) {
                            let _ = out_perm.send(line);
                        }
                        let decision = match tokio::time::timeout(Duration::from_secs(120), rx).await {
                            Ok(Ok(Ok(v))) => match serde_json::from_value::<RequestPermissionResult>(v) {
                                Ok(RequestPermissionResult {
                                    outcome: PermissionOutcome::Selected { option_id },
                                }) if option_id == "allow_always" => "acceptForSession",
                                Ok(RequestPermissionResult {
                                    outcome: PermissionOutcome::Selected { option_id },
                                }) if option_id.starts_with("allow") => "accept",
                                _ => "decline",
                            },
                            _ => {
                                pend_perm.lock().await.remove(&acp_id);
                                "decline"
                            }
                        };
                        let reply = json!({
                            "jsonrpc": "2.0",
                            "id": codex_req_id,
                            "result": { "decision": decision }
                        });
                        if let Ok(mut encoded) = serde_json::to_string(&reply) {
                            encoded.push('\n');
                            let mut w = stdin_perm.lock().await;
                            let _ = w.write_all(encoded.as_bytes()).await;
                            let _ = w.flush().await;
                        }
                    });
                    continue;
                }

                match method {
                    "item/agentMessage/delta" => {
                        if let Some(delta) = params.get("delta").and_then(Value::as_str) {
                            emit_acp_update(
                                &out_tx,
                                &sid,
                                AcpSessionUpdate::AgentMessageChunk {
                                    content: AcpContentBlock::Text {
                                        text: delta.to_owned(),
                                    },
                                },
                            );
                        }
                    }
                    "item/reasoning/summaryTextDelta" | "item/reasoning/textDelta" => {
                        let delta = params
                            .get("delta")
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        emit_acp_update(
                            &out_tx,
                            &sid,
                            AcpSessionUpdate::AgentThoughtChunk {
                                content: AcpContentBlock::Text {
                                    text: delta.to_owned(),
                                },
                            },
                        );
                    }
                    "thread/tokenUsage/updated" => {
                        if let Some(last) = params.pointer("/tokenUsage/last").or_else(|| params.pointer("/tokenUsage/total")) {
                            latest_usage = Some(TurnUsage {
                                input_tokens: last.get("inputTokens").and_then(Value::as_u64),
                                output_tokens: last.get("outputTokens").and_then(Value::as_u64),
                                cached_input_tokens: last
                                    .get("cachedInputTokens")
                                    .and_then(Value::as_u64),
                                context_used: None,
                                context_size: params
                                    .pointer("/tokenUsage/modelContextWindow")
                                    .and_then(Value::as_u64),
                            });
                        }
                    }
                    "item/started" => {
                        if let Some(item) = params.get("item") {
                            let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
                            if item_type == "commandExecution" || item_type == "fileChange" {
                                let call_id = item
                                    .get("id")
                                    .and_then(Value::as_str)
                                    .unwrap_or("tool")
                                    .to_owned();
                                emit_acp_update(
                                    &out_tx,
                                    &sid,
                                    AcpSessionUpdate::ToolCall {
                                        tool_call_id: call_id,
                                        title: item_type.to_owned(),
                                        kind: if item_type == "fileChange" {
                                            ToolKind::Edit
                                        } else {
                                            ToolKind::Execute
                                        },
                                        status: ToolStatus::InProgress,
                                        raw_input: item.clone(),
                                        locations: vec![],
                                        content: vec![],
                                    },
                                );
                            }
                        }
                    }
                    "item/completed" => {
                        if let Some(item) = params.get("item") {
                            let item_type = item.get("type").and_then(Value::as_str).unwrap_or("");
                            if item_type == "commandExecution" || item_type == "fileChange" {
                                let call_id = item
                                    .get("id")
                                    .and_then(Value::as_str)
                                    .unwrap_or("tool")
                                    .to_owned();
                                let failed = item.get("status").and_then(Value::as_str) == Some("failed");
                                emit_acp_update(
                                    &out_tx,
                                    &sid,
                                    AcpSessionUpdate::ToolCallUpdate {
                                        tool_call_id: call_id,
                                        title: Some(item_type.to_owned()),
                                        kind: None,
                                        status: Some(if failed {
                                            ToolStatus::Failed
                                        } else {
                                            ToolStatus::Completed
                                        }),
                                        raw_input: None,
                                        raw_output: Some(item.clone()),
                                        locations: None,
                                        content: None,
                                    },
                                );
                            }
                        }
                    }
                    "turn/completed" => {
                        let status = params
                            .pointer("/turn/status")
                            .and_then(Value::as_str)
                            .unwrap_or("completed");
                        if let Some(tx) = d_clone.lock().await.take() {
                            if status == "failed" {
                                let err_msg = params
                                    .pointer("/turn/error/message")
                                    .and_then(Value::as_str)
                                    .unwrap_or("codex turn failed");
                                let _ = tx.send(Err(RpcError::internal(err_msg)));
                            } else {
                                let _ = tx.send(Ok(SessionPromptResult {
                                    stop_reason: if status == "interrupted" {
                                        "cancelled"
                                    } else {
                                        "end_turn"
                                    }
                                    .into(),
                                    usage: latest_usage.take(),
                                    meta: None,
                                }));
                            }
                        }
                    }
                    _ => {}
                }
            }
            if let Some(tx) = d_clone.lock().await.take() {
                let detail = err_tail.lock().await.join(" | ");
                if detail.is_empty() {
                    let _ = tx.send(Ok(SessionPromptResult {
                        stop_reason: "cancelled".into(),
                        usage: None,
                        meta: None,
                    }));
                } else {
                    let _ = tx.send(Err(RpcError::internal(format!("codex exited: {detail}"))));
                }
            }
        });

        let conn = Arc::new(Self {
            stdin,
            pending,
            turn_done,
            active_thread,
            next_id: AtomicI64::new(1),
        });
        let _ = conn
            .call(
                "initialize",
                json!({ "clientInfo": { "name": "omni", "version": env!("CARGO_PKG_VERSION") } }),
            )
            .await?;

        // Disable shared host skills discovered outside CODEX_HOME so nothing interferes
        // with the consumer application's system prompt.
        conn.disable_all_skills().await;

        Ok(conn)
    }

    async fn disable_all_skills(&self) {
        let Ok(Ok(res)) = tokio::time::timeout(
            Duration::from_secs(5),
            self.call("skills/list", json!({})),
        )
        .await
        else {
            return;
        };
        let lists = res
            .get("data")
            .and_then(Value::as_array)
            .or_else(|| res.get("skills").and_then(Value::as_array));
        let Some(entries) = lists else {
            return;
        };
        let mut names = Vec::new();
        for entry in entries {
            if let Some(nested) = entry.get("skills").and_then(Value::as_array) {
                for s in nested {
                    if let Some(n) = s.get("name").and_then(Value::as_str) {
                        names.push(n.to_owned());
                    }
                }
            } else if let Some(n) = entry.get("name").and_then(Value::as_str) {
                names.push(n.to_owned());
            }
        }
        for name in names {
            let _ = tokio::time::timeout(
                Duration::from_secs(3),
                self.call(
                    "skills/config/write",
                    json!({ "name": name, "enabled": false }),
                ),
            )
            .await;
        }
    }

    async fn call(&self, method: &str, params: Value) -> Result<Value, RpcError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let req = RpcRequest::new(id, method, Some(params));
        let mut line = serde_json::to_string(&req).map_err(|e| RpcError::internal(e.to_string()))?;
        line.push('\n');
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);
        {
            let mut w = self.stdin.lock().await;
            w.write_all(line.as_bytes())
                .await
                .map_err(|e| RpcError::internal(e.to_string()))?;
            w.flush()
                .await
                .map_err(|e| RpcError::internal(e.to_string()))?;
        }
        rx.await
            .map_err(|_| RpcError::internal("codex app-server closed"))?
    }
}

fn prompt_text(blocks: &[AcpContentBlock]) -> String {
    blocks
        .iter()
        .filter_map(|b| match b {
            AcpContentBlock::Text { text } => Some(text.as_str()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn emit_acp_update(tx: &mpsc::UnboundedSender<String>, session_id: &str, update: AcpSessionUpdate) {
    let notif = RpcNotification::new(
        acp_method::SESSION_UPDATE,
        serde_json::to_value(SessionUpdateParams {
            session_id: session_id.to_owned(),
            update,
            meta: None,
        })
        .ok(),
    );
    if let Ok(s) = serde_json::to_string(&notif) {
        let _ = tx.send(s);
    }
}

fn flag_val(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

struct CodexBridgeState {
    account_dir: String,
    model: String,
    effort: Option<String>,
    fast_mode: bool,
    allow_all: bool,
    system_prompt: Option<String>,
    conn: Option<Arc<AppServerConn>>,
    active_turn_id: Option<String>,
    pending_client_reqs: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>>,
    next_client_req_id: Arc<AtomicI64>,
    out_tx: mpsc::UnboundedSender<String>,
}

async fn run_acp_bridge(args: &[String]) -> std::io::Result<()> {
    let (out_tx, mut out_rx) = mpsc::unbounded_channel::<String>();
    let mut stdout = tokio::io::stdout();
    let writer = tokio::spawn(async move {
        while let Some(mut line) = out_rx.recv().await {
            line.push('\n');
            if stdout.write_all(line.as_bytes()).await.is_err() {
                break;
            }
            let _ = stdout.flush().await;
        }
    });

    // Read system prompt from private file rather than CLI argv.
    let sp_text = flag_val(args, "--system-prompt-file")
        .and_then(|path| fs::read_to_string(path).ok())
        .filter(|s| !s.is_empty());

    let state = Arc::new(Mutex::new(CodexBridgeState {
        account_dir: flag_val(args, "--account-dir").unwrap_or_else(|| ".".into()),
        model: flag_val(args, "--model").unwrap_or_else(|| "gpt-5.3-codex".into()),
        effort: flag_val(args, "--effort"),
        fast_mode: args.iter().any(|a| a == "--fast-mode"),
        allow_all: args.iter().any(|a| a == "--allow-all"),
        system_prompt: sp_text,
        conn: None,
        active_turn_id: None,
        pending_client_reqs: Arc::new(Mutex::new(HashMap::new())),
        next_client_req_id: Arc::new(AtomicI64::new(20_000)),
        out_tx: out_tx.clone(),
    }));

    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Some(line) = lines.next_line().await? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match RpcMessage::parse_line(trimmed) {
            Ok(RpcMessage::Notification(n)) if n.method == acp_method::SESSION_CANCEL => {
                let (conn, turn_id) = {
                    let st = state.lock().await;
                    (st.conn.clone(), st.active_turn_id.clone())
                };
                if let (Some(c), Some(tid)) = (conn, turn_id) {
                    let thread_id = c.active_thread.lock().await.clone().unwrap_or_default();
                    let _ = c
                        .call("turn/interrupt", json!({ "threadId": thread_id, "turnId": tid }))
                        .await;
                }
            }
            Ok(RpcMessage::Response(resp)) => {
                if let RpcId::Number(id) = resp.id {
                    let map = state.lock().await.pending_client_reqs.clone();
                    if let Some(tx) = map.lock().await.remove(&id) {
                        let res = match resp.error {
                            Some(err) => Err(err),
                            None => Ok(resp.result.unwrap_or(Value::Null)),
                        };
                        let _ = tx.send(res);
                    }
                }
            }
            Ok(RpcMessage::Request(req)) => {
                let st = Arc::clone(&state);
                let tx = out_tx.clone();
                tokio::spawn(async move {
                    let resp = handle_codex_bridge_req(req, st).await;
                    if let Ok(s) = serde_json::to_string(&resp) {
                        let _ = tx.send(s);
                    }
                });
            }
            _ => {}
        }
    }

    drop(out_tx);
    let _ = writer.await;
    Ok(())
}

async fn handle_codex_bridge_req(req: RpcRequest, state: Arc<Mutex<CodexBridgeState>>) -> RpcResponse {
    match req.method.as_str() {
        acp_method::INITIALIZE => RpcResponse::ok(
            req.id,
            serde_json::to_value(InitializeResult {
                protocol_version: ACP_PROTOCOL_VERSION,
                agent_capabilities: json!({
                    "loadSession": true,
                    "systemPrompt": { "append": true, "mode": { "override": true } }
                }),
                agent_info: Some(ImplementationInfo {
                    name: "omni-codex-acp-bridge".into(),
                    version: env!("CARGO_PKG_VERSION").into(),
                    title: None,
                }),
                auth_methods: vec![],
                meta: None,
            })
            .unwrap(),
        ),

        acp_method::SESSION_NEW => {
            let p: SessionNewParams = match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                Ok(p) => p,
                Err(e) => return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string())),
            };
            let mut st = state.lock().await;
            if let Err(err) = write_bare_config_toml(&st.account_dir, &p.mcp_servers) {
                return RpcResponse::err(req.id, err);
            }
            let conn = match AppServerConn::start(
                &st.account_dir,
                &p.cwd,
                st.out_tx.clone(),
                Arc::clone(&st.pending_client_reqs),
                Arc::clone(&st.next_client_req_id),
            )
            .await
            {
                Ok(c) => c,
                Err(err) => return RpcResponse::err(req.id, err),
            };
            let approval = if st.allow_all { "never" } else { "on-request" };
            let sandbox = if st.allow_all {
                "danger-full-access"
            } else {
                "workspace-write"
            };
            let mut params = json!({
                "cwd": p.cwd,
                "model": st.model,
                "approvalPolicy": approval,
                "sandbox": sandbox,
            });
            if st.fast_mode {
                params["serviceTier"] = Value::String("fast".into());
            }
            if let Some(sp) = p
                .system_prompt
                .map(|s| s.into_config().text)
                .or_else(|| st.system_prompt.clone())
                .filter(|s| !s.is_empty())
            {
                params["baseInstructions"] = Value::String(sp);
            }
            match conn.call("thread/start", params).await {
                Ok(res) => {
                    let thread_id = res
                        .pointer("/thread/id")
                        .and_then(Value::as_str)
                        .unwrap_or("codex_thread")
                        .to_owned();
                    *conn.active_thread.lock().await = Some(thread_id.clone());
                    st.conn = Some(conn);
                    RpcResponse::ok(
                        req.id,
                        serde_json::to_value(SessionNewResult {
                            session_id: thread_id,
                            config_options: vec![],
                            meta: None,
                        })
                        .unwrap(),
                    )
                }
                Err(err) => RpcResponse::err(req.id, err),
            }
        }

        acp_method::SESSION_LOAD => {
            let p: SessionLoadParams = match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                Ok(p) => p,
                Err(e) => return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string())),
            };
            let mut st = state.lock().await;
            if let Err(err) = write_bare_config_toml(&st.account_dir, &p.mcp_servers) {
                return RpcResponse::err(req.id, err);
            }
            let conn = match AppServerConn::start(
                &st.account_dir,
                &p.cwd,
                st.out_tx.clone(),
                Arc::clone(&st.pending_client_reqs),
                Arc::clone(&st.next_client_req_id),
            )
            .await
            {
                Ok(c) => c,
                Err(err) => return RpcResponse::err(req.id, err),
            };
            match conn
                .call("thread/resume", json!({ "threadId": p.session_id }))
                .await
            {
                Ok(_) => {
                    *conn.active_thread.lock().await = Some(p.session_id.clone());
                    st.conn = Some(conn);
                    RpcResponse::ok(
                        req.id,
                        serde_json::to_value(SessionLoadResult {
                            config_options: vec![],
                            meta: None,
                        })
                        .unwrap(),
                    )
                }
                Err(err) => RpcResponse::err(req.id, err),
            }
        }

        acp_method::SESSION_SET_CONFIG_OPTION => {
            let p: SessionSetConfigOptionParams =
                match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                    Ok(p) => p,
                    Err(e) => {
                        return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string()));
                    }
                };
            let mut st = state.lock().await;
            if p.config_id == "model" {
                st.model = p.value;
            } else if p.config_id == "effort" {
                st.effort = (!p.value.is_empty()).then(|| map_codex_effort(&p.value));
            } else if p.config_id == "fast_mode" {
                st.fast_mode = matches!(p.value.to_lowercase().as_str(), "true" | "1" | "on" | "fast");
            }
            RpcResponse::ok(
                req.id,
                serde_json::to_value(SessionSetConfigOptionResult {
                    config_options: vec![],
                })
                .unwrap(),
            )
        }

        acp_method::SESSION_PROMPT => {
            let p: SessionPromptParams =
                match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                    Ok(p) => p,
                    Err(e) => {
                        return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string()));
                    }
                };
            let text = prompt_text(&p.prompt);

            let (conn, model, effort, fast_mode) = {
                let st = state.lock().await;
                (st.conn.clone(), st.model.clone(), st.effort.clone(), st.fast_mode)
            };
            let Some(conn) = conn else {
                return RpcResponse::err(req.id, RpcError::internal("codex session not started"));
            };
            let (tx, rx) = oneshot::channel();
            *conn.turn_done.lock().await = Some(tx);

            let mut params = json!({
                "threadId": p.session_id,
                "model": model,
                "input": [{ "type": "text", "text": text }],
            });
            if let Some(eff) = effort {
                params["effort"] = Value::String(eff);
            }
            if fast_mode {
                params["serviceTier"] = Value::String("fast".into());
            }
            match conn.call("turn/start", params).await {
                Ok(res) => {
                    state.lock().await.active_turn_id = res
                        .pointer("/turn/id")
                        .and_then(Value::as_str)
                        .map(ToOwned::to_owned);
                }
                Err(err) => return RpcResponse::err(req.id, err),
            }

            match rx.await {
                Ok(Ok(res)) => RpcResponse::ok(req.id, serde_json::to_value(res).unwrap()),
                Ok(Err(err)) => RpcResponse::err(req.id, err),
                Err(_) => RpcResponse::err(req.id, RpcError::internal("codex turn interrupted")),
            }
        }

        omni_method::SESSION_STEER => {
            let p: SessionPromptParams =
                match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                    Ok(p) => p,
                    Err(e) => {
                        return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string()));
                    }
                };
            let (conn, turn_id) = {
                let st = state.lock().await;
                (st.conn.clone(), st.active_turn_id.clone())
            };
            let (Some(conn), Some(turn_id)) = (conn, turn_id) else {
                return RpcResponse::err(req.id, RpcError::internal("no codex turn to steer"));
            };
            // Codex refuses unless `expectedTurnId` is still the in-flight turn, so a steer that
            // loses the race with turn completion errors out and Omni falls back.
            let steer = json!({
                "threadId": p.session_id,
                "expectedTurnId": turn_id,
                "input": [{ "type": "text", "text": prompt_text(&p.prompt) }],
            });
            match conn.call("turn/steer", steer).await {
                Ok(_) => RpcResponse::ok(req.id, json!({})),
                Err(err) => RpcResponse::err(req.id, err),
            }
        }

        other => RpcResponse::err(req.id, RpcError::method_not_found(other)),
    }
}
