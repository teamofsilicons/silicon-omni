//! Out-of-process Claude Code plugin for Omni.
//!
//! - Multi-account isolated via `CLAUDE_CONFIG_DIR=<account_dir>`
//! - Bare-bones by default: disables ambient MCP servers (`--strict-mcp-config`),
//!   user/project settings & plugins (`--setting-sources ""`), skills & slash commands
//!   (`--disable-slash-commands`), subagents (`--disallowedTools Agent(*)`), Chrome
//!   integration (`--no-chrome`), workflows, auto-memory, org memory, and `CLAUDE.md`.
//!   Only MCP servers explicitly supplied by the consumer app in `session/new` are loaded.
//! - System prompts are always written to a private `0600` file and passed via
//!   `--system-prompt-file` / `--append-system-prompt-file` (never CLI argv), so arbitrarily
//!   large prompts never hit `ARG_MAX`.
//! - Supports Anthropic OAuth (`claude auth login`) and direct `ANTHROPIC_API_KEY`.
//! - Queries live `5h` / `7d` usage limits via Claude's zero-token `get_usage` control request.
//! - Native JSONL session seeding into `$CLAUDE_CONFIG_DIR/projects/<slug>/<uuid>.jsonl`.

use std::collections::{BTreeMap, HashMap};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::Utc;
use omni_plugin_sdk::{
    PluginHandler,
    oauth::{
        AuthSessionStore, CapturedOAuthUrl, CliAuthSession, extract_redirect_uri,
        extract_submitted_callback, is_loopback_url, replay_local_redirect,
        resolve_local_redirect_url,
    },
    serve_stdio,
};
use omni_protocol::{
    ACP_PROTOCOL_VERSION, AccountAuthReport, AccountDirParams, AcpContentBlock, AcpSessionUpdate,
    ActionScope, AuthLogoutParams, AuthMethodDescriptor, AuthMethodKind, AuthSlotStatus,
    AuthStartParams, AuthStatus, AuthStep, AuthSubmitParams, BillingModel,
    DiscardSessionParams, FormField, FormFieldKind, ImplementationInfo, InitializeResult, LimitsGetResult, McpServerConfig,
    MeterState, ModelDescriptor, ModelsListResult, OAuthCallback, PermissionMode, PlanInfo,
    PluginActionDescriptor, PluginHealth, PrepareSpawnParams, QuotaBreakdownRow, QuotaKind,
    QuotaMeter, QuotaScope, PermissionOption, PermissionOutcome, RequestPermissionParams,
    RequestPermissionResult, RpcError, RpcId, RpcMessage, RpcNotification, RpcRequest, RpcResponse,
    RunActionParams, RunActionResult, SeedSessionParams, SeedSessionResult, SessionLoadParams,
    SessionLoadResult, SessionNewParams, SessionNewResult, SessionPromptParams,
    SessionPromptResult, SessionSetConfigOptionParams, SessionSetConfigOptionResult,
    SessionUpdateParams, SpawnSpec, SystemPromptMode, ToolKind, ToolStatus, TurnUsage, acp_method,
};
use serde_json::{Map, Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{ChildStdin, Command};
use tokio::sync::{Mutex, mpsc, oneshot};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--acp-bridge") {
        run_acp_bridge(&args).await
    } else {
        serve_stdio(ClaudeCodePlugin::new()).await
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
    Path::new(account_dir).join("anthropic_api_key")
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

fn write_prompt_file(account_dir: &str, session_id: &str, text: &str) -> Result<PathBuf, RpcError> {
    let safe = sanitize_filename(session_id);
    let path = Path::new(account_dir)
        .join("prompts")
        .join(format!("{safe}.txt"));
    write_private_file(&path, text.as_bytes())?;
    Ok(path)
}

fn write_mcp_config_file(
    account_dir: &str,
    session_id: &str,
    servers: &[McpServerConfig],
) -> Result<Option<PathBuf>, RpcError> {
    if servers.is_empty() {
        return Ok(None);
    }
    let mut map = Map::new();
    for s in servers {
        let mut entry = Map::new();
        if let Some(url) = &s.url {
            entry.insert(
                "type".into(),
                Value::String(s.r#type.clone().unwrap_or_else(|| "http".into())),
            );
            entry.insert("url".into(), Value::String(url.clone()));
            if !s.headers.is_empty() {
                let headers: Map<String, Value> = s
                    .headers
                    .iter()
                    .map(|h| (h.name.clone(), Value::String(h.value.clone())))
                    .collect();
                entry.insert("headers".into(), Value::Object(headers));
            }
        } else if let Some(cmd) = &s.command {
            entry.insert("type".into(), Value::String("stdio".into()));
            entry.insert("command".into(), Value::String(cmd.clone()));
            entry.insert(
                "args".into(),
                Value::Array(s.args.iter().cloned().map(Value::String).collect()),
            );
            if !s.env.is_empty() {
                let env: Map<String, Value> = s
                    .env
                    .iter()
                    .map(|e| (e.name.clone(), Value::String(e.value.clone())))
                    .collect();
                entry.insert("env".into(), Value::Object(env));
            }
        }
        map.insert(s.name.clone(), Value::Object(entry));
    }
    let safe = sanitize_filename(session_id);
    let path = Path::new(account_dir)
        .join("prompts")
        .join(format!("{safe}.mcp.json"));
    let bytes = serde_json::to_vec_pretty(&json!({ "mcpServers": map }))
        .map_err(|e| RpcError::internal(e.to_string()))?;
    write_private_file(&path, &bytes)?;
    Ok(Some(path))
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

/// Bare-bones environment stripping ambient Claude memories, workflows, and `CLAUDE.md` files.
fn claude_env(account_dir: &str) -> BTreeMap<String, String> {
    let mut env = BTreeMap::new();
    env.insert("CLAUDE_CONFIG_DIR".into(), account_dir.to_owned());
    env.insert("CLAUDE_CODE_DISABLE_WORKFLOWS".into(), "1".into());
    env.insert("CLAUDE_CODE_DISABLE_AUTO_MEMORY".into(), "1".into());
    env.insert("CLAUDE_CODE_DISABLE_CLAUDE_MDS".into(), "1".into());
    env.insert("CLAUDE_CODE_DISABLE_ORG_MEMORY".into(), "1".into());
    if let Some(key) = read_api_key(account_dir) {
        env.insert("ANTHROPIC_API_KEY".into(), key);
    }
    env
}

fn slug(cwd: &str) -> String {
    cwd.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

fn claude_session_path(account_dir: &str, cwd: &str, native_id: &str) -> PathBuf {
    Path::new(account_dir)
        .join("projects")
        .join(slug(cwd))
        .join(format!("{native_id}.jsonl"))
}

fn tail_uuid(path: &Path) -> Option<String> {
    let raw = fs::read_to_string(path).ok()?;
    raw.lines()
        .rev()
        .filter_map(|l| serde_json::from_str::<Value>(l.trim()).ok())
        .find_map(|v| v.get("uuid").and_then(Value::as_str).map(ToOwned::to_owned))
}

struct ClaudeCodePlugin {
    auth_sessions: AuthSessionStore<CliAuthSession>,
    health_cache: Mutex<Option<(Instant, PluginHealth)>>,
    models_cache: Mutex<HashMap<String, (Instant, Vec<ModelDescriptor>)>>,
}

impl ClaudeCodePlugin {
    fn new() -> Self {
        Self {
            auth_sessions: AuthSessionStore::new(),
            health_cache: Mutex::new(None),
            models_cache: Mutex::new(HashMap::new()),
        }
    }
}

#[async_trait]
impl PluginHandler for ClaudeCodePlugin {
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
        let Some(bin) = find_bin("claude") else {
            return Ok(PluginHealth {
                ready: false,
                harness_installed: false,
                harness_version: None,
                harness_path: None,
                message: Some("`claude` CLI not found on PATH".into()),
                cache_ttl_secs: Some(30),
            });
        };
        let h = omni_plugin_sdk::harness_health(&bin, "Bare-bones Claude Code ACP bridge ready (streaming + file prompts)").await;
        *self.health_cache.lock().await = Some((Instant::now(), h.clone()));
        Ok(h)
    }

    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![
            PluginActionDescriptor {
                id: "import_local_login".into(),
                label: "Import ~/.claude Login".into(),
                description: Some("Copy existing ~/.claude credentials into this isolated Omni account".into()),
                scope: ActionScope::Account,
                dangerous: false,
                fields: vec![],
            },
            PluginActionDescriptor {
                id: "probe_usage".into(),
                label: "Probe Raw Usage".into(),
                description: Some("Run zero-token get_usage control query and show raw response".into()),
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
            "import_local_login" => {
                let home = std::env::var("HOME").unwrap_or_else(|_| ".".into());
                let src_dir = Path::new(&home).join(".claude");
                let mut copied = Vec::new();
                for name in [".credentials.json", "credentials.json", ".claude.json"] {
                    let src = if name == ".claude.json" {
                        Path::new(&home).join(name)
                    } else {
                        src_dir.join(name)
                    };
                    if src.is_file()
                        && let Ok(bytes) = fs::read(&src)
                    {
                        let dest = Path::new(&dir).join(name);
                        write_private_file(&dest, &bytes)?;
                        copied.push(name);
                    }
                }
                let report = self
                    .auth_status(AccountDirParams {
                        account_dir: dir.clone(),
                        force: false,
                    })
                    .await?;
                Ok(RunActionResult {
                    ok: report.status == AuthStatus::Authenticated || !copied.is_empty(),
                    message: if copied.is_empty() {
                        format!(
                            "No credential files found in ~/.claude (macOS may store OAuth in Keychain); auth status is {:?}. Use Claude Subscription (OAuth) in Accounts to sign in directly.",
                            report.status
                        )
                    } else {
                        format!(
                            "Imported {} -> auth status: {:?}",
                            copied.join(", "),
                            report.status
                        )
                    },
                    data: json!({ "copied": copied, "auth": report }),
                })
            }
            "probe_usage" => {
                let usage = query_claude_usage(&dir).await;
                Ok(RunActionResult {
                    ok: usage.is_some(),
                    message: if usage.is_some() {
                        "Fetched raw Claude usage response".into()
                    } else {
                        "Usage query returned empty (account may be unauthenticated or API-key only)".into()
                    },
                    data: usage.unwrap_or(Value::Null),
                })
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown claude-code action `{other}`"
            ))),
        }
    }

    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError> {
        Ok(vec![
            AuthMethodDescriptor {
                slot: "anthropic".into(),
                method_id: "oauth".into(),
                label: "Claude Subscription (OAuth)".into(),
                description: Some("Sign in with your Claude Pro/Max/Team subscription via browser OAuth".into()),
                kind: AuthMethodKind::OAuth,
            },
            AuthMethodDescriptor {
                slot: "anthropic".into(),
                method_id: "api_key".into(),
                label: "Anthropic API Key".into(),
                description: Some("Use Claude Code with an Anthropic API key".into()),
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
                    slot: "anthropic".into(),
                    status: AuthStatus::Authenticated,
                    method_id: Some("api_key".into()),
                    identity: Some(masked),
                    expires_at: None,
                    detail: None,
                }],
            });
        }
        let Some(bin) = find_bin("claude") else {
            return Ok(AccountAuthReport::default());
        };
        let env = claude_env(&params.account_dir);
        let out = tokio::time::timeout(
            Duration::from_secs(20),
            Command::new(&bin)
                .args(["auth", "status"])
                .envs(&env)
                .output(),
        )
        .await
        .ok()
        .and_then(Result::ok);

        if let Some(o) = out
            && o.status.success()
            && let Ok(val) = serde_json::from_slice::<Value>(&o.stdout)
            && val.get("loggedIn").and_then(Value::as_bool) == Some(true)
        {
            let email = val
                .get("email")
                .and_then(Value::as_str)
                .or_else(|| val.get("authMethod").and_then(Value::as_str))
                .map(ToOwned::to_owned);
            return Ok(AccountAuthReport {
                status: AuthStatus::Authenticated,
                slots: vec![AuthSlotStatus {
                    slot: "anthropic".into(),
                    status: AuthStatus::Authenticated,
                    method_id: Some("oauth".into()),
                    identity: email,
                    expires_at: None,
                    detail: None,
                }],
            });
        }

        Ok(AccountAuthReport {
            status: AuthStatus::Unauthenticated,
            slots: vec![AuthSlotStatus {
                slot: "anthropic".into(),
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
                step_id: "claude:api_key".into(),
                title: "Anthropic API Key".into(),
                description: Some("Saved privately inside this account's isolated directory.".into()),
                fields: vec![FormField {
                    name: "api_key".into(),
                    label: "ANTHROPIC_API_KEY".into(),
                    kind: FormFieldKind::Secret,
                    required: true,
                    placeholder: Some("sk-ant-...".into()),
                    default_value: None,
                    options: vec![],
                }],
            }),
            "oauth" => {
                let bin = find_bin("claude")
                    .ok_or_else(|| RpcError::internal("`claude` CLI not found on PATH"))?;
                fs::create_dir_all(&params.account_dir)
                    .map_err(|e| RpcError::internal(e.to_string()))?;

                let mut env = claude_env(&params.account_dir);
                // Ensure an existing API key doesn't short-circuit subscription OAuth login.
                env.remove("ANTHROPIC_API_KEY");

                let session = CliAuthSession::spawn(
                    &bin.display().to_string(),
                    &["auth", "login", "--claudeai"],
                    &env,
                    &params.account_dir,
                )?;

                let captured = session
                    .wait_for_oauth_url(Duration::from_secs(15), |u| {
                        u.contains("claude.com")
                            || u.contains("claude.ai")
                            || u.contains("anthropic.com")
                    })
                    .await;

                let url = match captured {
                    Ok(CapturedOAuthUrl::AlreadyCompleted) => {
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
                            message: Some("Signed in to Claude".into()),
                        });
                    }
                    Ok(CapturedOAuthUrl::Found { url, .. }) => url,
                    Err(err) => {
                        session.cancel().await;
                        return Err(err);
                    }
                };

                let step_id = format!("claude:oauth:{}", uuid::Uuid::new_v4());
                let redirect_uri = extract_redirect_uri(&url);
                let has_local_redirect = redirect_uri
                    .as_deref()
                    .is_some_and(is_loopback_url);

                let step = AuthStep::OAuth {
                    step_id: step_id.clone(),
                    title: "Sign in with Claude".into(),
                    description: Some(if has_local_redirect {
                        "Open the link below to sign in. Omni detects completion automatically once your browser redirects."
                            .into()
                    } else {
                        "Open the link below to sign in, then paste the authorization code shown by Claude."
                            .into()
                    }),
                    authorize_url: url,
                    callback: if has_local_redirect {
                        OAuthCallback::LocalRedirect {
                            redirect_uri,
                            poll_interval_ms: 1500,
                            paste_prompt: Some(
                                "Paste redirect URL or authorization code (only needed if signing in from another device or remote server)"
                                    .into(),
                            ),
                        }
                    } else {
                        OAuthCallback::PasteCode {
                            prompt: "Authorization code".into(),
                            placeholder: Some("Paste code from Claude…".into()),
                            poll_interval_ms: Some(1500),
                        }
                    },
                };

                session.set_step(step.clone()).await;
                let evicted = self
                    .auth_sessions
                    .insert(step_id, params.account_dir, session)
                    .await;
                for old in evicted {
                    old.cancel().await;
                }
                Ok(step)
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown claude auth method `{other}`"
            ))),
        }
    }

    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError> {
        if params.step_id == "claude:api_key" {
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
                identity: Some("anthropic-api-key".into()),
                message: Some("Saved Anthropic API key".into()),
            });
        }

        if params.step_id.starts_with("claude:oauth:") {
            let is_cancel = params
                .payload
                .get("cancel")
                .and_then(Value::as_bool)
                .unwrap_or(false);
            if is_cancel {
                if let Some(session) = self.auth_sessions.remove(&params.step_id).await {
                    session.cancel().await;
                }
                return Ok(AuthStep::Done {
                    status: AuthStatus::Unauthenticated,
                    identity: None,
                    message: Some("Cancelled Claude OAuth sign-in".into()),
                });
            }

            let Some(session) = self.auth_sessions.get(&params.step_id).await else {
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
                        message: Some("Signed in to Claude".into()),
                    });
                }
                return Err(RpcError::invalid_params(
                    "OAuth login session expired — please start sign-in again",
                ));
            };

            // Remote / manual callback submission: accepts `redirectUrl`, `redirect_url`, `url`,
            // or `code`. Replays loopback redirects to the CLI's local listener (including
            // scheme-less URLs, proxy-remapped ports, query strings, or codes for local_redirect
            // sessions), or writes raw codes to stdin for paste_code sessions.
            if let Some(raw) = extract_submitted_callback(&params.payload) {
                let auth_url = session.authorize_url().await;
                if let Some(replay_url) = resolve_local_redirect_url(&raw, auth_url.as_deref()) {
                    replay_local_redirect(&replay_url).await?;
                } else {
                    session.send_stdin_line(&raw).await?;
                }

                let outcome = session.wait_for_exit(Duration::from_secs(15)).await;
                if let Some(ex) = outcome {
                    self.auth_sessions.remove(&params.step_id).await;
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
                            message: Some("Signed in to Claude".into()),
                        });
                    }
                    let detail = session.combined_output().await;
                    return Err(RpcError::internal(if detail.is_empty() {
                        format!("Claude sign-in failed (exit {:?})", ex.code)
                    } else {
                        detail
                    }));
                }

                return Err(RpcError::internal(
                    "Claude sign-in did not complete with the submitted code/URL — please verify and try again",
                ));
            }

            // Poll / check completion from local redirect callback.
            if let Some(ex) = session.exit_outcome().await {
                self.auth_sessions.remove(&params.step_id).await;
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
                        message: Some("Signed in to Claude".into()),
                    });
                }
                let detail = session.combined_output().await;
                return Err(RpcError::internal(if detail.is_empty() {
                    format!("Claude sign-in failed (exit {:?})", ex.code)
                } else {
                    detail
                }));
            }

            return session.step().await.ok_or_else(|| {
                RpcError::internal("missing active OAuth step state")
            });
        }

        Err(RpcError::invalid_params(format!(
            "unknown step_id `{}`",
            params.step_id
        )))
    }

    async fn auth_logout(&self, params: AuthLogoutParams) -> Result<Value, RpcError> {
        let _ = fs::remove_file(api_key_file(&params.account_dir));
        self.models_cache.lock().await.remove(&params.account_dir);
        if let Some(bin) = find_bin("claude") {
            let env = claude_env(&params.account_dir);
            let _ = Command::new(bin)
                .args(["auth", "logout"])
                .envs(&env)
                .output()
                .await;
        }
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
            let mut m = QuotaMeter::new(
                "anthropic_api",
                "Anthropic API",
                QuotaKind::PayAsYouGo,
                now,
            );
            m.slot = Some("anthropic".into());
            m.unit = "usd".into();
            return Ok(LimitsGetResult {
                authenticated: true,
                plan: Some(PlanInfo {
                    tier_id: Some("api_key".into()),
                    display_name: Some("Anthropic API".into()),
                    billing_model: BillingModel::PayAsYouGo,
                    extra_usage_enabled: None,
                }),
                meters: vec![m],
                cache_ttl_secs: Some(300),
            });
        }

        let usage = query_claude_usage(&params.account_dir).await;
        let (plan, meters) = parse_claude_usage(usage.as_ref(), &now);
        Ok(LimitsGetResult {
            authenticated: true,
            plan,
            meters,
            cache_ttl_secs: Some(120),
        })
    }

    async fn models_list(&self, params: AccountDirParams) -> Result<ModelsListResult, RpcError> {
        const MODELS_TTL: Duration = Duration::from_secs(600);
        let is_api_key = read_api_key(&params.account_dir).is_some();
        let custom_hints = if is_api_key {
            vec![omni_protocol::CustomModelHint {
                prefix: String::new(),
                label: "Anthropic API model ID".into(),
                placeholder: "claude-sonnet-4-6".into(),
                slot: Some("anthropic".into()),
            }]
        } else {
            Vec::new()
        };
        if !params.force {
            let cache = self.models_cache.lock().await;
            if let Some((at, cached)) = cache.get(&params.account_dir)
                && at.elapsed() < MODELS_TTL
            {
                return Ok(ModelsListResult {
                    models: cached.clone(),
                    allows_custom_models: is_api_key,
                    custom_model_hints: custom_hints,
                    cache_ttl_secs: Some(600),
                });
            }
        }

        let discovered = query_claude_models(&params.account_dir).await;
        if !discovered.is_empty() {
            self.models_cache
                .lock()
                .await
                .insert(params.account_dir, (Instant::now(), discovered.clone()));
            Ok(ModelsListResult {
                models: discovered,
                allows_custom_models: is_api_key,
                custom_model_hints: custom_hints,
                cache_ttl_secs: Some(600),
            })
        } else {
            // A failed lookup must not make models disappear: keep the last list that worked.
            let known = self.models_cache.lock().await.get(&params.account_dir).cloned();
            Ok(ModelsListResult {
                models: known.map_or_else(fallback_claude_models, |(_, models)| models),
                allows_custom_models: is_api_key,
                custom_model_hints: custom_hints,
                cache_ttl_secs: Some(15),
            })
        }
    }

    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError> {
        let _ = find_bin("claude")
            .ok_or_else(|| RpcError::internal("`claude` CLI not found on PATH"))?;
        let env = claude_env(&params.account_dir);
        let exe = std::env::current_exe()
            .map_err(|e| RpcError::internal(e.to_string()))?
            .display()
            .to_string();

        // Look up live model metadata (cached) to resolve effort fallback and fast-mode eligibility.
        let model_meta = self
            .models_list(AccountDirParams {
                account_dir: params.account_dir.clone(),
                force: false,
            })
            .await
            .ok()
            .and_then(|res| {
                res.models
                    .into_iter()
                    .find(|m| m.id.eq_ignore_ascii_case(&params.model))
            });

        let mut resolved_effort: Option<String> = None;
        let mut disable_thinking = false;
        if let Some(req_eff) = params.effort.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            if let Some(ref meta) = model_meta
                && let Some(entry) = omni_protocol::resolve_effort_entry(&meta.effort_map, req_eff)
            {
                if entry.effective == "none" {
                    disable_thinking = true;
                } else {
                    resolved_effort = Some(entry.effective.clone());
                }
            } else if matches!(req_eff.to_lowercase().as_str(), "none" | "off") {
                disable_thinking = true;
            } else {
                resolved_effort = Some(req_eff.to_owned());
            }
        }

        let effective_fast_mode = params.fast_mode
            && model_meta
                .as_ref()
                .map(|m| m.supports_fast_mode)
                .unwrap_or(false);

        let mut args = vec![
            "--acp-bridge".into(),
            "--account-dir".into(),
            params.account_dir.clone(),
            "--omni-session-id".into(),
            params.session_id.clone(),
            "--model".into(),
            params.model.clone(),
        ];
        if let Some(effort) = &resolved_effort {
            args.push("--effort".into());
            args.push(effort.clone());
        }
        if disable_thinking {
            args.push("--disable-thinking".into());
        }
        if effective_fast_mode {
            args.push("--fast-mode".into());
        }
        let perm_policy = match params.permission_mode {
            PermissionMode::AllowAll => "allow_all",
            PermissionMode::Forward => "forward",
            PermissionMode::DenyAll => "deny_all",
        };
        args.push("--permission-policy".into());
        args.push(perm_policy.into());
        // Always pass system prompts via a private file (never raw argv text) to avoid ARG_MAX.
        if let Some(sp) = &params.system_prompt
            && !sp.text.is_empty()
        {
            let prompt_path = write_prompt_file(&params.account_dir, &params.session_id, &sp.text)?;
            args.push(match sp.mode {
                SystemPromptMode::Overwrite => "--system-prompt-file".into(),
                SystemPromptMode::Append => "--append-system-prompt-file".into(),
            });
            args.push(prompt_path.display().to_string());
        }
        if let Some(mcp_path) =
            write_mcp_config_file(&params.account_dir, &params.session_id, &params.mcp_servers)?
        {
            args.push("--mcp-config-file".into());
            args.push(mcp_path.display().to_string());
        }

        Ok(SpawnSpec {
            command: exe,
            args,
            env,
            cwd: Some(params.cwd),
            system_prompt_applied: true,
            acp_model_config_id: Some("model".into()),
            acp_model_value: Some(params.model),
            acp_effort_config_id: resolved_effort.as_ref().map(|_| "effort".into()),
            acp_effort_value: resolved_effort,
            warning: None,
        })
    }

    async fn seed_session(&self, params: SeedSessionParams) -> Result<SeedSessionResult, RpcError> {
        let native_id = params
            .native_session_id
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let path = claude_session_path(&params.account_dir, &params.cwd, &native_id);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| RpcError::internal(e.to_string()))?;
        }

        let mut parent_uuid = tail_uuid(&path);
        let mut file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(|e| RpcError::internal(e.to_string()))?;

        for entry in &params.entries {
            if entry.text.is_empty() {
                continue;
            }
            let record_uuid = uuid::Uuid::new_v4().to_string();
            let role = if entry.role == "user" {
                "user"
            } else {
                "assistant"
            };
            let record = json!({
                "type": role,
                "uuid": record_uuid,
                "parentUuid": parent_uuid,
                "sessionId": native_id,
                "cwd": params.cwd,
                "isSidechain": false,
                "userType": "external",
                "timestamp": Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
                "message": {
                    "role": role,
                    "content": entry.text,
                }
            });
            let line = serde_json::to_string(&record)
                .map_err(|e| RpcError::internal(e.to_string()))?;
            writeln!(file, "{line}").map_err(|e| RpcError::internal(e.to_string()))?;
            parent_uuid = Some(record_uuid);
        }
        let _ = file.sync_data();

        Ok(SeedSessionResult::Native {
            native_session_id: native_id,
        })
    }

    async fn discard_session(&self, params: DiscardSessionParams) -> Result<Value, RpcError> {
        discard(&params)
    }
}

/// Delete the logs of these conversations. The folder next to one stays unless it is empty: Claude
/// Code saves long tool results there, and the history that goes on may point to them.
fn discard(params: &DiscardSessionParams) -> Result<Value, RpcError> {
    let ids: Vec<_> = std::iter::once(&params.native_session_id).chain(&params.also).collect();
    for id in &ids {
        uuid::Uuid::parse_str(id).map_err(|_| RpcError::invalid_params("not a Claude Code session ID"))?;
    }
    // Each can have worked in another folder than this one.
    let own = claude_session_path(&params.account_dir, &params.cwd, "x").with_file_name("");
    let folders = fs::read_dir(Path::new(&params.account_dir).join("projects"));
    let mut folders: Vec<_> = folders.into_iter().flatten().flatten().map(|entry| entry.path()).collect();
    folders.push(own);
    let (mut gone, mut discarded) = (Vec::new(), false);
    for id in ids {
        let logs = folders.iter().map(|folder| folder.join(format!("{id}.jsonl")));
        let mut left = false;
        for log in logs.filter(|log| log.exists()) {
            let removed = fs::remove_file(&log).is_ok();
            let _ = fs::remove_dir(log.with_extension(""));
            left |= !removed;
            discarded |= removed && *id == params.native_session_id;
        }
        if !left {
            gone.push(id);
        }
    }
    Ok(json!({ "discarded": discarded, "all": gone }))
}

fn parse_minor_money(obj: &Value) -> Option<f64> {
    let minor = obj.get("amount_minor").and_then(Value::as_f64)?;
    let exp = obj.get("exponent").and_then(Value::as_i64).unwrap_or(2);
    let divisor = 10f64.powi(exp as i32);
    Some((minor / divisor * 100.0).round() / 100.0)
}

fn parse_claude_usage(usage: Option<&Value>, now: &str) -> (Option<PlanInfo>, Vec<QuotaMeter>) {
    let Some(u) = usage else {
        return (None, Vec::new());
    };
    let sub_type = u
        .get("subscription_type")
        .and_then(Value::as_str)
        .map(ToOwned::to_owned);
    let rate_limit_tier = u
        .get("rate_limit_tier")
        .and_then(Value::as_str)
        .map(|s| s.to_lowercase());
    let rl = u.get("rate_limits").unwrap_or(&Value::Null);
    let spend = rl.get("spend");
    let extra_enabled = spend
        .and_then(|s| s.get("enabled"))
        .and_then(Value::as_bool)
        .or_else(|| rl.pointer("/extra_usage/is_enabled").and_then(Value::as_bool));

    let tier_suffix = rate_limit_tier.as_deref().and_then(|r| {
        if r.contains("20x") {
            Some("20x")
        } else if r.contains("10x") {
            Some("10x")
        } else if r.contains("5x") {
            Some("5x")
        } else {
            None
        }
    });
    let tier_id = match (sub_type.as_deref(), tier_suffix) {
        (Some(sub), Some(mult)) if !sub.contains(mult) => Some(format!("{sub}_{mult}")),
        (Some(sub), _) => Some(sub.to_owned()),
        (None, Some(mult)) => Some(format!("max_{mult}")),
        (None, None) => None,
    };
    let display_name = match (sub_type.as_deref(), tier_suffix) {
        (Some("max"), Some(mult)) => Some(format!("Claude Max ({mult})")),
        (Some("pro"), _) => Some("Claude Pro".into()),
        (Some("max"), None) => Some("Claude Max".into()),
        (Some("ultra"), _) => Some("Claude Ultra".into()),
        (Some("team"), _) => Some("Claude Team".into()),
        (Some("enterprise"), _) => Some("Claude Enterprise".into()),
        (Some("free"), _) => Some("Claude Free".into()),
        (Some(other), Some(mult)) => Some(format!("Claude {other} ({mult})")),
        (Some(other), None) => Some(format!("Claude {other}")),
        (None, Some(mult)) => Some(format!("Claude Max ({mult})")),
        (None, None) => None,
    };
    let billing_model = if extra_enabled == Some(true) {
        BillingModel::HybridOverage
    } else if sub_type.as_deref() == Some("enterprise") {
        BillingModel::Enterprise
    } else if sub_type.as_deref() == Some("free") {
        BillingModel::Free
    } else {
        BillingModel::Subscription
    };
    let plan = Some(PlanInfo {
        tier_id,
        display_name,
        billing_model,
        extra_usage_enabled: extra_enabled,
    });

    // Optional surface breakdown inside the 7-day window (Claude Code / Cowork / Chats / Other).
    let weekly_breakdown: Vec<QuotaBreakdownRow> = rl
        .pointer("/seven_day_breakdown/rows")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(|r| {
                    let pct = r.get("percent").and_then(Value::as_f64)?;
                    if pct <= 0.0 {
                        return None;
                    }
                    Some(QuotaBreakdownRow {
                        key: r.get("key").and_then(Value::as_str).unwrap_or("other").into(),
                        label: r
                            .get("display_name")
                            .and_then(Value::as_str)
                            .unwrap_or("Other")
                            .into(),
                        percent: pct,
                        percent_of_limit: r.get("percent_of_limit").and_then(Value::as_f64),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let mut meters = Vec::new();

    // Prefer Anthropic's own normalized `rate_limits.limits[]` array — it accurately reflects
    // accounts with or without a 5h limit plus any model-scoped weekly buckets (e.g. Fable/Opus/Sonnet).
    if let Some(limits_arr) = rl.get("limits").and_then(Value::as_array)
        && !limits_arr.is_empty()
    {
        for (idx, item) in limits_arr.iter().enumerate() {
            let kind_str = item.get("kind").and_then(Value::as_str).unwrap_or("limit");
            let group_str = item.get("group").and_then(Value::as_str).unwrap_or("");
            let Some(pct) = item.get("percent").and_then(Value::as_f64) else {
                continue;
            };
            let used = ((pct / 100.0).clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0;
            let remaining = ((1.0 - used) * 10_000.0).round() / 10_000.0;
            let reset_at = item
                .get("resets_at")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty() && !s.starts_with("1970-01-01"))
                .map(ToOwned::to_owned);
            let is_active = item.get("is_active").and_then(Value::as_bool);

            let model_name = item
                .pointer("/scope/model/display_name")
                .and_then(Value::as_str)
                .or_else(|| item.pointer("/scope/model/id").and_then(Value::as_str));
            let surface_name = item
                .pointer("/scope/surface/display_name")
                .and_then(Value::as_str)
                .or_else(|| item.pointer("/scope/surface").and_then(Value::as_str));

            let (id, label, window_secs, scope) = match kind_str {
                "session" => (
                    "5h".to_owned(),
                    "5-hour window".to_owned(),
                    Some(18_000),
                    QuotaScope::Account,
                ),
                "weekly_all" => (
                    "7d".to_owned(),
                    "7-day window".to_owned(),
                    Some(604_800),
                    QuotaScope::Account,
                ),
                "weekly_scoped" => {
                    if let Some(model) = model_name {
                        (
                            format!("7d_model_{}", sanitize_filename(&model.to_lowercase())),
                            format!("{model} (7-day window)"),
                            Some(604_800),
                            QuotaScope::Model {
                                model: model.to_owned(),
                            },
                        )
                    } else if let Some(surface) = surface_name {
                        (
                            format!("7d_surface_{}", sanitize_filename(&surface.to_lowercase())),
                            format!("{surface} (7-day window)"),
                            Some(604_800),
                            QuotaScope::Surface {
                                surface: surface.to_owned(),
                            },
                        )
                    } else {
                        (
                            format!("weekly_scoped_{idx}"),
                            "Scoped 7-day window".to_owned(),
                            Some(604_800),
                            QuotaScope::Account,
                        )
                    }
                }
                other => {
                    let secs = match group_str {
                        "session" => Some(18_000),
                        "weekly" => Some(604_800),
                        _ => None,
                    };
                    (
                        format!("{other}_{idx}"),
                        other.replace('_', " "),
                        secs,
                        QuotaScope::Account,
                    )
                }
            };

            let state = if used >= 0.9999 {
                MeterState::Exhausted
            } else if is_active == Some(false) && used <= 0.0001 {
                MeterState::Idle
            } else {
                MeterState::Active
            };

            let mut m = QuotaMeter::new(id, label, QuotaKind::RollingWindow, now);
            m.slot = Some("anthropic".into());
            m.scope = scope;
            m.state = state;
            m.window_secs = window_secs;
            m.used = Some(used);
            m.limit = Some(1.0);
            m.remaining = Some(remaining);
            m.used_ratio = Some(used);
            m.reset_at = reset_at;
            if kind_str == "weekly_all" {
                m.breakdown = weekly_breakdown.clone();
            }
            meters.push(m);
        }
    } else {
        // Fallback for older Claude builds without `rate_limits.limits[]`: emit ONLY non-null windows.
        for (raw_key, id, label, secs, scope) in [
            ("five_hour", "5h", "5-hour window", 18_000u64, QuotaScope::Account),
            ("seven_day", "7d", "7-day window", 604_800u64, QuotaScope::Account),
            (
                "seven_day_sonnet",
                "7d_sonnet",
                "Sonnet (7-day window)",
                604_800u64,
                QuotaScope::Model {
                    model: "Sonnet".into(),
                },
            ),
            (
                "seven_day_opus",
                "7d_opus",
                "Opus (7-day window)",
                604_800u64,
                QuotaScope::Model {
                    model: "Opus".into(),
                },
            ),
        ] {
            let Some(entry) = rl.get(raw_key).filter(|v| v.is_object()) else {
                continue;
            };
            let Some(pct) = entry.get("utilization").and_then(Value::as_f64) else {
                continue;
            };
            let used = ((pct / 100.0).clamp(0.0, 1.0) * 10_000.0).round() / 10_000.0;
            let reset_at = entry
                .get("resets_at")
                .and_then(Value::as_str)
                .filter(|s| !s.is_empty() && !s.starts_with("1970-01-01"))
                .map(ToOwned::to_owned);
            let mut m = QuotaMeter::new(id, label, QuotaKind::RollingWindow, now);
            m.slot = Some("anthropic".into());
            m.scope = scope;
            m.state = if used >= 0.9999 {
                MeterState::Exhausted
            } else {
                MeterState::Active
            };
            m.window_secs = Some(secs);
            m.used = Some(used);
            m.limit = Some(1.0);
            m.remaining = Some(((1.0 - used) * 10_000.0).round() / 10_000.0);
            m.used_ratio = Some(used);
            m.reset_at = reset_at;
            if id == "7d" {
                m.breakdown = weekly_breakdown.clone();
            }
            meters.push(m);
        }
    }

    // Usage Credits / Extra Usage overage cap (only shown when enabled, used > 0, or configured with a cap/reason).
    if let Some(sp) = spend
        && sp.is_object()
    {
        let enabled = sp.get("enabled").and_then(Value::as_bool).unwrap_or(false);
        let used = sp.get("used").and_then(parse_minor_money);
        let limit = sp
            .get("limit")
            .and_then(parse_minor_money)
            .or_else(|| sp.pointer("/cap/money").and_then(parse_minor_money))
            .or_else(|| sp.pointer("/cap/credits").and_then(parse_minor_money));
        let disabled_reason = sp
            .get("disabled_reason")
            .and_then(Value::as_str)
            .map(ToOwned::to_owned);

        if enabled || limit.is_some() || used.unwrap_or(0.0) > 0.0 || disabled_reason.is_some() {
            let mut m = QuotaMeter::new(
                "extra_usage",
                "Usage Credits (Overage)",
                QuotaKind::SpendCap,
                now,
            );
            m.slot = Some("anthropic".into());
            m.is_overage = true;
            m.unit = "usd".into();
            m.used = used;
            m.limit = limit;
            m.remaining = match (used, limit) {
                (Some(u), Some(l)) => Some(((l - u).max(0.0) * 100.0).round() / 100.0),
                _ => None,
            };
            m.used_ratio = match (used, limit) {
                (Some(u), Some(l)) if l > 0.0 => Some((u / l).clamp(0.0, 1.0)),
                _ => None,
            };
            m.state = if !enabled {
                MeterState::Disabled
            } else if m.used_ratio.is_some_and(|r| r >= 1.0) {
                MeterState::Exhausted
            } else {
                MeterState::Active
            };
            m.status_reason = disabled_reason;
            meters.push(m);
        }
    }

    (plan, meters)
}

async fn query_claude_usage(account_dir: &str) -> Option<Value> {
    let bin = find_bin("claude")?;
    let env = claude_env(account_dir);
    let mut child = Command::new(bin)
        .args([
            "-p",
            "--output-format",
            "stream-json",
            "--input-format",
            "stream-json",
            "--verbose",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--disable-slash-commands",
            "--no-chrome",
        ])
        .envs(&env)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .ok()?;
    let mut stdin = child.stdin.take()?;
    let stdout = child.stdout.take()?;

    let req = json!({
        "type": "control_request",
        "request_id": "omni_usage",
        "request": { "subtype": "get_usage" }
    });
    let mut line = serde_json::to_string(&req).ok()?;
    line.push('\n');
    stdin.write_all(line.as_bytes()).await.ok()?;
    stdin.flush().await.ok()?;

    let mut lines = BufReader::new(stdout).lines();
    let res = tokio::time::timeout(Duration::from_secs(20), async {
        while let Ok(Some(l)) = lines.next_line().await {
            if let Ok(v) = serde_json::from_str::<Value>(&l)
                && v.get("type").and_then(Value::as_str) == Some("control_response")
                && v.pointer("/response/request_id").and_then(Value::as_str) == Some("omni_usage")
                && v.pointer("/response/subtype").and_then(Value::as_str) == Some("success")
            {
                return v.pointer("/response/response").cloned();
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

fn fallback_claude_models() -> Vec<ModelDescriptor> {
    let full = ["low", "medium", "high", "xhigh", "max"];
    vec![
        ModelDescriptor {
            id: "opus".into(),
            name: "Claude Opus (Latest)".into(),
            slot: Some("anthropic".into()),
            efforts: full.iter().map(|&s| s.into()).collect(),
            effort_map: omni_protocol::build_effort_map(&full, false, None, None, None),
            supports_vision: true,
            supports_thinking: true,
            supports_fast_mode: true,
            fast_mode_note: Some("~2.5× faster · higher cost".into()),
        },
        ModelDescriptor {
            id: "sonnet".into(),
            name: "Claude Sonnet (Latest)".into(),
            slot: Some("anthropic".into()),
            efforts: full.iter().map(|&s| s.into()).collect(),
            effort_map: omni_protocol::build_effort_map(&full, false, None, None, None),
            supports_vision: true,
            supports_thinking: true,
            supports_fast_mode: false,
            fast_mode_note: None,
        },
        ModelDescriptor {
            id: "haiku".into(),
            name: "Claude Haiku (Latest)".into(),
            slot: Some("anthropic".into()),
            efforts: full.iter().map(|&s| s.into()).collect(),
            effort_map: omni_protocol::build_effort_map(&full, false, None, None, None),
            supports_vision: true,
            supports_thinking: true,
            supports_fast_mode: false,
            fast_mode_note: None,
        },
    ]
}

async fn query_claude_models(account_dir: &str) -> Vec<ModelDescriptor> {
    let Some(bin) = find_bin("claude") else {
        return Vec::new();
    };
    let env = claude_env(account_dir);
    let Ok(mut child) = Command::new(bin)
        .args([
            "-p",
            "--output-format",
            "stream-json",
            "--input-format",
            "stream-json",
            "--verbose",
            "--strict-mcp-config",
            "--setting-sources",
            "",
            "--disable-slash-commands",
            "--no-chrome",
        ])
        .envs(&env)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .kill_on_drop(true)
        .spawn()
    else {
        return Vec::new();
    };
    let (Some(mut stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
        let _ = child.start_kill();
        return Vec::new();
    };

    let req = json!({
        "type": "control_request",
        "request_id": "omni_models_init",
        "request": { "subtype": "initialize" }
    });
    let Ok(mut line) = serde_json::to_string(&req) else {
        let _ = child.start_kill();
        return Vec::new();
    };
    line.push('\n');
    if stdin.write_all(line.as_bytes()).await.is_err() || stdin.flush().await.is_err() {
        let _ = child.start_kill();
        return Vec::new();
    }

    let mut lines = BufReader::new(stdout).lines();
    let raw_models = tokio::time::timeout(Duration::from_secs(15), async {
        while let Ok(Some(l)) = lines.next_line().await {
            if let Ok(v) = serde_json::from_str::<Value>(&l)
                && v.get("type").and_then(Value::as_str) == Some("control_response")
                && v.pointer("/response/request_id").and_then(Value::as_str)
                    == Some("omni_models_init")
                && v.pointer("/response/subtype").and_then(Value::as_str) == Some("success")
            {
                return v.pointer("/response/response/models").cloned();
            }
        }
        None
    })
    .await
    .ok()
    .flatten();

    let _ = child.start_kill();

    let Some(arr) = raw_models.and_then(|v| v.as_array().cloned()) else {
        return Vec::new();
    };

    let mut seen = std::collections::HashSet::new();
    let mut out = Vec::new();
    for item in arr {
        let Some(id) = item.get("value").and_then(Value::as_str) else {
            continue;
        };
        let id = id.trim();
        if id.is_empty() || id == "default" || !seen.insert(id.to_owned()) {
            continue;
        }
        let raw_name = item
            .get("displayName")
            .and_then(Value::as_str)
            .unwrap_or(id)
            .trim();
        let name = if raw_name.to_lowercase().starts_with("claude") {
            raw_name.to_owned()
        } else {
            format!("Claude {raw_name}")
        };
        let efforts: Vec<String> = item
            .get("supportedEffortLevels")
            .and_then(Value::as_array)
            .map(|levels| {
                levels
                    .iter()
                    .filter_map(Value::as_str)
                    .map(ToOwned::to_owned)
                    .collect()
            })
            .unwrap_or_default();
        let supports_thinking = item
            .get("supportsAdaptiveThinking")
            .and_then(Value::as_bool)
            .unwrap_or(!efforts.is_empty());
        let supports_thinking_off = item
            .get("supportsThinkingOff")
            .and_then(Value::as_bool)
            .unwrap_or(!supports_thinking);
        let supports_fast_mode = item
            .get("supportsFastMode")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        let eff_refs: Vec<&str> = efforts.iter().map(String::as_str).collect();
        let effort_map = omni_protocol::build_effort_map(
            &eff_refs,
            supports_thinking_off,
            None,
            None,
            None,
        );

        out.push(ModelDescriptor {
            id: id.to_owned(),
            name,
            slot: Some("anthropic".into()),
            efforts,
            effort_map,
            supports_vision: true,
            supports_thinking,
            supports_fast_mode,
            fast_mode_note: supports_fast_mode
                .then(|| "~2.5× faster · higher cost (uses overage / fast rate)".into()),
        });
    }
    out
}

// ---- Bare-bones ACP v1 Bridge over `claude -p --output-format stream-json --input-format stream-json` ----

struct ClaudeBridge {
    account_dir: String,
    omni_session_id: String,
    model: String,
    effort: Option<String>,
    disable_thinking: bool,
    fast_mode: bool,
    permission_policy: String,
    /// `(is_overwrite, prompt_file_path)` — always file-backed, never CLI argv text.
    system_prompt_file: Option<(bool, PathBuf)>,
    mcp_config_file: Option<PathBuf>,
    claude_stdin: Option<Arc<Mutex<ChildStdin>>>,
    session_id: Option<String>,
    turn_done_tx: Arc<Mutex<Option<oneshot::Sender<Result<SessionPromptResult, RpcError>>>>>,
    /// Why the current Claude process ended, once it has. It may end before the first prompt.
    ended: Arc<Mutex<Option<RpcError>>>,
    pending_client_reqs: Arc<Mutex<HashMap<i64, oneshot::Sender<Result<Value, RpcError>>>>>,
    next_client_req_id: Arc<AtomicI64>,
    out_tx: mpsc::UnboundedSender<String>,
}

fn flag_val(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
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

    let sp_file = flag_val(args, "--system-prompt-file")
        .map(|p| (true, PathBuf::from(p)))
        .or_else(|| {
            flag_val(args, "--append-system-prompt-file").map(|p| (false, PathBuf::from(p)))
        });

    let perm_policy = flag_val(args, "--permission-policy").unwrap_or_else(|| {
        if args.iter().any(|a| a == "--allow-all") {
            "allow_all".into()
        } else {
            "forward".into()
        }
    });

    let bridge = Arc::new(Mutex::new(ClaudeBridge {
        account_dir: flag_val(args, "--account-dir").unwrap_or_else(|| ".".into()),
        omni_session_id: flag_val(args, "--omni-session-id")
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string()),
        model: flag_val(args, "--model").unwrap_or_else(|| "sonnet".into()),
        effort: flag_val(args, "--effort"),
        disable_thinking: args.iter().any(|a| a == "--disable-thinking"),
        fast_mode: args.iter().any(|a| a == "--fast-mode"),
        permission_policy: perm_policy,
        system_prompt_file: sp_file,
        mcp_config_file: flag_val(args, "--mcp-config-file").map(PathBuf::from),
        claude_stdin: None,
        session_id: None,
        turn_done_tx: Arc::new(Mutex::new(None)),
        ended: Arc::new(Mutex::new(None)),
        pending_client_reqs: Arc::new(Mutex::new(HashMap::new())),
        next_client_req_id: Arc::new(AtomicI64::new(10_000)),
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
                let stdin_opt = bridge.lock().await.claude_stdin.clone();
                if let Some(stdin) = stdin_opt {
                    let ctrl = json!({
                        "type": "control_request",
                        "request_id": uuid::Uuid::new_v4().to_string(),
                        "request": { "subtype": "interrupt" }
                    });
                    if let Ok(mut s) = serde_json::to_string(&ctrl) {
                        s.push('\n');
                        let mut w = stdin.lock().await;
                        let _ = w.write_all(s.as_bytes()).await;
                        let _ = w.flush().await;
                    }
                }
            }
            Ok(RpcMessage::Response(resp)) => {
                if let RpcId::Number(id) = resp.id {
                    let map = bridge.lock().await.pending_client_reqs.clone();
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
                let b = Arc::clone(&bridge);
                let tx = out_tx.clone();
                tokio::spawn(async move {
                    let resp = handle_bridge_req(req, b).await;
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

/// Claude Code could not resume because it has no such conversation. Omni rebuilds it on
/// `NOT_FOUND`, so say it that way.
fn turn_error(result: Option<&Value>, message: String) -> RpcError {
    let reason = result.and_then(|r| r.get("startup_failure_reason")).and_then(Value::as_str);
    if reason == Some("resume_target_not_found")
        || message.contains("No conversation found with session ID")
    {
        RpcError::new(RpcError::NOT_FOUND, message)
    } else {
        RpcError::internal(message)
    }
}

async fn spawn_claude_proc(
    bridge: &mut ClaudeBridge,
    cwd: &str,
    resume_id: Option<&str>,
) -> Result<String, RpcError> {
    let bin = find_bin("claude").ok_or_else(|| RpcError::internal("claude binary not found"))?;
    let mut cmd = Command::new(bin);
    // Bare-bones flags: no ambient MCP, no user/project settings/hooks/plugins/CLAUDE.md,
    // no slash commands/skills, no built-in subagents, no Chrome integration.
    cmd.args([
        "-p",
        "--output-format",
        "stream-json",
        "--input-format",
        "stream-json",
        "--include-partial-messages",
        "--verbose",
        "--strict-mcp-config",
        "--setting-sources",
        "",
        "--disable-slash-commands",
        "--disallowedTools",
        "Agent(*)",
        "--no-chrome",
        "--model",
        &bridge.model,
    ])
    .current_dir(cwd)
    .envs(claude_env(&bridge.account_dir))
    .stdin(std::process::Stdio::piped())
    .stdout(std::process::Stdio::piped())
    .stderr(std::process::Stdio::piped())
    .kill_on_drop(true);

    match bridge.permission_policy.as_str() {
        "allow_all" => {
            cmd.arg("--dangerously-skip-permissions");
        }
        "deny_all" => {
            cmd.args(["--permission-mode", "dontAsk", "--permission-prompts", "none"]);
        }
        _ => {
            // `forward`: force manual prompts delegated over stdio `control_request(can_use_tool)`
            cmd.args([
                "--permission-mode",
                "manual",
                "--permission-prompts",
                "host",
                "--permission-prompt-tool",
                "stdio",
            ]);
        }
    }
    if let Some(effort) = &bridge.effort {
        cmd.args(["--effort", effort]);
    }
    // Apply per-session fastMode and/or disabled-thinking via inline `--settings` JSON.
    let mut settings_obj = Map::new();
    if bridge.fast_mode {
        settings_obj.insert("fastMode".into(), Value::Bool(true));
    }
    if bridge.disable_thinking {
        settings_obj.insert("alwaysThinkingEnabled".into(), Value::Bool(false));
        cmd.env("MAX_THINKING_TOKENS", "0");
    }
    if !settings_obj.is_empty()
        && let Ok(settings_json) = serde_json::to_string(&Value::Object(settings_obj))
    {
        cmd.args(["--settings", &settings_json]);
    }
    if let Some(mcp_path) = &bridge.mcp_config_file {
        cmd.arg("--mcp-config").arg(mcp_path);
    }
    if let Some((overwrite, path)) = &bridge.system_prompt_file {
        cmd.arg(if *overwrite {
            "--system-prompt-file"
        } else {
            "--append-system-prompt-file"
        })
        .arg(path);
    }
    let sid = if let Some(r) = resume_id {
        cmd.args(["--resume", r]);
        r.to_owned()
    } else {
        let new_id = uuid::Uuid::new_v4().to_string();
        cmd.args(["--session-id", &new_id]);
        new_id
    };

    let mut child = cmd.spawn().map_err(|e| RpcError::internal(e.to_string()))?;
    let stdin = Arc::new(Mutex::new(
        child.stdin.take().ok_or_else(|| RpcError::internal("no stdin"))?,
    ));
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| RpcError::internal("no stdout"))?;
    let stderr = child.stderr.take();

    let stderr_tail: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    if let Some(stderr) = stderr {
        let tail = Arc::clone(&stderr_tail);
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(l)) = lines.next_line().await {
                let t = l.trim();
                if !t.is_empty() {
                    eprintln!("[claude] {t}");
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

    bridge.claude_stdin = Some(Arc::clone(&stdin));
    bridge.session_id = Some(sid.clone());
    bridge.ended = Arc::new(Mutex::new(None));

    let ended = Arc::clone(&bridge.ended);
    let out_tx = bridge.out_tx.clone();
    let done_tx = Arc::clone(&bridge.turn_done_tx);
    let pending_reqs = Arc::clone(&bridge.pending_client_reqs);
    let next_req_id = Arc::clone(&bridge.next_client_req_id);
    let claude_in_for_perm = Arc::clone(&stdin);
    let sid_clone = sid.clone();

    tokio::spawn(async move {
        let _child = child;
        let mut lines = BufReader::new(stdout).lines();
        let mut streamed_text_in_msg = false;
        let mut streamed_thought_in_msg = false;
        let mut synthetic_error: Option<String> = None;
        let mut startup_error: Option<RpcError> = None;

        while let Ok(Some(line)) = lines.next_line().await {
            let Ok(v) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            let kind = v.get("type").and_then(Value::as_str).unwrap_or("");
            match kind {
                "stream_event" => {
                    if let Some(ev) = v.get("event") {
                        let ev_type = ev.get("type").and_then(Value::as_str).unwrap_or("");
                        match ev_type {
                            "message_start" => {
                                streamed_text_in_msg = false;
                                streamed_thought_in_msg = false;
                                synthetic_error = None;
                            }
                            "content_block_delta" => {
                                if let Some(delta) = ev.get("delta") {
                                    match delta.get("type").and_then(Value::as_str).unwrap_or("") {
                                        "text_delta" => {
                                            if let Some(t) = delta.get("text").and_then(Value::as_str)
                                                && !t.is_empty()
                                            {
                                                streamed_text_in_msg = true;
                                                emit_acp_update(
                                                    &out_tx,
                                                    &sid_clone,
                                                    AcpSessionUpdate::AgentMessageChunk {
                                                        content: AcpContentBlock::Text {
                                                            text: t.to_owned(),
                                                        },
                                                    },
                                                );
                                            }
                                        }
                                        "thinking_delta" => {
                                            if let Some(t) =
                                                delta.get("thinking").and_then(Value::as_str)
                                            {
                                                streamed_thought_in_msg = true;
                                                emit_acp_update(
                                                    &out_tx,
                                                    &sid_clone,
                                                    AcpSessionUpdate::AgentThoughtChunk {
                                                        content: AcpContentBlock::Text {
                                                            text: t.to_owned(),
                                                        },
                                                    },
                                                );
                                            }
                                        }
                                        _ => {}
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                }
                "control_request" => {
                    // Forward Claude's `can_use_tool` permission requests over ACP `session/request_permission`.
                    if v.pointer("/request/subtype").and_then(Value::as_str) == Some("can_use_tool")
                        && let Some(req_id) = v.get("request_id").and_then(Value::as_str)
                    {
                        let req_id_owned = req_id.to_owned();
                        let tool_name = v
                            .pointer("/request/tool_name")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_owned();
                        let tool_input = v
                            .pointer("/request/input")
                            .cloned()
                            .unwrap_or_else(|| json!({}));
                        let out_perm = out_tx.clone();
                        let pend_perm = Arc::clone(&pending_reqs);
                        let next_id_perm = Arc::clone(&next_req_id);
                        let stdin_perm = Arc::clone(&claude_in_for_perm);
                        let sid_perm = sid_clone.clone();
                        tokio::spawn(async move {
                            let acp_id = next_id_perm.fetch_add(1, Ordering::Relaxed);
                            let (tx, rx) = oneshot::channel();
                            pend_perm.lock().await.insert(acp_id, tx);
                            let perm_params = RequestPermissionParams {
                                session_id: sid_perm,
                                tool_call: json!({
                                    "toolCallId": req_id_owned,
                                    "title": tool_name,
                                    "rawInput": tool_input,
                                }),
                                options: vec![
                                    PermissionOption {
                                        option_id: "allow_once".into(),
                                        name: "Allow once".into(),
                                        kind: "allow_once".into(),
                                    },
                                    PermissionOption {
                                        option_id: "allow_always".into(),
                                        name: "Allow always".into(),
                                        kind: "allow_always".into(),
                                    },
                                    PermissionOption {
                                        option_id: "reject_once".into(),
                                        name: "Deny".into(),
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
                            let allowed = match tokio::time::timeout(Duration::from_secs(120), rx).await {
                                Ok(Ok(Ok(val))) => serde_json::from_value::<RequestPermissionResult>(val)
                                    .ok()
                                    .is_some_and(|r| matches!(
                                        r.outcome,
                                        PermissionOutcome::Selected { ref option_id }
                                            if option_id.starts_with("allow")
                                    )),
                                _ => {
                                    pend_perm.lock().await.remove(&acp_id);
                                    false
                                }
                            };
                            let decision = if allowed {
                                json!({ "behavior": "allow", "updatedInput": tool_input })
                            } else {
                                json!({ "behavior": "deny", "message": "Denied by user via Omni ACP" })
                            };
                            let ctrl_resp = json!({
                                "type": "control_response",
                                "response": {
                                    "subtype": "success",
                                    "request_id": req_id_owned,
                                    "response": decision
                                }
                            });
                            if let Ok(mut encoded) = serde_json::to_string(&ctrl_resp) {
                                encoded.push('\n');
                                let mut w = stdin_perm.lock().await;
                                let _ = w.write_all(encoded.as_bytes()).await;
                                let _ = w.flush().await;
                            }
                        });
                    }
                }
                "assistant" => {
                    let is_synthetic_err = v.pointer("/message/model").and_then(Value::as_str)
                        == Some("<synthetic>")
                        || v.get("isApiErrorMessage").and_then(Value::as_bool) == Some(true)
                        || v.get("error").is_some_and(|e| !e.is_null());
                    if is_synthetic_err {
                        if let Some(blocks) =
                            v.pointer("/message/content").and_then(Value::as_array)
                        {
                            let msg_txt: String = blocks
                                .iter()
                                .filter_map(|b| b.get("text").and_then(Value::as_str))
                                .collect::<Vec<_>>()
                                .join(" ");
                            if !msg_txt.trim().is_empty() {
                                synthetic_error = Some(msg_txt.trim().to_owned());
                            }
                        }
                        streamed_text_in_msg = false;
                        streamed_thought_in_msg = false;
                        continue;
                    }
                    if let Some(blocks) = v.pointer("/message/content").and_then(Value::as_array) {
                        for block in blocks {
                            match block.get("type").and_then(Value::as_str).unwrap_or("") {
                                "text" if !streamed_text_in_msg => {
                                    if let Some(text) = block.get("text").and_then(Value::as_str) {
                                        emit_acp_update(
                                            &out_tx,
                                            &sid_clone,
                                            AcpSessionUpdate::AgentMessageChunk {
                                                content: AcpContentBlock::Text {
                                                    text: text.to_owned(),
                                                },
                                            },
                                        );
                                    }
                                }
                                "thinking" if !streamed_thought_in_msg => {
                                    let txt = block
                                        .get("thinking")
                                        .and_then(Value::as_str)
                                        .unwrap_or("");
                                    emit_acp_update(
                                        &out_tx,
                                        &sid_clone,
                                        AcpSessionUpdate::AgentThoughtChunk {
                                            content: AcpContentBlock::Text {
                                                text: txt.to_owned(),
                                            },
                                        },
                                    );
                                }
                                "tool_use" => {
                                    let call_id = block
                                        .get("id")
                                        .and_then(Value::as_str)
                                        .unwrap_or("tool")
                                        .to_owned();
                                    let name = block
                                        .get("name")
                                        .and_then(Value::as_str)
                                        .unwrap_or("tool")
                                        .to_owned();
                                    let input = block.get("input").cloned().unwrap_or(Value::Null);
                                    emit_acp_update(
                                        &out_tx,
                                        &sid_clone,
                                        AcpSessionUpdate::ToolCall {
                                            tool_call_id: call_id,
                                            title: name,
                                            kind: ToolKind::Other,
                                            status: ToolStatus::InProgress,
                                            raw_input: input,
                                            locations: vec![],
                                            content: vec![],
                                        },
                                    );
                                }
                                _ => {}
                            }
                        }
                    }
                    streamed_text_in_msg = false;
                    streamed_thought_in_msg = false;
                }
                "user" => {
                    if let Some(blocks) = v.pointer("/message/content").and_then(Value::as_array) {
                        for block in blocks {
                            if block.get("type").and_then(Value::as_str) == Some("tool_result") {
                                let call_id = block
                                    .get("tool_use_id")
                                    .and_then(Value::as_str)
                                    .unwrap_or("tool")
                                    .to_owned();
                                let is_err = block
                                    .get("is_error")
                                    .and_then(Value::as_bool)
                                    .unwrap_or(false);
                                let raw_output = block.get("content").cloned();
                                emit_acp_update(
                                    &out_tx,
                                    &sid_clone,
                                    AcpSessionUpdate::ToolCallUpdate {
                                        tool_call_id: call_id,
                                        title: None,
                                        kind: None,
                                        status: Some(if is_err {
                                            ToolStatus::Failed
                                        } else {
                                            ToolStatus::Completed
                                        }),
                                        raw_input: None,
                                        raw_output,
                                        locations: None,
                                        content: None,
                                    },
                                );
                            }
                        }
                    }
                }
                "result" => {
                    let is_err = v.get("is_error").and_then(Value::as_bool).unwrap_or(false);
                    let subtype = v.get("subtype").and_then(Value::as_str).unwrap_or("");
                    let usage = v.get("usage").map(|u| TurnUsage {
                        input_tokens: u.get("input_tokens").and_then(Value::as_u64),
                        output_tokens: u.get("output_tokens").and_then(Value::as_u64),
                        cached_input_tokens: u
                            .get("cache_read_input_tokens")
                            .and_then(Value::as_u64),
                        context_used: None,
                        context_size: None,
                    });
                    let synth_err = synthetic_error.take();
                    if v.get("startup_failure_reason").is_some_and(|r| !r.is_null()) {
                        // Claude is about to exit, maybe before any prompt was sent to it.
                        let errors = v.get("errors").and_then(Value::as_array);
                        let message = errors
                            .and_then(|e| e.iter().find_map(Value::as_str))
                            .unwrap_or("claude could not start");
                        startup_error = Some(turn_error(Some(&v), message.to_owned()));
                        continue;
                    }
                    if let Some(tx) = done_tx.lock().await.take() {
                        if (is_err || synth_err.is_some()) && subtype != "interrupted" {
                            let err_msg = v
                                .get("result")
                                .and_then(Value::as_str)
                                .map(ToOwned::to_owned)
                                .filter(|s| !s.is_empty())
                                .or(synth_err)
                                .or_else(|| {
                                    v.get("errors").and_then(Value::as_array).map(|arr| {
                                        arr.iter()
                                            .filter_map(Value::as_str)
                                            .collect::<Vec<_>>()
                                            .join("; ")
                                    })
                                })
                                .filter(|s| !s.is_empty())
                                .unwrap_or_else(|| "claude turn failed".into());
                            let _ = tx.send(Err(turn_error(Some(&v), err_msg)));
                        } else {
                            let _ = tx.send(Ok(SessionPromptResult {
                                stop_reason: if subtype == "interrupted" || is_err {
                                    "cancelled"
                                } else {
                                    "end_turn"
                                }
                                .into(),
                                usage,
                                meta: None,
                            }));
                        }
                    }
                }
                _ => {}
            }
        }
        let error = match startup_error {
            Some(error) => error,
            None => {
                let detail = stderr_tail.lock().await.join(" | ");
                let message = if detail.is_empty() {
                    "claude exited unexpectedly".to_owned()
                } else {
                    format!("claude exited: {detail}")
                };
                turn_error(None, message)
            }
        };
        // Set this before looking for a waiting prompt. A prompt does the reverse, so one of the
        // two always notices the other.
        *ended.lock().await = Some(error.clone());
        if let Some(tx) = done_tx.lock().await.take() {
            let _ = tx.send(Err(error));
        }
    });

    Ok(sid)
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

async fn handle_bridge_req(req: RpcRequest, bridge: Arc<Mutex<ClaudeBridge>>) -> RpcResponse {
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
                    name: "omni-claude-acp-bridge".into(),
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
            let mut b = bridge.lock().await;
            if let Some(sp) = p.system_prompt {
                let cfg = sp.into_config();
                if !cfg.text.is_empty() {
                    match write_prompt_file(&b.account_dir, &b.omni_session_id, &cfg.text) {
                        Ok(path) => {
                            b.system_prompt_file =
                                Some((cfg.mode == SystemPromptMode::Overwrite, path));
                        }
                        Err(err) => return RpcResponse::err(req.id, err),
                    }
                }
            }
            if !p.mcp_servers.is_empty() {
                match write_mcp_config_file(&b.account_dir, &b.omni_session_id, &p.mcp_servers) {
                    Ok(opt) => b.mcp_config_file = opt,
                    Err(err) => return RpcResponse::err(req.id, err),
                }
            }
            match spawn_claude_proc(&mut b, &p.cwd, None).await {
                Ok(sid) => RpcResponse::ok(
                    req.id,
                    serde_json::to_value(SessionNewResult {
                        session_id: sid,
                        config_options: vec![],
                        meta: None,
                    })
                    .unwrap(),
                ),
                Err(err) => RpcResponse::err(req.id, err),
            }
        }

        acp_method::SESSION_LOAD => {
            let p: SessionLoadParams = match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                Ok(p) => p,
                Err(e) => return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string())),
            };
            let mut b = bridge.lock().await;
            if !p.mcp_servers.is_empty() {
                match write_mcp_config_file(&b.account_dir, &b.omni_session_id, &p.mcp_servers) {
                    Ok(opt) => b.mcp_config_file = opt,
                    Err(err) => return RpcResponse::err(req.id, err),
                }
            }
            match spawn_claude_proc(&mut b, &p.cwd, Some(&p.session_id)).await {
                Ok(_) => RpcResponse::ok(
                    req.id,
                    serde_json::to_value(SessionLoadResult {
                        config_options: vec![],
                        meta: None,
                    })
                    .unwrap(),
                ),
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
            let mut b = bridge.lock().await;
            let ctrl = match p.config_id.as_str() {
                "model" => {
                    b.model = p.value.clone();
                    Some(json!({
                        "type": "control_request",
                        "request_id": uuid::Uuid::new_v4().to_string(),
                        "request": { "subtype": "set_model", "model": p.value }
                    }))
                }
                "effort" => {
                    return RpcResponse::err(
                        req.id,
                        RpcError::invalid_params("claude effort change requires harness respawn"),
                    );
                }
                _ => None,
            };
            if let (Some(ctrl), Some(stdin)) = (ctrl, b.claude_stdin.clone())
                && let Ok(mut s) = serde_json::to_string(&ctrl)
            {
                s.push('\n');
                let mut w = stdin.lock().await;
                let _ = w.write_all(s.as_bytes()).await;
                let _ = w.flush().await;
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
            let text: String = p
                .prompt
                .iter()
                .filter_map(|b| match b {
                    AcpContentBlock::Text { text } => Some(text.as_str()),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("\n");

            let (stdin, done_slot, ended) = {
                let b = bridge.lock().await;
                (b.claude_stdin.clone(), Arc::clone(&b.turn_done_tx), Arc::clone(&b.ended))
            };
            let Some(stdin) = stdin else {
                return RpcResponse::err(req.id, RpcError::internal("claude process not started"));
            };
            let (tx, rx) = oneshot::channel();
            *done_slot.lock().await = Some(tx);
            if let Some(error) = ended.lock().await.clone() {
                done_slot.lock().await.take();
                return RpcResponse::err(req.id, error);
            }

            let msg = json!({
                "type": "user",
                "message": { "role": "user", "content": text }
            });
            let mut line = serde_json::to_string(&msg).unwrap();
            line.push('\n');
            let written = {
                let mut w = stdin.lock().await;
                w.write_all(line.as_bytes()).await.is_ok() && w.flush().await.is_ok()
            };
            // When Claude is gone, the reader is about to say why.
            let wait = if written { Duration::MAX } else { Duration::from_secs(5) };
            match tokio::time::timeout(wait, rx).await {
                Err(_) => RpcResponse::err(req.id, RpcError::internal("claude stdin closed")),
                Ok(Ok(Ok(res))) => RpcResponse::ok(req.id, serde_json::to_value(res).unwrap()),
                Ok(Ok(Err(err))) => RpcResponse::err(req.id, err),
                Ok(Err(_)) => RpcResponse::err(req.id, RpcError::internal("claude turn interrupted")),
            }
        }

        other => RpcResponse::err(req.id, RpcError::method_not_found(other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn discarding_removes_only_that_conversation() {
        let dir = std::env::temp_dir().join(format!("omni-discard-{}", uuid::Uuid::new_v4()));
        let (gone, kept) = (uuid::Uuid::new_v4().to_string(), uuid::Uuid::new_v4().to_string());
        let account_dir = dir.display().to_string();
        let path = |id: &str| claude_session_path(&account_dir, "/work/app", id);
        for id in [&gone, &kept] {
            fs::create_dir_all(path(id).with_extension("")).unwrap();
            fs::write(path(id), "{}").unwrap();
        }
        let params = |id: &str| DiscardSessionParams {
            account_dir: account_dir.clone(),
            cwd: "/work/app".into(),
            native_session_id: id.into(),
            also: vec![],
        };
        assert_eq!(discard(&params(&gone)).unwrap()["discarded"], true);
        assert!(!path(&gone).exists() && !path(&gone).with_extension("").exists());
        assert!(path(&kept).exists() && path(&kept).with_extension("").exists());
        let saved = path(&kept).with_extension("").join("tool-result.txt");
        fs::write(&saved, "full output").unwrap();
        assert_eq!(discard(&params(&kept)).unwrap()["discarded"], true);
        assert!(!path(&kept).exists() && saved.exists());
        assert!(discard(&params("../../../work")).is_err());

        // Many at once, from any folder. One that was never there is gone too.
        let elsewhere = claude_session_path(&account_dir, "/other", &gone);
        fs::create_dir_all(elsewhere.parent().unwrap()).unwrap();
        for log in [&elsewhere, &path(&kept)] {
            fs::write(log, "{}").unwrap();
        }
        let never = uuid::Uuid::new_v4().to_string();
        let many = DiscardSessionParams { also: vec![gone.clone(), never.clone()], ..params(&kept) };
        assert_eq!(discard(&many).unwrap(), json!({ "discarded": true, "all": [&kept, &gone, &never] }));
        assert!(!elsewhere.exists() && !path(&kept).exists());
        assert!(discard(&DiscardSessionParams { also: vec!["../x".into()], ..params(&kept) }).is_err());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_missing_conversation_is_reported_as_not_found() {
        // Claude Code 2.1.346, `--resume` with an unknown id.
        let result = json!({
            "type": "result", "subtype": "error_during_execution", "is_error": true,
            "errors": ["No conversation found with session ID: 1111"],
            "startup_failure_reason": "resume_target_not_found"
        });
        assert_eq!(turn_error(Some(&result), "x".into()).code, RpcError::NOT_FOUND);
        // Older versions only say so on stderr.
        let exited = "claude exited: No conversation found with session ID: 1111";
        assert_eq!(turn_error(None, exited.into()).code, RpcError::NOT_FOUND);
        assert_eq!(turn_error(None, "claude exited unexpectedly".into()).code, RpcError::INTERNAL_ERROR);
    }
}
