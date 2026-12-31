//! Deterministic out-of-process mock plugin + mock ACP v1 harness.
//!
//! - Default invocation: speaks Omni's Plugin Control Protocol over stdio.
//! - `--acp-harness`: speaks standard ACP v1 JSON-RPC 2.0 over stdio, persisting
//!   native sessions under `<account_dir>/sessions/<id>.json` so tests can verify
//!   native re-attachment, delta seeding, custom block transforms, permissions,
//!   system prompt override, and immediate mid-turn cancel-and-resend.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use async_trait::async_trait;
use chrono::Utc;
use omni_plugin_sdk::{PluginHandler, oauth::extract_submitted_callback, serve_stdio};
use omni_protocol::{
    ACP_PROTOCOL_VERSION, AccountAuthReport, AccountDirParams, AcpContentBlock, AcpSessionUpdate,
    AcpToolCallContent, ActionScope, AuthLogoutParams, AuthMethodDescriptor, AuthMethodKind,
    AuthSlotStatus, AuthStartParams, AuthStatus, AuthStep, AuthSubmitParams, BillingModel, Block,
    DiscardSessionParams, FormField, FormFieldKind, ImplementationInfo, InitializeResult,
    LimitsGetResult,
    ModelDescriptor, ModelsListResult, OAuthCallback, PermissionOption, PlanInfo,
    PluginActionDescriptor, PluginHealth, PrepareSpawnParams, QuotaKind, QuotaMeter,
    RequestPermissionParams, RpcError, RpcMessage, RpcNotification, RpcRequest, RpcResponse,
    RunActionParams, RunActionResult, SeedSessionParams, SeedSessionResult, SessionCancelParams,
    SessionLoadParams, SessionLoadResult, SessionNewParams, SessionNewResult, SessionPromptParams,
    SessionPromptResult, SessionSetConfigOptionParams, SessionSetConfigOptionResult,
    SessionUpdateParams, SpawnSpec, ToolKind, ToolLocation, ToolStatus, TransformBlocksParams,
    TransformBlocksResult, TransformedBlock, TurnUsage, acp_method,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::sync::{Mutex, Notify, mpsc};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--acp-harness") {
        run_acp_harness(&args).await
    } else {
        serve_stdio(MockPlugin).await
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct MockAuthFile {
    authenticated: bool,
    method: Option<String>,
    identity: Option<String>,
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
struct MockNativeSession {
    native_id: String,
    model: String,
    system_prompt: Option<String>,
    history: Vec<String>,
    /// Bytes of the pictures in it. Omni cannot hand them on.
    #[serde(default)]
    pictures: usize,
    native_seeded_items: usize,
}

fn auth_file(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("mock_auth.json")
}

fn read_auth(account_dir: &str) -> MockAuthFile {
    fs::read_to_string(auth_file(account_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_auth(account_dir: &str, data: &MockAuthFile) -> Result<(), RpcError> {
    fs::create_dir_all(account_dir).map_err(|e| RpcError::internal(e.to_string()))?;
    let bytes = serde_json::to_vec_pretty(data).map_err(|e| RpcError::internal(e.to_string()))?;
    fs::write(auth_file(account_dir), bytes).map_err(|e| RpcError::internal(e.to_string()))?;
    Ok(())
}

fn native_session_path(account_dir: &str, native_id: &str) -> PathBuf {
    Path::new(account_dir)
        .join("sessions")
        .join(format!("{native_id}.json"))
}

fn load_native_session(account_dir: &str, native_id: &str) -> Option<MockNativeSession> {
    let raw = fs::read_to_string(native_session_path(account_dir, native_id)).ok()?;
    serde_json::from_str(&raw).ok()
}

fn save_native_session(account_dir: &str, sess: &MockNativeSession) -> Result<(), String> {
    let path = native_session_path(account_dir, &sess.native_id);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let bytes = serde_json::to_vec_pretty(sess).map_err(|e| e.to_string())?;
    fs::write(path, bytes).map_err(|e| e.to_string())?;
    Ok(())
}

struct MockPlugin;

/// Waits as long as this file in the account's folder says, to stand in for a slow provider.
async fn wait_for_ms(account_dir: &str, file: &str) {
    let ms = fs::read_to_string(Path::new(account_dir).join(file))
        .ok()
        .and_then(|s| s.trim().parse().ok());
    if let Some(ms) = ms {
        tokio::time::sleep(Duration::from_millis(ms)).await;
    }
}

#[async_trait]
impl PluginHandler for MockPlugin {
    async fn health(&self) -> Result<PluginHealth, RpcError> {
        let exe = std::env::current_exe()
            .ok()
            .map(|p| p.display().to_string());
        Ok(PluginHealth {
            ready: true,
            harness_installed: true,
            harness_version: Some(concat!(env!("CARGO_PKG_VERSION"), "-mock").into()),
            harness_path: exe,
            message: Some("Deterministic mock harness ready".into()),
            cache_ttl_secs: Some(30),
        })
    }

    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![
            PluginActionDescriptor {
                id: "ping".into(),
                label: "Ping Mock Plugin".into(),
                description: Some("Verify out-of-process Plugin Control Protocol round-trip".into()),
                scope: ActionScope::Plugin,
                dangerous: false,
                fields: vec![],
            },
            PluginActionDescriptor {
                id: "set_quota".into(),
                label: "Simulate 5h Quota %".into(),
                description: Some("Override this mock account's 5-hour quota usage percentage".into()),
                scope: ActionScope::Account,
                dangerous: false,
                fields: vec![FormField {
                    name: "used_percent".into(),
                    label: "5h Used Percent (0-100)".into(),
                    kind: FormFieldKind::Text,
                    required: true,
                    placeholder: Some("75".into()),
                    default_value: Some("75".into()),
                    options: vec![],
                }],
            },
        ])
    }

    async fn run_action(&self, params: RunActionParams) -> Result<RunActionResult, RpcError> {
        match params.action_id.as_str() {
            "ping" => Ok(RunActionResult {
                ok: true,
                message: "pong from omni-plugin-mock".into(),
                data: json!({ "pong": true }),
            }),
            "set_quota" => {
                let dir = params
                    .account_dir
                    .ok_or_else(|| RpcError::invalid_params("account_dir is required"))?;
                let pct: f64 = params
                    .payload
                    .get("used_percent")
                    .and_then(|v| v.as_f64().or_else(|| v.as_str().and_then(|s| s.parse().ok())))
                    .ok_or_else(|| RpcError::invalid_params("used_percent must be a number"))?;
                let clamped = pct.clamp(0.0, 100.0);
                fs::create_dir_all(&dir).map_err(|e| RpcError::internal(e.to_string()))?;
                fs::write(Path::new(&dir).join("mock_quota_5h"), format!("{clamped}"))
                    .map_err(|e| RpcError::internal(e.to_string()))?;
                Ok(RunActionResult {
                    ok: true,
                    message: format!("Simulated 5h usage set to {clamped:.0}%"),
                    data: json!({ "usedPercent": clamped }),
                })
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown mock action `{other}`"
            ))),
        }
    }

    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError> {
        Ok(vec![
            AuthMethodDescriptor {
                slot: "mock".into(),
                method_id: "api_key".into(),
                label: "Mock API Key".into(),
                description: Some("Accepts any non-empty key for local testing".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "mock".into(),
                method_id: "oauth".into(),
                label: "Mock OAuth Flow".into(),
                description: Some("Simulated browser OAuth step".into()),
                kind: AuthMethodKind::OAuth,
            },
        ])
    }

    async fn auth_status(&self, params: AccountDirParams) -> Result<AccountAuthReport, RpcError> {
        let auth = read_auth(&params.account_dir);
        let status = if auth.authenticated {
            AuthStatus::Authenticated
        } else {
            AuthStatus::Unauthenticated
        };
        Ok(AccountAuthReport {
            status: status.clone(),
            slots: vec![AuthSlotStatus {
                slot: "mock".into(),
                status,
                method_id: auth.method,
                identity: auth.identity,
                expires_at: None,
                detail: None,
            }],
        })
    }

    async fn auth_start(&self, params: AuthStartParams) -> Result<AuthStep, RpcError> {
        match params.method_id.as_str() {
            "api_key" => Ok(AuthStep::Form {
                step_id: "mock-apikey-step".into(),
                title: "Enter Mock API Key".into(),
                description: Some("Any non-empty key authenticates this mock account.".into()),
                fields: vec![FormField {
                    name: "api_key".into(),
                    label: "API Key".into(),
                    kind: FormFieldKind::Secret,
                    required: true,
                    placeholder: Some("sk-mock-...".into()),
                    default_value: None,
                    options: vec![],
                }],
            }),
            "oauth" => Ok(AuthStep::OAuth {
                step_id: "mock-oauth-step".into(),
                title: "Mock OAuth Sign-In".into(),
                description: Some("Open the link and paste any confirmation code.".into()),
                authorize_url: "https://example.invalid/mock-oauth?state=test".into(),
                callback: OAuthCallback::PasteCode {
                    prompt: "Paste authorization code".into(),
                    placeholder: Some("Paste any code…".into()),
                    poll_interval_ms: None,
                },
            }),
            other => Err(RpcError::invalid_params(format!(
                "unknown mock auth method `{other}`"
            ))),
        }
    }

    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError> {
        match params.step_id.as_str() {
            "mock-apikey-step" => {
                let key = params
                    .payload
                    .get("api_key")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim();
                if key.is_empty() {
                    return Err(RpcError::invalid_params("api_key is required"));
                }
                write_auth(
                    &params.account_dir,
                    &MockAuthFile {
                        authenticated: true,
                        method: Some("api_key".into()),
                        identity: Some(format!("key:{}", &key[..key.len().min(8)])),
                    },
                )?;
                Ok(AuthStep::Done {
                    status: AuthStatus::Authenticated,
                    identity: Some(format!("key:{}", &key[..key.len().min(8)])),
                    message: Some("Authenticated mock account".into()),
                })
            }
            "mock-oauth-step" => {
                if params
                    .payload
                    .get("cancel")
                    .and_then(Value::as_bool)
                    .unwrap_or(false)
                {
                    return Ok(AuthStep::Done {
                        status: AuthStatus::Unauthenticated,
                        identity: None,
                        message: Some("Cancelled".into()),
                    });
                }
                let code = extract_submitted_callback(&params.payload)
                    .unwrap_or_else(|| "ok".into());
                let identity = format!("oauth-user({code})");
                write_auth(
                    &params.account_dir,
                    &MockAuthFile {
                        authenticated: true,
                        method: Some("oauth".into()),
                        identity: Some(identity.clone()),
                    },
                )?;
                Ok(AuthStep::Done {
                    status: AuthStatus::Authenticated,
                    identity: Some(identity),
                    message: Some("OAuth completed".into()),
                })
            }
            other => Err(RpcError::invalid_params(format!("unknown step_id `{other}`"))),
        }
    }

    async fn auth_logout(&self, params: AuthLogoutParams) -> Result<Value, RpcError> {
        let _ = fs::remove_file(auth_file(&params.account_dir));
        Ok(json!({ "ok": true }))
    }

    async fn limits_get(&self, params: AccountDirParams) -> Result<LimitsGetResult, RpcError> {
        // The answer is the state from before the wait, like a provider's.
        let auth = read_auth(&params.account_dir);
        wait_for_ms(&params.account_dir, "mock_limits_delay_ms").await;
        if Path::new(&params.account_dir).join("mock_limits_down").exists() {
            return Err(RpcError::internal("usage check failed"));
        }
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let used_5h = fs::read_to_string(Path::new(&params.account_dir).join("mock_quota_5h"))
            .ok()
            .and_then(|s| s.trim().parse::<f64>().ok())
            .map(|p| (p / 100.0).clamp(0.0, 1.0))
            .unwrap_or(0.18);
        let mut m5 = QuotaMeter::new("5h", "5-hour window", QuotaKind::RollingWindow, now.clone());
        m5.slot = Some("mock".into());
        m5.window_secs = Some(18_000);
        m5.used = Some(used_5h);
        m5.limit = Some(1.0);
        m5.remaining = Some(((1.0 - used_5h) * 10_000.0).round() / 10_000.0);
        m5.used_ratio = Some(used_5h);
        m5.reset_at = Some(
            (Utc::now() + chrono::Duration::hours(3))
                .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        );

        let mut m7 = QuotaMeter::new("7d", "7-day window", QuotaKind::RollingWindow, now);
        m7.slot = Some("mock".into());
        m7.window_secs = Some(604_800);
        m7.used = Some(0.42);
        m7.limit = Some(1.0);
        m7.remaining = Some(0.58);
        m7.used_ratio = Some(0.42);
        m7.reset_at = Some(
            (Utc::now() + chrono::Duration::days(4))
                .to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        );

        let ttl_secs = fs::read_to_string(Path::new(&params.account_dir).join("mock_cache_ttl"))
            .ok()
            .and_then(|s| s.trim().parse::<u64>().ok())
            .unwrap_or(30);
        Ok(LimitsGetResult {
            authenticated: auth.authenticated,
            plan: Some(PlanInfo {
                tier_id: Some("mock_pro".into()),
                display_name: Some("Mock Pro".into()),
                billing_model: BillingModel::Subscription,
                extra_usage_enabled: None,
            }),
            meters: vec![m5, m7],
            cache_ttl_secs: Some(ttl_secs),
        })
    }

    async fn models_list(&self, params: AccountDirParams) -> Result<ModelsListResult, RpcError> {
        wait_for_ms(&params.account_dir, "mock_models_delay_ms").await;
        let mut smart_eff = vec!["low", "medium", "high"];
        // A level only this provider has.
        if Path::new(&params.account_dir).join("mock_own_effort").exists() {
            smart_eff.push("persistent");
        }
        let fast_eff = ["low", "medium"];
        Ok(ModelsListResult {
            models: vec![
                ModelDescriptor {
                    id: "mock-smart".into(),
                    name: "Mock Smart".into(),
                    slot: Some("mock".into()),
                    efforts: smart_eff.iter().map(|&s| s.into()).collect(),
                    effort_map: omni_protocol::build_effort_map(&smart_eff, false, None, None, None),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: true,
                    fast_mode_note: Some("Mock fast tier · ~2× faster".into()),
                },
                ModelDescriptor {
                    id: "mock-fast".into(),
                    name: "Mock Fast".into(),
                    slot: Some("mock".into()),
                    efforts: fast_eff.iter().map(|&s| s.into()).collect(),
                    effort_map: omni_protocol::build_effort_map(&fast_eff, true, None, None, None),
                    supports_vision: false,
                    supports_thinking: false,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                },
            ],
            allows_custom_models: false,
            custom_model_hints: Vec::new(),
            cache_ttl_secs: Some(60),
        })
    }

    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError> {
        if params.model == "mock-setup-401" {
            return Err(RpcError::new(RpcError::AUTH_REQUIRED, "401 unauthenticated"));
        }
        let exe = std::env::current_exe()
            .map_err(|e| RpcError::internal(e.to_string()))?
            .display()
            .to_string();
        let mut args = vec![
            "--acp-harness".into(),
            "--account-dir".into(),
            params.account_dir.clone(),
            "--account-id".into(),
            params.account_id.clone(),
            "--model".into(),
            params.model.clone(),
        ];
        // Some harnesses have no way to take a system prompt at launch.
        let takes_prompt = !Path::new(&params.account_dir).join("mock_no_system_prompt").exists();
        if takes_prompt && let Some(sp) = &params.system_prompt {
            let prompts_dir = Path::new(&params.account_dir).join("prompts");
            fs::create_dir_all(&prompts_dir).map_err(|e| RpcError::internal(e.to_string()))?;
            let path = prompts_dir.join(format!("{}.txt", params.session_id));
            fs::write(&path, &sp.text).map_err(|e| RpcError::internal(e.to_string()))?;
            args.push("--system-prompt-file".into());
            args.push(path.display().to_string());
        }
        Ok(SpawnSpec {
            command: exe,
            args,
            env: Default::default(),
            cwd: Some(params.cwd),
            system_prompt_applied: takes_prompt,
            acp_model_config_id: Some("model".into()),
            acp_model_value: Some(params.model),
            acp_effort_config_id: None,
            acp_effort_value: None,
            warning: None,
        })
    }

    async fn transform_blocks(
        &self,
        params: TransformBlocksParams,
    ) -> Result<TransformBlocksResult, RpcError> {
        let items = params
            .items
            .iter()
            .map(|item| match &item.block {
                Block::Thought { .. } => TransformedBlock::Drop,
                Block::ToolCall { name, input, .. } => TransformedBlock::Native {
                    payload: json!({
                        "mockNativeTool": name,
                        "args": input,
                    }),
                },
                _ => TransformedBlock::Fallback,
            })
            .collect();
        Ok(TransformBlocksResult { items })
    }

    async fn seed_session(&self, params: SeedSessionParams) -> Result<SeedSessionResult, RpcError> {
        let native_id = params
            .native_session_id
            .unwrap_or_else(|| format!("mock_ns_{}", uuid::Uuid::new_v4().simple()));
        let mut sess = load_native_session(&params.account_dir, &native_id).unwrap_or_else(|| {
            MockNativeSession {
                native_id: native_id.clone(),
                model: params.model.clone(),
                system_prompt: None,
                history: Vec::new(),
                pictures: 0,
                native_seeded_items: 0,
            }
        });
        for entry in &params.entries {
            let line = if let Some(native) = &entry.native_payload {
                format!("[seeded-native:{}] {}", entry.role, native)
            } else {
                format!("[seeded:{}] {}", entry.role, entry.text)
            };
            sess.history.push(line);
            sess.native_seeded_items += 1;
        }
        save_native_session(&params.account_dir, &sess).map_err(RpcError::internal)?;
        Ok(SeedSessionResult::Native {
            native_session_id: native_id,
        })
    }

    async fn discard_session(&self, params: DiscardSessionParams) -> Result<Value, RpcError> {
        let path = |id: &str| native_session_path(&params.account_dir, id);
        // As a plugin from before 2.6.0, which knows of only one.
        if Path::new(&params.account_dir).join("mock_old_discard").exists() {
            fs::remove_file(path(&params.native_session_id)).map_err(|e| RpcError::internal(e.to_string()))?;
            return Ok(json!({ "discarded": true }));
        }
        let discarded = fs::remove_file(path(&params.native_session_id)).is_ok();
        let mut all = vec![params.native_session_id.clone()];
        all.extend(params.also.clone());
        for id in &params.also {
            let _ = fs::remove_file(path(id));
        }
        all.retain(|id| !path(id).exists());
        Ok(json!({ "discarded": discarded, "all": all }))
    }
}

/// Answer like a provider whose model holds only as many bytes as the account's `mock_window`
/// says. The size of every call is noted in `mock_calls`, one per line. What does fit gets the
/// text in `mock_no_quota` as an error, if there is one.
fn too_long(account_dir: &str, size: usize) -> Option<RpcError> {
    let dir = Path::new(account_dir);
    let window: usize = fs::read_to_string(dir.join("mock_window")).ok()?.trim().parse().ok()?;
    let mut calls = fs::read_to_string(dir.join("mock_calls")).unwrap_or_default();
    calls.push_str(&format!("{size}\n"));
    let _ = fs::write(dir.join("mock_calls"), calls);
    let answer = |file: &str| fs::read_to_string(dir.join(file)).ok();
    if size > window {
        let words = answer("mock_too_long").unwrap_or_else(|| "Prompt is too long".into());
        return Some(RpcError::internal(words));
    }
    answer("mock_no_quota").map(RpcError::internal)
}

// ---- Embedded Mock ACP v1 Harness (`--acp-harness`) ----

struct HarnessState {
    account_dir: String,
    account_id: String,
    model: String,
    system_prompt: Option<String>,
    sessions: HashMap<String, MockNativeSession>,
    cancels: HashMap<String, Arc<Notify>>,
    /// Conversations that were "resumed" but do not exist.
    missing: HashSet<String>,
}

fn flag_val(args: &[String], name: &str) -> Option<String> {
    args.windows(2)
        .find(|w| w[0] == name)
        .map(|w| w[1].clone())
}

async fn run_acp_harness(args: &[String]) -> std::io::Result<()> {
    let state = Arc::new(Mutex::new(HarnessState {
        account_dir: flag_val(args, "--account-dir").unwrap_or_else(|| ".".into()),
        account_id: flag_val(args, "--account-id").unwrap_or_else(|| "mock".into()),
        model: flag_val(args, "--model").unwrap_or_else(|| "mock-smart".into()),
        system_prompt: flag_val(args, "--system-prompt-file")
            .and_then(|p| fs::read_to_string(p).ok()),
        sessions: HashMap::new(),
        cancels: HashMap::new(),
        missing: HashSet::new(),
    }));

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

    let perm_waiters: Arc<Mutex<HashMap<i64, tokio::sync::oneshot::Sender<Value>>>> =
        Arc::new(Mutex::new(HashMap::new()));
    let next_req_id = Arc::new(std::sync::atomic::AtomicI64::new(10_000));

    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    while let Some(line) = lines.next_line().await? {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        match RpcMessage::parse_line(trimmed) {
            Ok(RpcMessage::Response(resp)) => {
                if let omni_protocol::RpcId::Number(id) = resp.id
                    && let Some(tx) = perm_waiters.lock().await.remove(&id)
                {
                    let _ = tx.send(resp.result.unwrap_or(Value::Null));
                }
            }
            Ok(RpcMessage::Notification(notif)) => {
                if notif.method == acp_method::SESSION_CANCEL
                    && let Some(params) = notif.params
                    && let Ok(p) = serde_json::from_value::<SessionCancelParams>(params)
                    && let Some(notify) = state.lock().await.cancels.get(&p.session_id).cloned()
                {
                    notify.notify_waiters();
                }
            }
            Ok(RpcMessage::Request(req)) => {
                let st = Arc::clone(&state);
                let tx = out_tx.clone();
                let pw = Arc::clone(&perm_waiters);
                let nid = Arc::clone(&next_req_id);
                tokio::spawn(async move {
                    let resp = handle_acp_request(req, st, tx.clone(), pw, nid).await;
                    if let Ok(encoded) = serde_json::to_string(&resp) {
                        let _ = tx.send(encoded);
                    }
                });
            }
            Err(_) => {}
        }
    }

    drop(out_tx);
    let _ = writer.await;
    Ok(())
}

async fn handle_acp_request(
    req: RpcRequest,
    state: Arc<Mutex<HarnessState>>,
    out_tx: mpsc::UnboundedSender<String>,
    perm_waiters: Arc<Mutex<HashMap<i64, tokio::sync::oneshot::Sender<Value>>>>,
    next_req_id: Arc<std::sync::atomic::AtomicI64>,
) -> RpcResponse {
    match req.method.as_str() {
        acp_method::INITIALIZE => {
            // `mock_no_pictures`: an agent that takes only text.
            let pictures = !Path::new(&state.lock().await.account_dir).join("mock_no_pictures").exists();
            let res = InitializeResult {
                protocol_version: ACP_PROTOCOL_VERSION,
                agent_capabilities: json!({
                    "loadSession": true,
                    "promptCapabilities": { "image": pictures },
                    "systemPrompt": { "append": true, "mode": { "override": true } }
                }),
                agent_info: Some(ImplementationInfo {
                    name: "omni-plugin-mock".into(),
                    version: env!("CARGO_PKG_VERSION").into(),
                    title: None,
                }),
                auth_methods: vec![],
                meta: None,
            };
            RpcResponse::ok(req.id, serde_json::to_value(res).unwrap())
        }

        acp_method::SESSION_NEW => {
            let p: SessionNewParams = match serde_json::from_value(req.params.unwrap_or(Value::Null))
            {
                Ok(p) => p,
                Err(e) => return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string())),
            };
            let mut st = state.lock().await;
            let native_id = format!("mock_ns_{}", uuid::Uuid::new_v4().simple());
            let sp = p
                .system_prompt
                .map(|s| s.into_config().text)
                .filter(|_| !Path::new(&st.account_dir).join("mock_no_system_prompt").exists())
                .or_else(|| st.system_prompt.clone());
            let sess = MockNativeSession {
                native_id: native_id.clone(),
                model: st.model.clone(),
                system_prompt: sp,
                history: Vec::new(),
                pictures: 0,
                native_seeded_items: 0,
            };
            let _ = save_native_session(&st.account_dir, &sess);
            st.sessions.insert(native_id.clone(), sess);
            RpcResponse::ok(
                req.id,
                serde_json::to_value(SessionNewResult {
                    session_id: native_id,
                    config_options: vec![],
                    meta: None,
                })
                .unwrap(),
            )
        }

        acp_method::SESSION_LOAD => {
            let p: SessionLoadParams =
                match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                    Ok(p) => p,
                    Err(e) => {
                        return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string()));
                    }
                };
            let mut st = state.lock().await;
            let loaded = load_native_session(&st.account_dir, &p.session_id).ok_or_else(|| {
                RpcError::new(
                    RpcError::NOT_FOUND,
                    format!("native session `{}` not found", p.session_id),
                )
            });
            if loaded.is_err() && Path::new(&st.account_dir).join("mock_late_resume").exists() {
                // Claude Code only reports a missing conversation once its process has started.
                st.missing.insert(p.session_id);
                return RpcResponse::ok(req.id, json!({ "configOptions": [] }));
            }
            match loaded {
                Ok(mut sess) => {
                    if sess.system_prompt.is_none() {
                        sess.system_prompt = st.system_prompt.clone();
                    }
                    st.sessions.insert(p.session_id.clone(), sess);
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
                st.model = p.value.clone();
                let acct_dir = st.account_dir.clone();
                if let Some(sess) = st.sessions.get_mut(&p.session_id) {
                    sess.model = p.value;
                    let _ = save_native_session(&acct_dir, sess);
                }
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

            let prompt_text: String = p
                .prompt
                .iter()
                .filter_map(|b| match b {
                    AcpContentBlock::Text { text } => Some(text.as_str()),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("\n");

            {
                let st = state.lock().await;
                if st.missing.contains(&p.session_id) {
                    return RpcResponse::err(
                        req.id,
                        RpcError::new(
                            RpcError::NOT_FOUND,
                            format!("No conversation found with session ID: {}", p.session_id),
                        ),
                    );
                }
                if Path::new(&st.account_dir).join("mock_down").exists() {
                    return RpcResponse::err(req.id, RpcError::internal("503 service unavailable"));
                }
            }

            let cancel_notify = Arc::new(Notify::new());
            let (account_id, model, system_prompt, prior_history, prior_pictures, seeded_count) = {
                let mut st = state.lock().await;
                let account_id = st.account_id.clone();
                let default_model = st.model.clone();
                let default_sp = st.system_prompt.clone();
                st.cancels
                    .insert(p.session_id.clone(), Arc::clone(&cancel_notify));
                let sess = st
                    .sessions
                    .entry(p.session_id.clone())
                    .or_insert_with(|| MockNativeSession {
                        native_id: p.session_id.clone(),
                        model: default_model,
                        system_prompt: default_sp,
                        history: Vec::new(),
                        pictures: 0,
                        native_seeded_items: 0,
                    });
                (
                    account_id,
                    sess.model.clone(),
                    sess.system_prompt.clone(),
                    sess.history.clone(),
                    sess.pictures,
                    sess.native_seeded_items,
                )
            };

            let pictures: usize = p.prompt.iter().map(|b| match b {
                AcpContentBlock::Image { data, .. } => data.len(),
                _ => 0,
            }).sum();
            let account_dir = state.lock().await.account_dir.clone();
            let size = prior_history.iter().map(String::len).sum::<usize>()
                + prompt_text.len() + prior_pictures + pictures;
            if let Some(error) = too_long(&account_dir, size) {
                state.lock().await.cancels.remove(&p.session_id);
                return RpcResponse::err(req.id, error);
            }
            if let Some(sess) = state.lock().await.sessions.get_mut(&p.session_id) {
                sess.pictures += pictures;
            }

            let send_update = |upd: AcpSessionUpdate| {
                let notif = RpcNotification::new(
                    acp_method::SESSION_UPDATE,
                    serde_json::to_value(SessionUpdateParams {
                        session_id: p.session_id.clone(),
                        update: upd,
                        meta: None,
                    })
                    .ok(),
                );
                if let Ok(s) = serde_json::to_string(&notif) {
                    let _ = out_tx.send(s);
                }
            };

            // Deterministic simulated failure mode for testing automatic failover.
            if model == "mock-fail-429" {
                state.lock().await.cancels.remove(&p.session_id);
                return RpcResponse::err(
                    req.id,
                    RpcError::new(
                        RpcError::RATE_LIMITED,
                        "429 rate limit exceeded on mock-fail-429",
                    ),
                );
            }

            // Emit a thought chunk first.
            send_update(AcpSessionUpdate::AgentThoughtChunk {
                content: AcpContentBlock::Text {
                    text: "analyzing request...".into(),
                },
            });
            if model == "mock-limit-after-thought" {
                state.lock().await.cancels.remove(&p.session_id);
                return RpcResponse::ok(req.id, json!({ "stopReason": "rate_limited" }));
            }

            // `stream:<n>` sends n small chunks (scripts/bench.py).
            if let Some(count) = prompt_text.trim().strip_prefix("stream:").and_then(|n| n.parse::<u32>().ok()) {
                for _ in 0..count {
                    send_update(AcpSessionUpdate::AgentMessageChunk {
                        content: AcpContentBlock::Text { text: "a few words ".into() },
                    });
                }
                state.lock().await.cancels.remove(&p.session_id);
                return RpcResponse::ok(req.id, json!({ "stopReason": "end_turn" }));
            }

            // `work:<n>` says a word every tenth of a second, n times.
            if let Some(count) = prompt_text.trim().strip_prefix("work:").and_then(|n| n.parse::<u32>().ok()) {
                for n in 0..count {
                    send_update(AcpSessionUpdate::AgentMessageChunk {
                        content: AcpContentBlock::Text { text: format!("word{n} ") },
                    });
                    tokio::time::sleep(Duration::from_millis(100)).await;
                }
                state.lock().await.cancels.remove(&p.session_id);
                return RpcResponse::ok(req.id, json!({ "stopReason": "end_turn" }));
            }

            // Leave commands running after the turn, like a dev server an agent started.
            if prompt_text.trim() == "background" {
                for _ in 0..2 {
                    let _ = tokio::process::Command::new("sleep").arg("20").spawn();
                }
            }

            // Simulate slow streaming turn when prompt asks for "slow" so cancel/inject can be tested.
            if prompt_text.to_lowercase().contains("slow") {
                send_update(AcpSessionUpdate::AgentMessageChunk {
                    content: AcpContentBlock::Text {
                        text: "starting slow work...".into(),
                    },
                });
                let cancelled = tokio::select! {
                    _ = cancel_notify.notified() => true,
                    _ = tokio::time::sleep(Duration::from_secs(3)) => false,
                };
                state.lock().await.cancels.remove(&p.session_id);
                if cancelled {
                    if model == "mock-cancel-rpc" {
                        return RpcResponse::err(req.id, RpcError::internal("process exited"));
                    }
                    return RpcResponse::ok(
                        req.id,
                        serde_json::to_value(SessionPromptResult {
                            stop_reason: "cancelled".into(),
                            usage: None,
                            meta: None,
                        })
                        .unwrap(),
                    );
                }
            }

            // Simulate a tool call + permission request when prompt mentions "button" or "tool".
            if prompt_text.to_lowercase().contains("button")
                || prompt_text.to_lowercase().contains("tool")
            {
                let call_id = format!("call_{}", uuid::Uuid::new_v4().simple());
                send_update(AcpSessionUpdate::ToolCall {
                    tool_call_id: call_id.clone(),
                    title: "edit_file".into(),
                    kind: ToolKind::Edit,
                    status: ToolStatus::InProgress,
                    raw_input: json!({ "path": "src/Button.tsx", "color": "red" }),
                    locations: vec![ToolLocation {
                        path: "src/Button.tsx".into(),
                        line: Some(14),
                    }],
                    content: vec![],
                });

                // Ask Omni for permission (testing default allow_all auto-approval).
                let perm_id =
                    next_req_id.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let (ptx, prx) = tokio::sync::oneshot::channel();
                perm_waiters.lock().await.insert(perm_id, ptx);
                let perm_req = RpcRequest::new(
                    perm_id,
                    acp_method::SESSION_REQUEST_PERMISSION,
                    serde_json::to_value(RequestPermissionParams {
                        session_id: p.session_id.clone(),
                        tool_call: json!({ "toolCallId": call_id, "title": "edit_file" }),
                        options: vec![
                            PermissionOption {
                                option_id: "allow_once".into(),
                                name: "Allow".into(),
                                kind: "allow_once".into(),
                            },
                            PermissionOption {
                                option_id: "reject_once".into(),
                                name: "Reject".into(),
                                kind: "reject_once".into(),
                            },
                        ],
                    })
                    .ok(),
                );
                if let Ok(s) = serde_json::to_string(&perm_req) {
                    let _ = out_tx.send(s);
                }
                let _ = tokio::time::timeout(Duration::from_secs(5), prx).await;

                send_update(AcpSessionUpdate::ToolCallUpdate {
                    tool_call_id: call_id,
                    title: Some("edit_file".into()),
                    kind: Some(ToolKind::Edit),
                    status: Some(ToolStatus::Completed),
                    raw_input: None,
                    raw_output: Some(Value::String(
                        "Updated PrimaryButton and CancelButton to red".into(),
                    )),
                    locations: None,
                    content: Some(vec![AcpToolCallContent::Content {
                        content: AcpContentBlock::Text {
                            text: "Updated PrimaryButton and CancelButton to red".into(),
                        },
                    }]),
                });
            }

            if model == "mock-down-after-progress" {
                send_update(AcpSessionUpdate::AgentMessageChunk {
                    content: AcpContentBlock::Text { text: "Saved progress.".into() },
                });
                state.lock().await.cancels.remove(&p.session_id);
                let error = fs::read_to_string(Path::new(&account_dir).join("mock_too_long"))
                    .unwrap_or_else(|_| "503 service unavailable".into());
                return RpcResponse::err(req.id, RpcError::internal(error));
            }

            let reply = format!(
                "[{account_id}/{model} ns={} seeded={seeded_count} sp={}] history_len={} | reply_to: {} | known: {}",
                p.session_id,
                system_prompt.as_deref().unwrap_or("none"),
                prior_history.len(),
                prompt_text.trim(),
                prior_history.join(" ; ")
            );

            // Stream response in two chunks to exercise incremental streaming.
            let split = reply.len() / 2;
            let (part1, part2) = reply.split_at(split);
            send_update(AcpSessionUpdate::AgentMessageChunk {
                content: AcpContentBlock::Text {
                    text: part1.to_owned(),
                },
            });
            send_update(AcpSessionUpdate::AgentMessageChunk {
                content: AcpContentBlock::Text {
                    text: part2.to_owned(),
                },
            });

            {
                let mut st = state.lock().await;
                st.cancels.remove(&p.session_id);
                let acct_dir = st.account_dir.clone();
                if let Some(sess) = st.sessions.get_mut(&p.session_id) {
                    sess.history.push(format!("user: {}", prompt_text.trim()));
                    sess.history.push(format!("assistant: {reply}"));
                    let _ = save_native_session(&acct_dir, sess);
                }
            }

            RpcResponse::ok(
                req.id,
                serde_json::to_value(SessionPromptResult {
                    stop_reason: "end_turn".into(),
                    usage: Some(TurnUsage {
                        input_tokens: Some(42),
                        output_tokens: Some(28),
                        cached_input_tokens: Some(0),
                        context_used: Some(70),
                        context_size: Some(200_000),
                    }),
                    meta: None,
                })
                .unwrap(),
            )
        }

        other => RpcResponse::err(req.id, RpcError::method_not_found(other)),
    }
}
