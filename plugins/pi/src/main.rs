//! Out-of-process bare-bones Pi Coding Agent (`pi --mode rpc`) plugin for Omni.
//!
//! - Lightweight general-purpose harness (<1,000-token core prompt, 4 core tools: read/bash/edit/write).
//! - Isolated per Omni account via `PI_CODING_AGENT_DIR=<account_dir>/agent` and
//!   `--session-dir <account_dir>/sessions`.
//! - Bare-bones by default: `--no-extensions --no-skills --no-prompt-templates --no-themes
//!   --no-context-files --offline`. Pi has no built-in MCP and `--no-extensions` keeps any MCP
//!   extension out, so no MCP flag is needed (Pi refuses to start on options it does not know).
//! - System prompts are always written to a private `0600` file and passed via `--system-prompt`
//!   (overwrite) or `--append-system-prompt` (append) — never hitting CLI `ARG_MAX`.
//! - Multi-slot auth supporting local Ollama, OpenRouter, Anthropic, OpenAI, Google Gemini,
//!   xAI/Grok, Groq, DeepSeek, and arbitrary OpenAI-compatible endpoints (LM Studio, vLLM, MLX).
//! - Never silently falls back to an unrelated cloud model.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::sync::atomic::{AtomicI64, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::Utc;
use omni_plugin_sdk::{PluginHandler, serve_stdio};
use omni_protocol::{
    ACP_PROTOCOL_VERSION, AccountAuthReport, AccountDirParams, AcpContentBlock, AcpSessionUpdate,
    ActionScope, AuthLogoutParams, AuthMethodDescriptor, AuthMethodKind, AuthSlotStatus,
    AuthStartParams, AuthStatus, AuthStep, AuthSubmitParams, BillingModel, FormField,
    FormFieldKind, ImplementationInfo, InitializeResult, LimitsGetResult, McpServerConfig,
    MeterState, ModelDescriptor, ModelsListResult, PlanInfo, PluginActionDescriptor, PluginHealth,
    PrepareSpawnParams, QuotaKind, QuotaMeter, QuotaScope, RpcError, RpcMessage, RpcNotification,
    RpcRequest, RpcResponse, RunActionParams, RunActionResult, SessionLoadParams,
    SessionLoadResult, SessionNewParams, SessionNewResult, SessionPromptParams,
    SessionPromptResult, SessionSetConfigOptionParams, SessionSetConfigOptionResult,
    SessionUpdateParams, SpawnSpec, SystemPromptMode, ToolKind, ToolStatus, TurnUsage, acp_method,
    omni_method,
};
use serde::{Deserialize, Serialize};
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
        serve_stdio(PiPlugin::new()).await
    }
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct PiCreds {
    #[serde(default)]
    slots: BTreeMap<String, PiSlotCred>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PiSlotCred {
    method_id: String,
    #[serde(default)]
    api_key: Option<String>,
    #[serde(default)]
    base_url: Option<String>,
    #[serde(default)]
    identity: Option<String>,
}

fn find_pi() -> Option<PathBuf> {
    if let Ok(home) = std::env::var("HOME") {
        for rel in [".pi/agent/bin/pi", "bin/pi"] {
            let cand = Path::new(&home).join(rel);
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    if let Ok(path) = std::env::var("PATH") {
        for dir in path.split(':').filter(|s| !s.is_empty()) {
            let cand = Path::new(dir).join("pi");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

fn creds_path(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("pi_creds.json")
}

fn load_creds(account_dir: &str) -> PiCreds {
    fs::read_to_string(creds_path(account_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_private_file(path: &Path, bytes: &[u8]) -> Result<(), RpcError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| RpcError::internal(e.to_string()))?;
    }
    let tmp = path.with_extension(format!("tmp.{}", uuid::Uuid::new_v4().simple()));
    fs::write(&tmp, bytes).map_err(|e| RpcError::internal(e.to_string()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        RpcError::internal(e.to_string())
    })?;
    Ok(())
}

fn save_creds(account_dir: &str, creds: &PiCreds) -> Result<(), RpcError> {
    let bytes = serde_json::to_vec_pretty(creds).map_err(|e| RpcError::internal(e.to_string()))?;
    write_private_file(&creds_path(account_dir), &bytes)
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

fn agent_dir(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("agent")
}

fn sessions_dir(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("sessions")
}

fn pi_env(account_dir: &str, creds: &PiCreds) -> BTreeMap<String, String> {
    let a_dir = agent_dir(account_dir);
    let s_dir = sessions_dir(account_dir);
    let _ = fs::create_dir_all(&a_dir);
    let _ = fs::create_dir_all(&s_dir);

    let mut env = BTreeMap::new();
    env.insert("PI_CODING_AGENT_DIR".into(), a_dir.display().to_string());
    env.insert(
        "PI_CODING_AGENT_SESSION_DIR".into(),
        s_dir.display().to_string(),
    );
    env.insert("PI_OFFLINE".into(), "1".into());
    env.insert("PI_TELEMETRY".into(), "0".into());

    for (slot, cred) in &creds.slots {
        if let Some(key) = &cred.api_key {
            match slot.as_str() {
                "openrouter" => {
                    env.insert("OPENROUTER_API_KEY".into(), key.clone());
                }
                "anthropic" => {
                    env.insert("ANTHROPIC_API_KEY".into(), key.clone());
                }
                "openai" => {
                    env.insert("OPENAI_API_KEY".into(), key.clone());
                }
                "google" => {
                    env.insert("GEMINI_API_KEY".into(), key.clone());
                }
                "xai" => {
                    env.insert("XAI_API_KEY".into(), key.clone());
                }
                "groq" => {
                    env.insert("GROQ_API_KEY".into(), key.clone());
                }
                "deepseek" => {
                    env.insert("DEEPSEEK_API_KEY".into(), key.clone());
                }
                _ => {}
            }
        }
    }
    env
}

struct DiscoveredLocalModel {
    id: String,
    vision: bool,
    thinking: bool,
}

fn local_http_client() -> &'static reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .no_proxy()
            .connect_timeout(Duration::from_secs(2))
            .timeout(Duration::from_secs(3))
            .build()
            .expect("reqwest client")
    })
}

async fn discover_ollama_models(base_url: &str) -> Vec<DiscoveredLocalModel> {
    let base = base_url.trim_end_matches("/v1").trim_end_matches('/');
    let Ok(resp) = local_http_client()
        .get(format!("{base}/api/tags"))
        .send()
        .await
    else {
        return Vec::new();
    };
    let Ok(body) = resp.json::<Value>().await else {
        return Vec::new();
    };
    body.get("models")
        .and_then(Value::as_array)
        .map(|list| {
            list.iter()
                .filter_map(|m| {
                    let id = m.get("name").and_then(Value::as_str)?.to_owned();
                    let caps: Vec<&str> = m
                        .get("capabilities")
                        .and_then(Value::as_array)
                        .map(|arr| arr.iter().filter_map(Value::as_str).collect())
                        .unwrap_or_default();
                    Some(DiscoveredLocalModel {
                        id,
                        vision: caps.contains(&"vision"),
                        thinking: caps.contains(&"thinking"),
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

async fn discover_openai_compat_models(base_url: &str, api_key: Option<&str>) -> Vec<String> {
    let base = base_url.trim_end_matches('/');
    let mut req = local_http_client().get(format!("{base}/models"));
    if let Some(k) = api_key {
        req = req.bearer_auth(k);
    }
    let Ok(resp) = req.send().await else {
        return Vec::new();
    };
    let Ok(body) = resp.json::<Value>().await else {
        return Vec::new();
    };
    body.get("data")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("id").and_then(Value::as_str).map(ToOwned::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

fn normalize_ollama_v1_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        "http://127.0.0.1:11434/v1".into()
    } else if trimmed.ends_with("/v1") {
        trimmed.to_owned()
    } else {
        format!("{trimmed}/v1")
    }
}

/// Write isolated `<account_dir>/agent/models.json` registering Ollama and any custom
/// OpenAI-compatible endpoints so `pi --mode rpc` recognizes them cleanly with zero fallback.
async fn write_models_json(
    account_dir: &str,
    creds: &PiCreds,
    ensure_model: Option<&str>,
) -> Result<(), RpcError> {
    let mut providers = Map::new();

    if let Some(ollama) = creds.slots.get("ollama") {
        let base_url = normalize_ollama_v1_url(
            ollama
                .base_url
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434/v1"),
        );
        let discovered = discover_ollama_models(&base_url).await;
        let mut models_arr: Vec<Value> = discovered
            .into_iter()
            .map(|m| {
                let input = if m.vision {
                    json!(["text", "image"])
                } else {
                    json!(["text"])
                };
                json!({
                    "id": m.id,
                    "name": format!("Ollama: {}", m.id),
                    "reasoning": m.thinking,
                    "input": input,
                    "contextWindow": 128000,
                    "maxTokens": 16384
                })
            })
            .collect();

        if let Some(target) = ensure_model
            && let Some(stripped) = target.strip_prefix("ollama/")
            && !models_arr
                .iter()
                .any(|v| v.get("id").and_then(Value::as_str) == Some(stripped))
        {
            models_arr.push(json!({
                "id": stripped,
                "name": format!("Ollama: {stripped}"),
                "reasoning": true,
                "input": ["text", "image"],
                "contextWindow": 128000,
                "maxTokens": 16384
            }));
        }

        if !models_arr.is_empty() {
            providers.insert(
                "ollama".into(),
                json!({
                    "baseUrl": base_url,
                    "api": "openai-completions",
                    "apiKey": "ollama",
                    "models": models_arr
                }),
            );
        }
    }

    for (slot, cred) in &creds.slots {
        if cred.method_id != "custom_endpoint" {
            continue;
        }
        let Some(base_url) = &cred.base_url else {
            continue;
        };
        let discovered = discover_openai_compat_models(base_url, cred.api_key.as_deref()).await;
        let mut models_arr: Vec<Value> = discovered
            .into_iter()
            .map(|id| {
                json!({
                    "id": id,
                    "name": format!("{slot}: {id}"),
                    "reasoning": true,
                    "input": ["text"],
                    "contextWindow": 128000,
                    "maxTokens": 16384
                })
            })
            .collect();

        if let Some(target) = ensure_model
            && let Some(stripped) = target.strip_prefix(&format!("{slot}/"))
            && !models_arr
                .iter()
                .any(|v| v.get("id").and_then(Value::as_str) == Some(stripped))
        {
            models_arr.push(json!({
                "id": stripped,
                "name": format!("{slot}: {stripped}"),
                "reasoning": true,
                "input": ["text"],
                "contextWindow": 128000,
                "maxTokens": 16384
            }));
        }

        if !models_arr.is_empty() {
            providers.insert(
                slot.clone(),
                json!({
                    "baseUrl": base_url,
                    "api": "openai-completions",
                    "apiKey": cred.api_key.clone().unwrap_or_else(|| "local".into()),
                    "models": models_arr
                }),
            );
        }
    }

    // Register unlisted / private / variant OpenRouter models (e.g. `openrouter/my-org/private-v1`
    // or `openrouter/anthropic/claude-opus-4.6:nitro`) into `models.json` — Pi cleanly merges
    // custom `providers.openrouter.models` entries alongside its built-in OpenRouter catalog.
    if let Some(or_cred) = creds.slots.get("openrouter")
        && let Some(target) = ensure_model
        && let Some(slug) = target.strip_prefix("openrouter/")
        && !slug.is_empty()
    {
        let api_key_val = or_cred
            .api_key
            .clone()
            .unwrap_or_else(|| "OPENROUTER_API_KEY".into());
        providers.insert(
            "openrouter".into(),
            json!({
                "baseUrl": "https://openrouter.ai/api/v1",
                "api": "openai-completions",
                "apiKey": api_key_val,
                "models": [
                    {
                        "id": slug,
                        "name": format!("{slug} (OpenRouter)"),
                        "reasoning": true,
                        "input": ["text", "image"],
                        "contextWindow": 200000,
                        "maxTokens": 16384
                    }
                ]
            }),
        );
    }

    let path = agent_dir(account_dir).join("models.json");
    if providers.is_empty() {
        let _ = fs::remove_file(&path);
        return Ok(());
    }
    let bytes = serde_json::to_vec_pretty(&json!({ "providers": providers }))
        .map_err(|e| RpcError::internal(e.to_string()))?;
    write_private_file(&path, &bytes)
}

/// Pi has no MCP support and Omni runs it with extensions off, so servers a session asks for
/// cannot be attached. Say so in the session instead of dropping them silently.
fn mcp_warning(servers: &[McpServerConfig]) -> Option<String> {
    let names: Vec<&str> = servers.iter().map(|s| s.name.as_str()).collect();
    (!names.is_empty()).then(|| {
        format!(
            "pi has no MCP support; not attached to this session: {}",
            names.join(", ")
        )
    })
}

fn write_prompt_file(account_dir: &str, session_id: &str, text: &str) -> Result<PathBuf, RpcError> {
    let safe = sanitize_filename(session_id);
    let path = Path::new(account_dir)
        .join("prompts")
        .join(format!("{safe}.txt"));
    write_private_file(&path, text.as_bytes())?;
    Ok(path)
}

fn split_provider_model(spec: &str) -> (Option<String>, String) {
    if let Some((prov, model)) = spec.split_once('/') {
        (Some(prov.to_owned()), model.to_owned())
    } else {
        (None, spec.to_owned())
    }
}

struct PiPlugin {
    health_cache: Mutex<Option<(Instant, PluginHealth)>>,
}

impl PiPlugin {
    fn new() -> Self {
        Self {
            health_cache: Mutex::new(None),
        }
    }
}

#[async_trait]
impl PluginHandler for PiPlugin {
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
        let Some(bin) = find_pi() else {
            return Ok(PluginHealth {
                ready: false,
                harness_installed: false,
                harness_version: None,
                harness_path: None,
                message: Some("`pi` CLI not found (expected on PATH or ~/bin/pi)".into()),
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
            message: Some("Bare-bones Pi RPC ACP bridge ready (<1k token core)".into()),
            cache_ttl_secs: Some(60),
        };
        *self.health_cache.lock().await = Some((Instant::now(), h.clone()));
        Ok(h)
    }

    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![
            PluginActionDescriptor {
                id: "add_custom_endpoint".into(),
                label: "Add Custom OpenAI-Compatible Endpoint".into(),
                description: Some(
                    "Register any local LM Studio / vLLM / MLX / OpenAI-compatible server into this Pi account"
                        .into(),
                ),
                scope: ActionScope::Account,
                dangerous: false,
                fields: vec![
                    FormField {
                        name: "provider_id".into(),
                        label: "Provider Slug".into(),
                        kind: FormFieldKind::Text,
                        required: true,
                        placeholder: Some("lmstudio".into()),
                        default_value: None,
                        options: vec![],
                    },
                    FormField {
                        name: "base_url".into(),
                        label: "Base URL".into(),
                        kind: FormFieldKind::Url,
                        required: true,
                        placeholder: Some("http://127.0.0.1:1234/v1".into()),
                        default_value: None,
                        options: vec![],
                    },
                    FormField {
                        name: "api_key".into(),
                        label: "API Key (optional)".into(),
                        kind: FormFieldKind::Secret,
                        required: false,
                        placeholder: Some("optional".into()),
                        default_value: None,
                        options: vec![],
                    },
                ],
            },
            PluginActionDescriptor {
                id: "probe_models".into(),
                label: "Probe Available Models".into(),
                description: Some("Discover live Ollama, custom endpoint, and API models".into()),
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
            "add_custom_endpoint" => {
                let provider_id = params
                    .payload
                    .get("provider_id")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                let base_url = params
                    .payload
                    .get("base_url")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_owned();
                let api_key = params
                    .payload
                    .get("api_key")
                    .and_then(Value::as_str)
                    .map(|s| s.trim().to_owned())
                    .filter(|s| !s.is_empty());
                if provider_id.is_empty() || base_url.is_empty() {
                    return Err(RpcError::invalid_params(
                        "provider_id and base_url are required",
                    ));
                }
                let mut creds = load_creds(&dir);
                creds.slots.insert(
                    provider_id.clone(),
                    PiSlotCred {
                        method_id: "custom_endpoint".into(),
                        api_key,
                        base_url: Some(base_url.clone()),
                        identity: Some(base_url.clone()),
                    },
                );
                save_creds(&dir, &creds)?;
                let _ = write_models_json(&dir, &creds, None).await;
                Ok(RunActionResult {
                    ok: true,
                    message: format!("Registered custom endpoint `{provider_id}` -> {base_url}"),
                    data: json!({ "providerId": provider_id, "baseUrl": base_url }),
                })
            }
            "probe_models" => {
                let res = self.models_list(AccountDirParams { account_dir: dir, force: true }).await?;
                Ok(RunActionResult {
                    ok: true,
                    message: format!("Discovered {} models", res.models.len()),
                    data: serde_json::to_value(res.models).unwrap_or(Value::Null),
                })
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown pi action `{other}`"
            ))),
        }
    }

    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError> {
        Ok(vec![
            AuthMethodDescriptor {
                slot: "ollama".into(),
                method_id: "local".into(),
                label: "Local Ollama Server".into(),
                description: Some("Connect local Ollama models (e.g. Qwen 3.5, Llama, DeepSeek) with zero cloud fallback".into()),
                kind: AuthMethodKind::LocalEndpoint,
            },
            AuthMethodDescriptor {
                slot: "openrouter".into(),
                method_id: "api_key".into(),
                label: "OpenRouter API Key".into(),
                description: Some("Route across 300+ models via OpenRouter with live balance tracking".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "anthropic".into(),
                method_id: "api_key".into(),
                label: "Anthropic API Key".into(),
                description: Some("Direct Claude API access inside Pi".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "api_key".into(),
                label: "OpenAI API Key".into(),
                description: Some("Direct OpenAI API access inside Pi".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "google".into(),
                method_id: "api_key".into(),
                label: "Google Gemini API Key".into(),
                description: Some("Direct Gemini Developer API access inside Pi".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "xai".into(),
                method_id: "api_key".into(),
                label: "xAI (Grok) API Key".into(),
                description: Some("Direct Grok API access inside Pi".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "groq".into(),
                method_id: "api_key".into(),
                label: "Groq API Key".into(),
                description: Some("Direct Groq API access inside Pi".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "deepseek".into(),
                method_id: "api_key".into(),
                label: "DeepSeek API Key".into(),
                description: Some("Direct DeepSeek API access inside Pi".into()),
                kind: AuthMethodKind::ApiKey,
            },
        ])
    }

    async fn auth_status(&self, params: AccountDirParams) -> Result<AccountAuthReport, RpcError> {
        let creds = load_creds(&params.account_dir);
        let mut slots = Vec::new();
        let known = [
            "ollama",
            "openrouter",
            "anthropic",
            "openai",
            "google",
            "xai",
            "groq",
            "deepseek",
        ];
        for slot in known {
            if let Some(c) = creds.slots.get(slot) {
                slots.push(AuthSlotStatus {
                    slot: slot.into(),
                    status: AuthStatus::Authenticated,
                    method_id: Some(c.method_id.clone()),
                    identity: c.identity.clone().or_else(|| c.base_url.clone()),
                    expires_at: None,
                    detail: None,
                });
            } else {
                slots.push(AuthSlotStatus {
                    slot: slot.into(),
                    status: AuthStatus::Unauthenticated,
                    method_id: None,
                    identity: None,
                    expires_at: None,
                    detail: None,
                });
            }
        }
        // Include any custom endpoints added by the user.
        for (slot, c) in &creds.slots {
            if !known.contains(&slot.as_str()) {
                slots.push(AuthSlotStatus {
                    slot: slot.clone(),
                    status: AuthStatus::Authenticated,
                    method_id: Some(c.method_id.clone()),
                    identity: c.identity.clone().or_else(|| c.base_url.clone()),
                    expires_at: None,
                    detail: None,
                });
            }
        }
        let any_auth = slots.iter().any(|s| s.status == AuthStatus::Authenticated);
        Ok(AccountAuthReport {
            status: if any_auth {
                AuthStatus::Authenticated
            } else {
                AuthStatus::Unauthenticated
            },
            slots,
        })
    }

    async fn auth_start(&self, params: AuthStartParams) -> Result<AuthStep, RpcError> {
        let step_id = format!("{}:{}", params.slot, params.method_id);
        match (params.slot.as_str(), params.method_id.as_str()) {
            ("ollama", "local") => Ok(AuthStep::Form {
                step_id,
                title: "Connect Local Ollama".into(),
                description: Some("Enter your local Ollama OpenAI-compatible endpoint URL.".into()),
                fields: vec![FormField {
                    name: "base_url".into(),
                    label: "Ollama Base URL".into(),
                    kind: FormFieldKind::Url,
                    required: true,
                    placeholder: Some("http://127.0.0.1:11434/v1".into()),
                    default_value: Some("http://127.0.0.1:11434/v1".into()),
                    options: vec![],
                }],
            }),
            (slot, "api_key") => Ok(AuthStep::Form {
                step_id,
                title: format!("Configure {slot} API Key"),
                description: Some("Stored privately inside this isolated Pi account directory.".into()),
                fields: vec![FormField {
                    name: "api_key".into(),
                    label: format!("{} API Key", slot.to_uppercase()),
                    kind: FormFieldKind::Secret,
                    required: true,
                    placeholder: Some("sk-...".into()),
                    default_value: None,
                    options: vec![],
                }],
            }),
            _ => Err(RpcError::invalid_params(format!(
                "unsupported pi auth slot/method: {}/{}",
                params.slot, params.method_id
            ))),
        }
    }

    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError> {
        let Some((slot, method_id)) = params.step_id.split_once(':') else {
            return Err(RpcError::invalid_params("invalid step_id"));
        };
        let mut creds = load_creds(&params.account_dir);
        let identity = match (slot, method_id) {
            ("ollama", "local") => {
                let url = normalize_ollama_v1_url(
                    params
                        .payload
                        .get("base_url")
                        .and_then(Value::as_str)
                        .unwrap_or("http://127.0.0.1:11434/v1"),
                );
                creds.slots.insert(
                    slot.to_owned(),
                    PiSlotCred {
                        method_id: method_id.to_owned(),
                        api_key: None,
                        base_url: Some(url.clone()),
                        identity: Some(url.clone()),
                    },
                );
                url
            }
            (_, "api_key") => {
                let key = params
                    .payload
                    .get("api_key")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .trim()
                    .to_owned();
                if key.is_empty() {
                    return Err(RpcError::invalid_params("api_key is required"));
                }
                let masked = format!(
                    "{}...{}",
                    &key[..key.len().min(6)],
                    &key[key.len().saturating_sub(4)..]
                );
                creds.slots.insert(
                    slot.to_owned(),
                    PiSlotCred {
                        method_id: method_id.to_owned(),
                        api_key: Some(key),
                        base_url: None,
                        identity: Some(masked.clone()),
                    },
                );
                masked
            }
            _ => return Err(RpcError::invalid_params("invalid step_id")),
        };

        save_creds(&params.account_dir, &creds)?;
        let _ = write_models_json(&params.account_dir, &creds, None).await;

        Ok(AuthStep::Done {
            status: AuthStatus::Authenticated,
            identity: Some(identity),
            message: Some(format!("Saved `{slot}` credentials for Pi account")),
        })
    }

    async fn auth_logout(&self, params: AuthLogoutParams) -> Result<Value, RpcError> {
        let mut creds = load_creds(&params.account_dir);
        match params.slot {
            Some(slot) => {
                creds.slots.remove(&slot);
            }
            None => creds.slots.clear(),
        }
        save_creds(&params.account_dir, &creds)?;
        let _ = write_models_json(&params.account_dir, &creds, None).await;
        Ok(json!({ "ok": true }))
    }

    async fn limits_get(&self, params: AccountDirParams) -> Result<LimitsGetResult, RpcError> {
        let creds = load_creds(&params.account_dir);
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        let mut meters = Vec::new();

        if let Some(or) = creds.slots.get("openrouter")
            && let Some(key) = &or.api_key
        {
            let fetched = fetch_openrouter_meters(key, &now).await;
            if !fetched.is_empty() {
                meters.extend(fetched);
            } else {
                let mut m = QuotaMeter::new(
                    "openrouter_credits",
                    "OpenRouter Credits",
                    QuotaKind::PrepaidBalance,
                    now.clone(),
                );
                m.slot = Some("openrouter".into());
                m.unit = "usd".into();
                meters.push(m);
            }
        }

        if creds.slots.contains_key("ollama") {
            let mut m = QuotaMeter::new(
                "ollama_local",
                "Ollama (Local)",
                QuotaKind::Unlimited,
                now.clone(),
            );
            m.slot = Some("ollama".into());
            m.unit = "local".into();
            m.used_ratio = Some(0.0);
            meters.push(m);
        }

        for (slot, c) in &creds.slots {
            if slot == "openrouter" || slot == "ollama" {
                continue;
            }
            let is_local = c.method_id == "custom_endpoint"
                && c.base_url
                    .as_deref()
                    .is_some_and(|u| u.contains("127.0.0.1") || u.contains("localhost"));
            let mut m = QuotaMeter::new(
                format!("{slot}_slot"),
                if is_local {
                    format!("{slot} (Local)")
                } else {
                    format!("{slot} API")
                },
                if is_local {
                    QuotaKind::Unlimited
                } else {
                    QuotaKind::PayAsYouGo
                },
                now.clone(),
            );
            m.slot = Some(slot.clone());
            m.unit = if is_local { "local".into() } else { "usd".into() };
            if is_local {
                m.used_ratio = Some(0.0);
            }
            meters.push(m);
        }

        let billing_model = if creds.slots.contains_key("openrouter") {
            BillingModel::PrepaidCredits
        } else if creds.slots.len() == 1 && creds.slots.contains_key("ollama") {
            BillingModel::Local
        } else if !creds.slots.is_empty() {
            BillingModel::PayAsYouGo
        } else {
            BillingModel::Unknown
        };

        Ok(LimitsGetResult {
            authenticated: !creds.slots.is_empty(),
            plan: (!creds.slots.is_empty()).then(|| PlanInfo {
                tier_id: None,
                display_name: Some("Pi Multi-Provider".into()),
                billing_model,
                extra_usage_enabled: None,
            }),
            meters,
            cache_ttl_secs: Some(300),
        })
    }

    async fn models_list(&self, params: AccountDirParams) -> Result<ModelsListResult, RpcError> {
        let creds = load_creds(&params.account_dir);
        let mut models = Vec::new();

        let pi_full = ["low", "medium", "high", "xhigh", "max"];
        let pi_full_vec: Vec<String> = pi_full.iter().map(|&s| s.into()).collect();
        let pi_full_map = omni_protocol::build_effort_map(&pi_full, true, Some("off"), None, None);
        let pi_none_map = omni_protocol::build_effort_map(&[], true, Some("off"), None, None);

        if let Some(ollama) = creds.slots.get("ollama") {
            let base = ollama
                .base_url
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434/v1");
            for m in discover_ollama_models(base).await {
                models.push(ModelDescriptor {
                    id: format!("ollama/{}", m.id),
                    name: format!("Ollama: {}", m.id),
                    slot: Some("ollama".into()),
                    efforts: if m.thinking { pi_full_vec.clone() } else { vec![] },
                    effort_map: if m.thinking {
                        pi_full_map.clone()
                    } else {
                        pi_none_map.clone()
                    },
                    supports_vision: m.vision,
                    supports_thinking: m.thinking,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }

        for (slot, c) in &creds.slots {
            if c.method_id == "custom_endpoint"
                && let Some(base_url) = &c.base_url
            {
                for id in discover_openai_compat_models(base_url, c.api_key.as_deref()).await {
                    models.push(ModelDescriptor {
                        id: format!("{slot}/{id}"),
                        name: format!("{slot}: {id}"),
                        slot: Some(slot.clone()),
                        efforts: pi_full_vec.clone(),
                        effort_map: pi_full_map.clone(),
                        supports_vision: false,
                        supports_thinking: true,
                        supports_fast_mode: false,
                        fast_mode_note: None,
                    });
                }
            }
        }

        // Sync models.json so `pi --mode rpc` sees live local models immediately.
        let _ = write_models_json(&params.account_dir, &creds, None).await;

        // Live OpenRouter catalog via `/api/v1/models/user` (includes private/workspace models
        // & real vision/reasoning capabilities), falling back to curated defaults if offline.
        if let Some(or_cred) = creds.slots.get("openrouter") {
            let live_or = match &or_cred.api_key {
                Some(key) => fetch_openrouter_models(key).await,
                None => Vec::new(),
            };
            if !live_or.is_empty() {
                for orm in live_or {
                    models.push(ModelDescriptor {
                        id: format!("openrouter/{}", orm.id),
                        name: format!("{} (OpenRouter)", orm.name),
                        slot: Some("openrouter".into()),
                        efforts: if orm.reasoning {
                            pi_full_vec.clone()
                        } else {
                            vec![]
                        },
                        effort_map: if orm.reasoning {
                            pi_full_map.clone()
                        } else {
                            pi_none_map.clone()
                        },
                        supports_vision: orm.vision,
                        supports_thinking: orm.reasoning,
                        supports_fast_mode: false,
                        fast_mode_note: None,
                    });
                }
            } else {
                for (id, name) in [
                    ("openrouter/anthropic/claude-sonnet-4.5", "Claude Sonnet 4.5 (OpenRouter)"),
                    ("openrouter/anthropic/claude-opus-4.6", "Claude Opus 4.6 (OpenRouter)"),
                    ("openrouter/openai/gpt-5", "GPT-5 (OpenRouter)"),
                    ("openrouter/google/gemini-2.5-pro", "Gemini 2.5 Pro (OpenRouter)"),
                    ("openrouter/x-ai/grok-4", "Grok 4 (OpenRouter)"),
                    ("openrouter/deepseek/deepseek-r1", "DeepSeek R1 (OpenRouter)"),
                ] {
                    models.push(ModelDescriptor {
                        id: id.into(),
                        name: name.into(),
                        slot: Some("openrouter".into()),
                        efforts: pi_full_vec.clone(),
                        effort_map: pi_full_map.clone(),
                        supports_vision: true,
                        supports_thinking: true,
                        supports_fast_mode: false,
                        fast_mode_note: None,
                    });
                }
            }
        }
        if creds.slots.contains_key("anthropic") {
            for (id, name) in [
                ("anthropic/claude-opus-4-6", "Claude Opus 4.6 (API)"),
                ("anthropic/claude-sonnet-4-6", "Claude Sonnet 4.6 (API)"),
                ("anthropic/claude-haiku-4-5", "Claude Haiku 4.5 (API)"),
            ] {
                let is_haiku = id.contains("haiku");
                models.push(ModelDescriptor {
                    id: id.into(),
                    name: name.into(),
                    slot: Some("anthropic".into()),
                    efforts: if is_haiku { vec![] } else { pi_full_vec.clone() },
                    effort_map: if is_haiku {
                        pi_none_map.clone()
                    } else {
                        pi_full_map.clone()
                    },
                    supports_vision: true,
                    supports_thinking: !is_haiku,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }
        if creds.slots.contains_key("openai") {
            for (id, name) in [
                ("openai/gpt-5", "GPT-5 (API)"),
                ("openai/o4-mini", "o4-mini (API)"),
            ] {
                models.push(ModelDescriptor {
                    id: id.into(),
                    name: name.into(),
                    slot: Some("openai".into()),
                    efforts: pi_full_vec.clone(),
                    effort_map: pi_full_map.clone(),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }
        if creds.slots.contains_key("google") {
            for (id, name) in [
                ("google/gemini-2.5-pro", "Gemini 2.5 Pro (API)"),
                ("google/gemini-2.5-flash", "Gemini 2.5 Flash (API)"),
            ] {
                models.push(ModelDescriptor {
                    id: id.into(),
                    name: name.into(),
                    slot: Some("google".into()),
                    efforts: pi_full_vec.clone(),
                    effort_map: pi_full_map.clone(),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }
        if creds.slots.contains_key("xai") {
            models.push(ModelDescriptor {
                id: "xai/grok-4".into(),
                name: "Grok 4 (xAI API)".into(),
                slot: Some("xai".into()),
                efforts: pi_full_vec.clone(),
                effort_map: pi_full_map.clone(),
                supports_vision: true,
                supports_thinking: true,
                supports_fast_mode: false,
                fast_mode_note: None,
            });
        }
        if creds.slots.contains_key("groq") {
            models.push(ModelDescriptor {
                id: "groq/llama-3.3-70b-versatile".into(),
                name: "Llama 3.3 70B (Groq)".into(),
                slot: Some("groq".into()),
                efforts: vec![],
                effort_map: pi_none_map,
                supports_vision: false,
                supports_thinking: false,
                supports_fast_mode: false,
                fast_mode_note: None,
            });
        }
        if creds.slots.contains_key("deepseek") {
            models.push(ModelDescriptor {
                id: "deepseek/deepseek-reasoner".into(),
                name: "DeepSeek Reasoner (API)".into(),
                slot: Some("deepseek".into()),
                efforts: pi_full_vec,
                effort_map: pi_full_map,
                supports_vision: false,
                supports_thinking: true,
                supports_fast_mode: false,
                fast_mode_note: None,
            });
        }

        let custom_model_hints = build_pi_custom_hints(&creds);
        Ok(ModelsListResult {
            models,
            allows_custom_models: !creds.slots.is_empty(),
            custom_model_hints,
            cache_ttl_secs: Some(180),
        })
    }

    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError> {
        let _ = find_pi()
            .ok_or_else(|| RpcError::internal("`pi` CLI not found on PATH or ~/bin/pi"))?;
        let creds = load_creds(&params.account_dir);
        write_models_json(&params.account_dir, &creds, Some(&params.model)).await?;
        // Earlier versions wrote MCP server settings (headers and env can hold secrets) to a
        // file nothing reads; do not leave it behind.
        let _ = fs::remove_file(agent_dir(&params.account_dir).join("mcp.json"));
        let warning = mcp_warning(&params.mcp_servers);
        let env = pi_env(&params.account_dir, &creds);

        let exe = std::env::current_exe()
            .map_err(|e| RpcError::internal(e.to_string()))?
            .display()
            .to_string();

        let mapped_effort = params.effort.as_deref().map(map_pi_thinking);
        let mut args = vec![
            "--acp-bridge".into(),
            "--account-dir".into(),
            params.account_dir.clone(),
            "--model".into(),
            params.model.clone(),
        ];
        if let Some(effort) = &mapped_effort {
            args.push("--effort".into());
            args.push(effort.clone());
        }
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

        Ok(SpawnSpec {
            command: exe,
            args,
            env,
            cwd: Some(params.cwd),
            system_prompt_applied: true,
            acp_model_config_id: Some("model".into()),
            acp_model_value: Some(params.model),
            acp_effort_config_id: mapped_effort.as_ref().map(|_| "effort".into()),
            acp_effort_value: mapped_effort,
            warning,
        })
    }
}

fn map_pi_thinking(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "none" | "off" => "off".into(),
        other => other.to_owned(),
    }
}

struct OpenRouterModelInfo {
    id: String,
    name: String,
    vision: bool,
    reasoning: bool,
}

async fn fetch_openrouter_models(api_key: &str) -> Vec<OpenRouterModelInfo> {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()
    else {
        return Vec::new();
    };
    for url in [
        "https://openrouter.ai/api/v1/models/user",
        "https://openrouter.ai/api/v1/models",
    ] {
        let Ok(resp) = client.get(url).bearer_auth(api_key).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(body) = resp.json::<Value>().await else {
            continue;
        };
        let Some(arr) = body.get("data").and_then(Value::as_array) else {
            continue;
        };
        let parsed: Vec<OpenRouterModelInfo> = arr
            .iter()
            .filter_map(|item| {
                let id = item.get("id").and_then(Value::as_str)?.trim().to_owned();
                if id.is_empty() {
                    return None;
                }
                let name = item
                    .get("name")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or(&id)
                    .to_owned();
                let vision = item
                    .pointer("/architecture/input_modalities")
                    .and_then(Value::as_array)
                    .is_some_and(|mods| mods.iter().any(|v| v.as_str() == Some("image")));
                let reasoning = item
                    .get("supported_parameters")
                    .and_then(Value::as_array)
                    .is_some_and(|params| {
                        params.iter().any(|v| {
                            matches!(v.as_str(), Some("reasoning" | "include_reasoning"))
                        })
                    });
                Some(OpenRouterModelInfo {
                    id,
                    name,
                    vision,
                    reasoning,
                })
            })
            .collect();
        if !parsed.is_empty() {
            return parsed;
        }
    }
    Vec::new()
}

fn build_pi_custom_hints(creds: &PiCreds) -> Vec<omni_protocol::CustomModelHint> {
    let mut hints = Vec::new();
    if creds.slots.contains_key("openrouter") {
        hints.push(omni_protocol::CustomModelHint {
            prefix: "openrouter/".into(),
            label: "OpenRouter (any public, private, or :variant model)".into(),
            placeholder: "openrouter/org/private-model".into(),
            slot: Some("openrouter".into()),
        });
    }
    if creds.slots.contains_key("ollama") {
        hints.push(omni_protocol::CustomModelHint {
            prefix: "ollama/".into(),
            label: "Ollama (any local tag)".into(),
            placeholder: "ollama/qwen3.5:latest".into(),
            slot: Some("ollama".into()),
        });
    }
    for (slot, cred) in &creds.slots {
        if cred.method_id == "custom_endpoint" {
            hints.push(omni_protocol::CustomModelHint {
                prefix: format!("{slot}/"),
                label: format!("{slot} (any custom endpoint model)"),
                placeholder: format!("{slot}/model-id"),
                slot: Some(slot.clone()),
            });
        }
    }
    for (slot, label, example) in [
        ("anthropic", "Anthropic API", "anthropic/claude-sonnet-4-6"),
        ("openai", "OpenAI API", "openai/gpt-5"),
        ("google", "Google Gemini API", "google/gemini-2.5-pro"),
        ("xai", "xAI API", "xai/grok-4"),
        ("groq", "Groq API", "groq/llama-3.3-70b-versatile"),
        ("deepseek", "DeepSeek API", "deepseek/deepseek-reasoner"),
    ] {
        if creds.slots.contains_key(slot) {
            hints.push(omni_protocol::CustomModelHint {
                prefix: format!("{slot}/"),
                label: label.into(),
                placeholder: example.into(),
                slot: Some(slot.into()),
            });
        }
    }
    hints
}

async fn fetch_openrouter_meters(api_key: &str, now: &str) -> Vec<QuotaMeter> {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
    else {
        return Vec::new();
    };
    let Ok(resp) = client
        .get("https://openrouter.ai/api/v1/auth/key")
        .bearer_auth(api_key)
        .send()
        .await
    else {
        return Vec::new();
    };
    if !resp.status().is_success() {
        return Vec::new();
    }
    let Ok(body) = resp.json::<Value>().await else {
        return Vec::new();
    };
    let Some(data) = body.get("data") else {
        return Vec::new();
    };
    let usage = data.get("usage").and_then(Value::as_f64);
    let limit = data.get("limit").and_then(Value::as_f64);
    let remaining = data
        .get("limit_remaining")
        .and_then(Value::as_f64)
        .or_else(|| match (limit, usage) {
            (Some(l), Some(u)) => Some((l - u).max(0.0)),
            _ => None,
        });
    let used_ratio = match (usage, limit) {
        (Some(u), Some(l)) if l > 0.0 => Some((u / l).clamp(0.0, 1.0)),
        _ => None,
    };
    let is_free = data.get("is_free_tier").and_then(Value::as_bool) == Some(true);

    let mut meters = Vec::new();
    let mut main = QuotaMeter::new(
        "openrouter_credits",
        if is_free {
            "OpenRouter (Free Tier)"
        } else {
            "OpenRouter Credits"
        },
        QuotaKind::PrepaidBalance,
        now,
    );
    main.slot = Some("openrouter".into());
    main.unit = "usd".into();
    main.used = usage;
    main.limit = limit;
    main.remaining = remaining;
    main.used_ratio = used_ratio;
    main.state = if remaining.is_some_and(|r| r <= 0.0) {
        MeterState::Exhausted
    } else {
        MeterState::Active
    };
    meters.push(main);

    if let Some(daily) = data.get("usage_daily").and_then(Value::as_f64)
        && daily > 0.0
    {
        let mut m = QuotaMeter::new(
            "openrouter_daily",
            "OpenRouter Daily Spend",
            QuotaKind::SpendCap,
            now,
        );
        m.slot = Some("openrouter".into());
        m.unit = "usd".into();
        m.window_secs = Some(86_400);
        m.used = Some(daily);
        meters.push(m);
    }

    if is_free {
        let mut rpd = QuotaMeter::new(
            "openrouter_free_rpd",
            "OpenRouter Free Model Ceiling",
            QuotaKind::RateLimit,
            now,
        );
        rpd.slot = Some("openrouter".into());
        rpd.scope = QuotaScope::Feature {
            feature: "free_models".into(),
        };
        rpd.rate_dimension = Some("rpd".into());
        rpd.unit = "requests".into();
        rpd.limit = Some(50.0);
        meters.push(rpd);
    }

    meters
}

// ---- Bare-bones ACP v1 Bridge over `pi --mode rpc` ----

struct PiRpcConn {
    stdin: Mutex<ChildStdin>,
    pending: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, RpcError>>>>>,
    turn_done: Arc<Mutex<Option<oneshot::Sender<Result<SessionPromptResult, RpcError>>>>>,
    session_id: Arc<Mutex<String>>,
    next_id: AtomicI64,
}

impl PiRpcConn {
    async fn start(
        account_dir: &str,
        cwd: &str,
        model_spec: &str,
        effort: Option<&str>,
        system_prompt_file: Option<&(bool, PathBuf)>,
        resume_session_id: Option<&str>,
        out_tx: mpsc::UnboundedSender<String>,
    ) -> Result<Arc<Self>, RpcError> {
        let bin = find_pi().ok_or_else(|| RpcError::internal("`pi` binary not found"))?;
        let creds = load_creds(account_dir);
        let env = pi_env(account_dir, &creds);

        let mut args = vec![
            "--mode".to_owned(),
            "rpc".to_owned(),
            "--session-dir".to_owned(),
            sessions_dir(account_dir).display().to_string(),
            "--no-extensions".to_owned(),
            "--no-skills".to_owned(),
            "--no-prompt-templates".to_owned(),
            "--no-themes".to_owned(),
            "--no-context-files".to_owned(),
            "--offline".to_owned(),
        ];
        let (prov, model_id) = split_provider_model(model_spec);
        if let Some(p) = prov {
            args.push("--provider".into());
            args.push(p);
        }
        args.push("--model".into());
        args.push(model_id);
        if let Some(eff) = effort
            && !eff.is_empty()
        {
            args.push("--thinking".into());
            args.push(eff.to_owned());
        }
        if let Some((is_overwrite, path)) = system_prompt_file {
            args.push(if *is_overwrite {
                "--system-prompt".into()
            } else {
                "--append-system-prompt".into()
            });
            args.push(path.display().to_string());
        }
        if let Some(sid) = resume_session_id {
            args.push("--session-id".into());
            args.push(sid.to_owned());
        }

        let mut child = Command::new(&bin)
            .args(&args)
            .current_dir(cwd)
            .envs(&env)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| RpcError::internal(format!("failed to start pi rpc: {e}")))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| RpcError::internal("missing pi stdin"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| RpcError::internal("missing pi stdout"))?;
        let stderr = child.stderr.take();

        let stderr_tail: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
        if let Some(stderr) = stderr {
            let tail = Arc::clone(&stderr_tail);
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    let t = line.trim();
                    if !t.is_empty() {
                        eprintln!("[pi-rpc] {t}");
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

        let pending: Arc<Mutex<HashMap<String, oneshot::Sender<Result<Value, RpcError>>>>> =
            Arc::new(Mutex::new(HashMap::new()));
        let turn_done: Arc<Mutex<Option<oneshot::Sender<Result<SessionPromptResult, RpcError>>>>> =
            Arc::new(Mutex::new(None));
        let session_id = Arc::new(Mutex::new(
            resume_session_id
                .map(ToOwned::to_owned)
                .unwrap_or_else(|| format!("pi_{}", uuid::Uuid::new_v4().simple())),
        ));

        let p_clone = Arc::clone(&pending);
        let d_clone = Arc::clone(&turn_done);
        let s_clone = Arc::clone(&session_id);
        let err_clone = Arc::clone(&stderr_tail);

        tokio::spawn(async move {
            let _child = child;
            let mut lines = BufReader::new(stdout).lines();
            let mut acc_usage = TurnUsage::default();
            let mut saw_usage = false;
            let mut last_stop_reason = "end_turn".to_owned();
            let mut last_error: Option<String> = None;

            while let Ok(Some(line)) = lines.next_line().await {
                let Ok(val) = serde_json::from_str::<Value>(&line) else {
                    continue;
                };
                let ev_type = val.get("type").and_then(Value::as_str).unwrap_or("");

                if ev_type == "response" {
                    if let Some(id) = val.get("id").and_then(Value::as_str)
                        && let Some(tx) = p_clone.lock().await.remove(id)
                    {
                        if val.get("success").and_then(Value::as_bool) == Some(false) {
                            let msg = val
                                .get("error")
                                .and_then(Value::as_str)
                                .unwrap_or("pi rpc command failed");
                            let _ = tx.send(Err(RpcError::internal(msg)));
                        } else {
                            let _ = tx.send(Ok(val.get("data").cloned().unwrap_or(Value::Null)));
                        }
                    }
                    continue;
                }

                let sid = s_clone.lock().await.clone();

                match ev_type {
                    "agent_start" => {
                        acc_usage = TurnUsage::default();
                        saw_usage = false;
                        last_stop_reason = "end_turn".to_owned();
                        last_error = None;
                    }
                    "message_update" => {
                        if let Some(ae) = val.get("assistantMessageEvent") {
                            let ae_type = ae.get("type").and_then(Value::as_str).unwrap_or("");
                            match ae_type {
                                "thinking_delta" => {
                                    if let Some(delta) = ae.get("delta").and_then(Value::as_str) {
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
                                }
                                "text_delta" => {
                                    if let Some(delta) = ae.get("delta").and_then(Value::as_str) {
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
                                _ => {}
                            }
                        }
                    }
                    "tool_execution_start" => {
                        let call_id = val
                            .get("toolCallId")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_owned();
                        let name = val
                            .get("toolName")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_owned();
                        let args = val.get("args").cloned().unwrap_or(Value::Null);
                        let kind = match name.as_str() {
                            "read" | "ls" | "find" => ToolKind::Read,
                            "edit" | "write" => ToolKind::Edit,
                            "grep" => ToolKind::Search,
                            "bash" | "powershell" => ToolKind::Execute,
                            _ => ToolKind::Other,
                        };
                        emit_acp_update(
                            &out_tx,
                            &sid,
                            AcpSessionUpdate::ToolCall {
                                tool_call_id: call_id,
                                title: name,
                                kind,
                                status: ToolStatus::InProgress,
                                raw_input: args,
                                locations: vec![],
                                content: vec![],
                            },
                        );
                    }
                    "tool_execution_end" => {
                        let call_id = val
                            .get("toolCallId")
                            .and_then(Value::as_str)
                            .unwrap_or("tool")
                            .to_owned();
                        let name = val
                            .get("toolName")
                            .and_then(Value::as_str)
                            .map(ToOwned::to_owned);
                        let is_err = val.get("isError").and_then(Value::as_bool).unwrap_or(false);
                        let text_out = val
                            .pointer("/result/content")
                            .and_then(Value::as_array)
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|b| b.get("text").and_then(Value::as_str))
                                    .collect::<Vec<_>>()
                                    .join("\n")
                            })
                            .unwrap_or_default();
                        emit_acp_update(
                            &out_tx,
                            &sid,
                            AcpSessionUpdate::ToolCallUpdate {
                                tool_call_id: call_id,
                                title: name,
                                kind: None,
                                status: Some(if is_err {
                                    ToolStatus::Failed
                                } else {
                                    ToolStatus::Completed
                                }),
                                raw_input: None,
                                raw_output: Some(if text_out.is_empty() {
                                    val.get("result").cloned().unwrap_or(Value::Null)
                                } else {
                                    Value::String(text_out)
                                }),
                                locations: None,
                                content: None,
                            },
                        );
                    }
                    "turn_end" => {
                        if let Some(u) = val.pointer("/message/usage") {
                            let inp = u.get("input").and_then(Value::as_u64).unwrap_or(0);
                            let outp = u.get("output").and_then(Value::as_u64).unwrap_or(0);
                            let cr = u.get("cacheRead").and_then(Value::as_u64).unwrap_or(0);
                            if inp > 0 || outp > 0 {
                                saw_usage = true;
                                acc_usage.input_tokens =
                                    Some(acc_usage.input_tokens.unwrap_or(0) + inp);
                                acc_usage.output_tokens =
                                    Some(acc_usage.output_tokens.unwrap_or(0) + outp);
                                if cr > 0 {
                                    acc_usage.cached_input_tokens =
                                        Some(acc_usage.cached_input_tokens.unwrap_or(0) + cr);
                                }
                            }
                        }
                        if let Some(sr) = val.pointer("/message/stopReason").and_then(Value::as_str)
                        {
                            if sr == "error" {
                                let msg = val
                                    .pointer("/message/errorMessage")
                                    .and_then(Value::as_str)
                                    .unwrap_or("pi model returned an error");
                                last_error = Some(msg.to_owned());
                            }
                            last_stop_reason = match sr {
                                "aborted" | "cancelled" => "cancelled".into(),
                                "length" | "max_tokens" => "max_tokens".into(),
                                _ => "end_turn".into(),
                            };
                        }
                    }
                    "agent_end" => {
                        if let Some(tx) = d_clone.lock().await.take() {
                            if let Some(err) = last_error.take() {
                                let _ = tx.send(Err(RpcError::internal(err)));
                            } else {
                                let _ = tx.send(Ok(SessionPromptResult {
                                    stop_reason: last_stop_reason.clone(),
                                    usage: saw_usage.then(|| acc_usage.clone()),
                                    meta: None,
                                }));
                            }
                        }
                    }
                    _ => {}
                }
            }

            let detail = err_clone.lock().await.join(" | ");
            let exit_msg = if detail.is_empty() {
                "pi rpc exited unexpectedly".to_owned()
            } else {
                format!("pi rpc exited: {detail}")
            };
            if let Some(tx) = d_clone.lock().await.take() {
                let _ = tx.send(Err(RpcError::internal(exit_msg.clone())));
            }
            for (_, tx) in p_clone.lock().await.drain() {
                let _ = tx.send(Err(RpcError::internal(exit_msg.clone())));
            }
        });

        let conn = Arc::new(Self {
            stdin: Mutex::new(stdin),
            pending,
            turn_done,
            session_id,
            next_id: AtomicI64::new(1),
        });

        // Fetch the actual pi sessionId via get_state so Omni stores the exact native ID.
        if let Ok(state) = conn.command("get_state", json!({})).await
            && let Some(sid) = state.get("sessionId").and_then(Value::as_str)
        {
            *conn.session_id.lock().await = sid.to_owned();
        }

        Ok(conn)
    }

    async fn command(&self, cmd_type: &str, mut body: Value) -> Result<Value, RpcError> {
        let id = format!("omni_{}", self.next_id.fetch_add(1, Ordering::Relaxed));
        if let Some(obj) = body.as_object_mut() {
            obj.insert("id".into(), Value::String(id.clone()));
            obj.insert("type".into(), Value::String(cmd_type.to_owned()));
        }
        let mut line = serde_json::to_string(&body).map_err(|e| RpcError::internal(e.to_string()))?;
        line.push('\n');

        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);
        {
            let mut stdin = self.stdin.lock().await;
            stdin
                .write_all(line.as_bytes())
                .await
                .map_err(|e| RpcError::internal(e.to_string()))?;
            let _ = stdin.flush().await;
        }
        tokio::time::timeout(Duration::from_secs(30), rx)
            .await
            .map_err(|_| RpcError::internal(format!("pi rpc `{cmd_type}` timed out")))?
            .map_err(|_| RpcError::internal("pi rpc closed"))?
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

fn emit_acp_update(out_tx: &mpsc::UnboundedSender<String>, sid: &str, update: AcpSessionUpdate) {
    let notif = RpcNotification::new(
        acp_method::SESSION_UPDATE,
        serde_json::to_value(SessionUpdateParams {
            session_id: sid.to_owned(),
            update,
            meta: None,
        })
        .ok(),
    );
    if let Ok(line) = serde_json::to_string(&notif) {
        let _ = out_tx.send(line);
    }
}

fn flag_val(args: &[String], flag: &str) -> Option<String> {
    args.windows(2).find(|w| w[0] == flag).map(|w| w[1].clone())
}

struct PiBridge {
    account_dir: String,
    model: String,
    effort: Option<String>,
    system_prompt_file: Option<(bool, PathBuf)>,
    conn: Option<Arc<PiRpcConn>>,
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

    let system_prompt_file = flag_val(args, "--system-prompt-file")
        .map(|p| (true, PathBuf::from(p)))
        .or_else(|| flag_val(args, "--append-system-prompt-file").map(|p| (false, PathBuf::from(p))));

    let bridge = Arc::new(Mutex::new(PiBridge {
        account_dir: flag_val(args, "--account-dir").unwrap_or_else(|| ".".into()),
        model: flag_val(args, "--model").unwrap_or_default(),
        effort: flag_val(args, "--effort"),
        system_prompt_file,
        conn: None,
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
                let conn = bridge.lock().await.conn.clone();
                if let Some(c) = conn {
                    let _ = c.command("abort", json!({})).await;
                }
            }
            Ok(RpcMessage::Request(req)) => {
                let b = Arc::clone(&bridge);
                let tx = out_tx.clone();
                tokio::spawn(async move {
                    let resp = handle_acp_req(b, req).await;
                    if let Ok(encoded) = serde_json::to_string(&resp) {
                        let _ = tx.send(encoded);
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

async fn handle_acp_req(bridge: Arc<Mutex<PiBridge>>, req: RpcRequest) -> RpcResponse {
    match req.method.as_str() {
        acp_method::INITIALIZE => {
            let res = InitializeResult {
                protocol_version: ACP_PROTOCOL_VERSION,
                agent_capabilities: json!({
                    "loadSession": true,
                    "systemPrompt": { "append": true, "mode": { "override": true } }
                }),
                agent_info: Some(ImplementationInfo {
                    name: "omni-pi-bridge".into(),
                    version: env!("CARGO_PKG_VERSION").into(),
                    title: Some("Omni Bare-Bones Pi ACP Bridge".into()),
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
            let mut b = bridge.lock().await;
            let conn = match PiRpcConn::start(
                &b.account_dir,
                &p.cwd,
                &b.model,
                b.effort.as_deref(),
                b.system_prompt_file.as_ref(),
                None,
                b.out_tx.clone(),
            )
            .await
            {
                Ok(c) => c,
                Err(e) => return RpcResponse::err(req.id, e),
            };
            let sid = conn.session_id.lock().await.clone();
            b.conn = Some(conn);
            RpcResponse::ok(
                req.id,
                serde_json::to_value(SessionNewResult {
                    session_id: sid,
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
            let mut b = bridge.lock().await;
            let conn = match PiRpcConn::start(
                &b.account_dir,
                &p.cwd,
                &b.model,
                b.effort.as_deref(),
                b.system_prompt_file.as_ref(),
                Some(&p.session_id),
                b.out_tx.clone(),
            )
            .await
            {
                Ok(c) => c,
                Err(e) => return RpcResponse::err(req.id, e),
            };
            b.conn = Some(conn);
            RpcResponse::ok(
                req.id,
                serde_json::to_value(SessionLoadResult {
                    config_options: vec![],
                    meta: None,
                })
                .unwrap(),
            )
        }

        acp_method::SESSION_SET_CONFIG_OPTION => {
            let p: SessionSetConfigOptionParams =
                match serde_json::from_value(req.params.unwrap_or(Value::Null)) {
                    Ok(p) => p,
                    Err(e) => {
                        return RpcResponse::err(req.id, RpcError::invalid_params(e.to_string()));
                    }
                };
            let conn = {
                let mut b = bridge.lock().await;
                if p.config_id == "model" {
                    b.model = p.value.clone();
                } else if p.config_id == "effort" {
                    b.effort = (!p.value.is_empty()).then_some(p.value.clone());
                }
                b.conn.clone()
            };
            if let Some(c) = conn {
                if p.config_id == "model" {
                    let (prov, mid) = split_provider_model(&p.value);
                    let mut body = json!({ "modelId": mid });
                    if let Some(pr) = prov {
                        body["provider"] = Value::String(pr);
                    }
                    if let Err(err) = c.command("set_model", body).await {
                        return RpcResponse::err(req.id, err);
                    }
                } else if p.config_id == "effort" && !p.value.is_empty() {
                    let level = map_pi_thinking(&p.value);
                    let _ = c
                        .command("set_thinking_level", json!({ "level": level }))
                        .await;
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
            let text = prompt_text(&p.prompt);

            let conn = {
                let b = bridge.lock().await;
                b.conn.clone()
            };
            let Some(c) = conn else {
                return RpcResponse::err(req.id, RpcError::internal("pi session not initialized"));
            };

            let (tx, rx) = oneshot::channel();
            *c.turn_done.lock().await = Some(tx);

            if let Err(err) = c.command("prompt", json!({ "message": text })).await {
                *c.turn_done.lock().await = None;
                return RpcResponse::err(req.id, err);
            }

            match rx.await {
                Ok(Ok(result)) => RpcResponse::ok(req.id, serde_json::to_value(result).unwrap()),
                Ok(Err(err)) => RpcResponse::err(req.id, err),
                Err(_) => RpcResponse::err(req.id, RpcError::internal("pi turn ended abruptly")),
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
            let conn = bridge.lock().await.conn.clone();
            let Some(c) = conn else {
                return RpcResponse::err(req.id, RpcError::internal("pi session not initialized"));
            };
            // Pi accepts `steer` while idle too, but then only delivers it with the next prompt.
            // shortcut: a steer landing in the instant between Pi's last queue check and its
            // `agent_end` still waits for the next prompt; chain on `queue_update` if that bites.
            if c.turn_done.lock().await.is_none() {
                return RpcResponse::err(req.id, RpcError::internal("no pi turn to steer"));
            }
            match c
                .command("steer", json!({ "message": prompt_text(&p.prompt) }))
                .await
            {
                Ok(_) => RpcResponse::ok(req.id, json!({})),
                Err(err) => RpcResponse::err(req.id, err),
            }
        }

        other => RpcResponse::err(req.id, RpcError::method_not_found(other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_servers_are_reported_not_silently_dropped() {
        assert_eq!(mcp_warning(&[]), None);
        let servers: Vec<McpServerConfig> = serde_json::from_value(json!([
            { "name": "docs", "command": "docs-mcp" },
            { "name": "tickets", "url": "https://example.test/mcp" }
        ]))
        .unwrap();
        let warning = mcp_warning(&servers).unwrap();
        assert!(warning.contains("docs, tickets"), "{warning}");
    }

    #[tokio::test]
    async fn write_models_json_registers_private_openrouter_model_and_hints() {
        let tmp = std::env::temp_dir().join(format!("omni_pi_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let dir = tmp.display().to_string();

        let mut creds = PiCreds::default();
        creds.slots.insert(
            "openrouter".into(),
            PiSlotCred {
                method_id: "api_key".into(),
                api_key: Some("sk-or-v1-test".into()),
                base_url: None,
                identity: Some("sk-or-...test".into()),
            },
        );

        write_models_json(&dir, &creds, Some("openrouter/acme-private/secret-v1"))
            .await
            .unwrap();

        let cfg: Value = serde_json::from_str(
            &std::fs::read_to_string(tmp.join("agent").join("models.json")).unwrap(),
        )
        .unwrap();
        assert_eq!(
            cfg["providers"]["openrouter"]["baseUrl"].as_str(),
            Some("https://openrouter.ai/api/v1")
        );
        let models = cfg["providers"]["openrouter"]["models"].as_array().unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models[0]["id"].as_str(), Some("acme-private/secret-v1"));

        let hints = build_pi_custom_hints(&creds);
        assert!(hints.iter().any(|h| h.prefix == "openrouter/"));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
