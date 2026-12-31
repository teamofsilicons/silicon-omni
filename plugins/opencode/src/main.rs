//! Out-of-process OpenCode plugin for Omni.
//!
//! Supports multiple isolated accounts (`XDG_CONFIG_HOME` / `XDG_DATA_HOME` per account),
//! multiple auth slots inside a single account (OpenRouter, Anthropic API key, OpenAI/Codex,
//! Google API key, local Ollama endpoint), live OpenRouter credit balance meters,
//! Ollama `/api/tags` discovery, and direct `opencode acp` spawning.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::Utc;
use omni_plugin_sdk::{
    PluginHandler,
    oauth::{
        AuthSessionStore, CapturedOAuthUrl, CliAuthSession, extract_redirect_uri,
        extract_submitted_callback, replay_local_redirect, resolve_local_redirect_url,
    },
    serve_stdio,
};
use omni_protocol::{
    AccountAuthReport, AccountDirParams, ActionScope, AuthLogoutParams, AuthMethodDescriptor,
    AuthMethodKind, AuthSlotStatus, AuthStartParams, AuthStatus, AuthStep, AuthSubmitParams,
    BillingModel, DiscardSessionParams, FormField, FormFieldKind, LimitsGetResult, MeterState, ModelDescriptor,
    ModelsListResult, OAuthCallback, PlanInfo, PluginActionDescriptor, PluginHealth,
    PrepareSpawnParams, QuotaKind, QuotaMeter, QuotaScope, RpcError, RunActionParams,
    RunActionResult, SpawnSpec, SystemPromptMode,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::process::Command;
use tokio::sync::{Mutex, OnceCell};

#[tokio::main]
async fn main() -> std::io::Result<()> {
    serve_stdio(OpenCodePlugin::new()).await
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct OpenCodeCreds {
    #[serde(default)]
    slots: BTreeMap<String, SlotCred>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SlotCred {
    method_id: String,
    #[serde(default)]
    api_key: Option<String>,
    #[serde(default)]
    base_url: Option<String>,
    #[serde(default)]
    identity: Option<String>,
}

fn creds_path(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("opencode_creds.json")
}

fn load_creds(account_dir: &str) -> OpenCodeCreds {
    fs::read_to_string(creds_path(account_dir))
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_creds(account_dir: &str, creds: &OpenCodeCreds) -> Result<(), RpcError> {
    fs::create_dir_all(account_dir).map_err(|e| RpcError::internal(e.to_string()))?;
    let bytes = serde_json::to_vec_pretty(creds).map_err(|e| RpcError::internal(e.to_string()))?;
    fs::write(creds_path(account_dir), bytes).map_err(|e| RpcError::internal(e.to_string()))?;
    Ok(())
}

fn find_opencode() -> Option<PathBuf> {
    // Prefer `~/.opencode/bin/opencode` (v2 installer) over older Homebrew/PATH installs.
    if let Ok(home) = std::env::var("HOME") {
        let cand = Path::new(&home).join(".opencode/bin/opencode");
        if cand.is_file() {
            return Some(cand);
        }
    }
    if let Ok(path) = std::env::var("PATH") {
        for dir in path.split(':').filter(|s| !s.is_empty()) {
            let cand = Path::new(dir).join("opencode");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

static OPENCODE_IS_V2: OnceCell<bool> = OnceCell::const_new();

async fn is_opencode_v2(bin: &Path) -> bool {
    *OPENCODE_IS_V2
        .get_or_init(|| async {
            let Ok(out) = Command::new(bin).arg("--version").output().await else {
                return true;
            };
            let ver = String::from_utf8_lossy(&out.stdout).to_lowercase();
            ver.contains("v2.") || ver.trim_start().starts_with("2.")
        })
        .await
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

fn format_opencode_free_name(id: &str) -> String {
    let raw = id.strip_prefix("opencode/").unwrap_or(id);
    let words: Vec<String> = raw
        .split('-')
        .filter(|w| !w.is_empty())
        .map(|w| {
            let mut ch = w.chars();
            match ch.next() {
                Some(first) => format!("{}{}", first.to_ascii_uppercase(), ch.as_str()),
                None => String::new(),
            }
        })
        .collect();
    if words.is_empty() {
        id.to_owned()
    } else {
        format!("{} (OpenCode)", words.join(" "))
    }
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

async fn discover_ollama_models(base_url: &str) -> Vec<(String, bool, bool)> {
    let base = base_url
        .trim_end_matches("/v1")
        .trim_end_matches('/');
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
                    let name = m.get("name").and_then(Value::as_str)?.to_owned();
                    let caps = m
                        .get("capabilities")
                        .and_then(Value::as_array)
                        .map(|arr| {
                            arr.iter()
                                .filter_map(Value::as_str)
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                    let vision = caps.contains(&"vision");
                    let thinking = caps.contains(&"thinking");
                    Some((name, vision, thinking))
                })
                .collect()
        })
        .unwrap_or_default()
}

fn isolated_env(account_dir: &str, creds: &OpenCodeCreds) -> BTreeMap<String, String> {
    let root = Path::new(account_dir);
    let config_home = root.join("config");
    let data_home = root.join("data");
    let state_home = root.join("state");
    let _ = fs::create_dir_all(config_home.join("opencode"));
    let _ = fs::create_dir_all(data_home.join("opencode"));
    let _ = fs::create_dir_all(&state_home);

    let mut env = BTreeMap::new();
    env.insert("XDG_CONFIG_HOME".into(), config_home.display().to_string());
    env.insert("XDG_DATA_HOME".into(), data_home.display().to_string());
    env.insert("XDG_STATE_HOME".into(), state_home.display().to_string());
    env.insert(
        "OPENCODE_CONFIG".into(),
        config_home.join("opencode/opencode.json").display().to_string(),
    );
    // Bare-bones flags: prevent importing ambient Claude Code skills/prompts, default plugins,
    // LSP downloads, or auto-updates.
    env.insert("OPENCODE_DISABLE_CLAUDE_CODE".into(), "1".into());
    env.insert("OPENCODE_DISABLE_CLAUDE_CODE_PROMPT".into(), "1".into());
    env.insert("OPENCODE_DISABLE_CLAUDE_CODE_SKILLS".into(), "1".into());
    env.insert("OPENCODE_DISABLE_DEFAULT_PLUGINS".into(), "1".into());
    env.insert("OPENCODE_DISABLE_AUTOUPDATE".into(), "1".into());
    env.insert("OPENCODE_DISABLE_LSP_DOWNLOAD".into(), "1".into());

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
                    env.insert("GOOGLE_GENERATIVE_AI_API_KEY".into(), key.clone());
                }
                "xai" => {
                    env.insert("XAI_API_KEY".into(), key.clone());
                }
                _ => {}
            }
        }
        if slot == "ollama"
            && let Some(url) = &cred.base_url
        {
            env.insert("OLLAMA_HOST".into(), url.clone());
        }
    }
    env
}

/// Write bare-bones isolated `opencode.json` disabling ambient MCPs, plugins, and
/// extra instructions, and storing any custom system prompt in a private file.
#[allow(clippy::too_many_arguments)]
fn write_opencode_config(
    account_dir: &str,
    creds: &OpenCodeCreds,
    model: Option<&str>,
    session_id: Option<&str>,
    system_prompt: Option<&omni_protocol::SystemPromptConfig>,
    permission_mode: &omni_protocol::PermissionMode,
    ollama_models: &[String],
    known_cli_models: &[String],
) -> Result<(), RpcError> {
    let cfg_dir = Path::new(account_dir).join("config").join("opencode");
    fs::create_dir_all(&cfg_dir).map_err(|e| RpcError::internal(e.to_string()))?;

    let mut config = serde_json::Map::new();
    config.insert(
        "$schema".into(),
        Value::String("https://opencode.ai/config.json".into()),
    );
    // Explicitly empty out ambient MCP servers, plugins, and instructions so only
    // what the consumer app supplies via ACP is active.
    config.insert("mcp".into(), json!({}));
    config.insert("plugin".into(), json!([]));
    config.insert("instructions".into(), json!([]));
    config.insert("autoupdate".into(), Value::Bool(false));
    let perm_str = match permission_mode {
        omni_protocol::PermissionMode::AllowAll => "allow",
        omni_protocol::PermissionMode::Forward => "ask",
        omni_protocol::PermissionMode::DenyAll => "deny",
    };
    config.insert("permission".into(), Value::String(perm_str.into()));
    if let Some(m) = model {
        config.insert("model".into(), Value::String(m.to_owned()));
    }

    let mut providers = serde_json::Map::new();
    if let Some(ollama) = creds.slots.get("ollama") {
        let base_url = normalize_ollama_v1_url(
            ollama
                .base_url
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434/v1"),
        );
        // OpenCode requires explicit `provider.ollama.models` entries; without them it silently
        // falls back to `opencode/big-pickle`.
        let mut model_map = serde_json::Map::new();
        for name in ollama_models {
            model_map.insert(name.clone(), json!({ "name": name }));
        }
        if let Some(m) = model
            && let Some(stripped) = m.strip_prefix("ollama/")
        {
            model_map
                .entry(stripped.to_owned())
                .or_insert_with(|| json!({ "name": stripped }));
        }
        providers.insert(
            "ollama".into(),
            json!({
                "npm": "@ai-sdk/openai-compatible",
                "name": "Ollama (Local)",
                "options": { "baseURL": base_url },
                "models": Value::Object(model_map)
            }),
        );
    }
    for (slot, cred) in &creds.slots {
        if cred.method_id == "custom_endpoint"
            && let Some(base_url) = &cred.base_url
        {
            let mut opts = serde_json::Map::new();
            opts.insert("baseURL".into(), Value::String(base_url.clone()));
            if let Some(key) = &cred.api_key {
                opts.insert("apiKey".into(), Value::String(key.clone()));
            }
            let mut model_map = serde_json::Map::new();
            if let Some(m) = model
                && let Some(stripped) = m.strip_prefix(&format!("{slot}/"))
            {
                model_map.insert(stripped.to_owned(), json!({ "name": stripped }));
            }
            providers.insert(
                slot.clone(),
                json!({
                    "npm": "@ai-sdk/openai-compatible",
                    "name": slot,
                    "options": Value::Object(opts),
                    "models": Value::Object(model_map)
                }),
            );
        }
    }
    // Support arbitrary / private / variant models (e.g. `openrouter/my-org/private-model`
    // or `openrouter/anthropic/claude-opus-4.6:nitro`) by merging a partial model entry into
    // OpenCode's built-in provider block whenever the requested slug isn't in the default CLI catalog.
    if let Some(m) = model
        && let Some((slot, slug)) = m.split_once('/')
        && !slug.is_empty()
        && !providers.contains_key(slot)
        && matches!(slot, "openrouter" | "anthropic" | "openai" | "google" | "xai")
        && !known_cli_models.iter().any(|known| known == m)
    {
        providers.insert(
            slot.to_owned(),
            json!({
                "models": {
                    slug: {
                        "name": slug
                    }
                }
            }),
        );
    }
    if !providers.is_empty() {
        config.insert("provider".into(), Value::Object(providers));
    }

    if let Some(sp) = system_prompt
        && !sp.text.is_empty()
    {
        let prompts_dir = cfg_dir.join("prompts");
        fs::create_dir_all(&prompts_dir).map_err(|e| RpcError::internal(e.to_string()))?;
        let fname: String = session_id
            .unwrap_or("default")
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .collect();
        let prompt_path = prompts_dir.join(format!("{fname}.md"));
        fs::write(&prompt_path, &sp.text).map_err(|e| RpcError::internal(e.to_string()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&prompt_path, fs::Permissions::from_mode(0o600));
        }
        if sp.mode == SystemPromptMode::Overwrite || sp.mode == SystemPromptMode::Append {
            config.insert(
                "instructions".into(),
                json!([prompt_path.display().to_string()]),
            );
        }
    }

    let bytes = serde_json::to_vec_pretty(&Value::Object(config))
        .map_err(|e| RpcError::internal(e.to_string()))?;
    fs::write(cfg_dir.join("opencode.json"), bytes)
        .map_err(|e| RpcError::internal(e.to_string()))?;
    Ok(())
}

struct OpenCodePlugin {
    auth_sessions: AuthSessionStore<CliAuthSession>,
    /// Short-lived cache of `opencode models --standalone` stdout lines keyed by `account_dir`.
    cli_models_cache: Mutex<HashMap<String, (Instant, Vec<String>)>>,
    health_cache: Mutex<Option<(Instant, PluginHealth)>>,
}

impl OpenCodePlugin {
    fn new() -> Self {
        Self {
            auth_sessions: AuthSessionStore::new(),
            cli_models_cache: Mutex::new(HashMap::new()),
            health_cache: Mutex::new(None),
        }
    }

    async fn invalidate_models_cache(&self, account_dir: &str) {
        self.cli_models_cache.lock().await.remove(account_dir);
    }

    async fn query_cli_models(
        &self,
        account_dir: &str,
        creds: &OpenCodeCreds,
        force_refresh: bool,
    ) -> Vec<String> {
        const TTL: Duration = Duration::from_secs(20);
        if !force_refresh {
            let cache = self.cli_models_cache.lock().await;
            if let Some((at, lines)) = cache.get(account_dir)
                && at.elapsed() < TTL
            {
                return lines.clone();
            }
        }
        let Some(bin) = find_opencode() else {
            return Vec::new();
        };
        let env = isolated_env(account_dir, creds);
        let v2 = is_opencode_v2(&bin).await;
        let mut cmd = Command::new(&bin);
        cmd.arg("models");
        if v2 {
            cmd.arg("--standalone");
        }
        cmd.envs(&env);

        let lines = match tokio::time::timeout(Duration::from_secs(20), cmd.output()).await {
            Ok(Ok(out)) if out.status.success() => String::from_utf8_lossy(&out.stdout)
                .lines()
                .map(|l| l.trim().to_owned())
                .filter(|id| !id.is_empty() && !id.contains(' ') && id.contains('/'))
                .collect::<Vec<_>>(),
            _ => Vec::new(),
        };

        if !lines.is_empty() {
            self.cli_models_cache
                .lock()
                .await
                .insert(account_dir.to_owned(), (Instant::now(), lines.clone()));
        }
        lines
    }
}

#[async_trait]
impl PluginHandler for OpenCodePlugin {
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
        let Some(bin) = find_opencode() else {
            return Ok(PluginHealth {
                ready: false,
                harness_installed: false,
                harness_version: None,
                harness_path: None,
                message: Some(
                    "opencode CLI not found on PATH (install: curl -fsSL https://opencode.ai/install | bash)".into(),
                ),
                cache_ttl_secs: Some(30),
            });
        };
        let h = omni_plugin_sdk::harness_health(&bin, "OpenCode ACP harness ready").await;
        *self.health_cache.lock().await = Some((Instant::now(), h.clone()));
        Ok(h)
    }

    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![
            PluginActionDescriptor {
                id: "add_custom_endpoint".into(),
                label: "Add Custom OpenAI-Compatible Endpoint".into(),
                description: Some("Register any local vLLM / LM Studio / MLX / custom server into this OpenCode account".into()),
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
                label: "Probe Models".into(),
                description: Some("Discover live OpenCode and local Ollama models".into()),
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
                    return Err(RpcError::invalid_params("provider_id and base_url are required"));
                }
                let mut creds = load_creds(&dir);
                creds.slots.insert(
                    provider_id.clone(),
                    SlotCred {
                        method_id: "custom_endpoint".into(),
                        api_key,
                        base_url: Some(base_url.clone()),
                        identity: Some(base_url.clone()),
                    },
                );
                save_creds(&dir, &creds)?;
                self.invalidate_models_cache(&dir).await;
                let _ = write_opencode_config(
                    &dir,
                    &creds,
                    None,
                    None,
                    None,
                    &omni_protocol::PermissionMode::AllowAll,
                    &[],
                    &[],
                );
                Ok(RunActionResult {
                    ok: true,
                    message: format!("Registered custom endpoint `{provider_id}` -> {base_url}"),
                    data: json!({ "providerId": provider_id, "baseUrl": base_url }),
                })
            }
            "probe_models" => {
                self.invalidate_models_cache(&dir).await;
                let res = self.models_list(AccountDirParams { account_dir: dir, force: true }).await?;
                Ok(RunActionResult {
                    ok: true,
                    message: format!("Discovered {} models", res.models.len()),
                    data: serde_json::to_value(res.models).unwrap_or(Value::Null),
                })
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown opencode action `{other}`"
            ))),
        }
    }

    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError> {
        Ok(vec![
            AuthMethodDescriptor {
                slot: "openrouter".into(),
                method_id: "api_key".into(),
                label: "OpenRouter API Key".into(),
                description: Some("Access Claude, GPT, Gemini, DeepSeek, and 300+ models via OpenRouter".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "anthropic".into(),
                method_id: "api_key".into(),
                label: "Anthropic API Key".into(),
                description: Some("Direct Claude API access inside OpenCode".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "api_key".into(),
                label: "OpenAI API Key".into(),
                description: Some("Direct OpenAI / Codex API access inside OpenCode".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "oauth".into(),
                label: "OpenAI / Codex Subscription (OAuth)".into(),
                description: Some("Sign in with ChatGPT/Codex via OpenCode browser OAuth (auto-detects local redirect)".into()),
                kind: AuthMethodKind::OAuth,
            },
            AuthMethodDescriptor {
                slot: "openai".into(),
                method_id: "device_code".into(),
                label: "OpenAI / Codex Device Code".into(),
                description: Some("Sign in with ChatGPT/Codex using a one-time device code".into()),
                kind: AuthMethodKind::DeviceCode,
            },
            AuthMethodDescriptor {
                slot: "google".into(),
                method_id: "api_key".into(),
                label: "Google Gemini API Key".into(),
                description: Some("Direct Gemini API key inside OpenCode".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "xai".into(),
                method_id: "api_key".into(),
                label: "xAI (Grok) API Key".into(),
                description: Some("Direct Grok API key inside OpenCode".into()),
                kind: AuthMethodKind::ApiKey,
            },
            AuthMethodDescriptor {
                slot: "ollama".into(),
                method_id: "local".into(),
                label: "Local Ollama Server".into(),
                description: Some("Connect to local Ollama models (no API key needed)".into()),
                kind: AuthMethodKind::LocalEndpoint,
            },
        ])
    }

    async fn auth_status(&self, params: AccountDirParams) -> Result<AccountAuthReport, RpcError> {
        let creds = load_creds(&params.account_dir);
        let mut slots = Vec::new();
        let known_slots = ["openrouter", "anthropic", "openai", "google", "xai", "ollama"];
        for slot in known_slots {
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
            ("openai", "oauth") => {
                let bin = find_opencode()
                    .ok_or_else(|| RpcError::internal("`opencode` CLI not found on PATH"))?;
                let mut env = isolated_env(&params.account_dir, &load_creds(&params.account_dir));
                env.remove("OPENAI_API_KEY");

                let v2 = is_opencode_v2(&bin).await;
                let args: Vec<&str> = if v2 {
                    vec![
                        "auth",
                        "login",
                        "--standalone",
                        "openai",
                        "--method",
                        "chatgpt-browser",
                    ]
                } else {
                    vec![
                        "auth",
                        "login",
                        "-p",
                        "openai",
                        "-m",
                        "ChatGPT Pro/Plus (browser)",
                    ]
                };

                let session = CliAuthSession::spawn(
                    &bin.display().to_string(),
                    &args,
                    &env,
                    &params.account_dir,
                )?;

                let captured = session
                    .wait_for_oauth_url(Duration::from_secs(15), |u| {
                        u.contains("auth.openai.com") || u.contains("openai.com")
                    })
                    .await;

                let url = match captured {
                    Ok(CapturedOAuthUrl::AlreadyCompleted) => {
                        let mut creds = load_creds(&params.account_dir);
                        creds.slots.insert(
                            "openai".into(),
                            SlotCred {
                                method_id: "oauth".into(),
                                api_key: None,
                                base_url: None,
                                identity: Some("opencode-oauth".into()),
                            },
                        );
                        save_creds(&params.account_dir, &creds)?;
                        let _ = write_opencode_config(
                            &params.account_dir,
                            &creds,
                            None,
                            None,
                            None,
                            &omni_protocol::PermissionMode::AllowAll,
                            &[],
                            &[],
                        );
                        return Ok(AuthStep::Done {
                            status: AuthStatus::Authenticated,
                            identity: Some("opencode-oauth".into()),
                            message: Some("Signed in to OpenAI via OpenCode".into()),
                        });
                    }
                    Ok(CapturedOAuthUrl::Found { url, .. }) => url,
                    Err(err) => {
                        session.cancel().await;
                        return Err(err);
                    }
                };

                let uid = format!("openai:oauth:{}", uuid::Uuid::new_v4());
                let redirect_uri = extract_redirect_uri(&url);
                let step = AuthStep::OAuth {
                    step_id: uid.clone(),
                    title: "Sign in to OpenAI via OpenCode".into(),
                    description: Some(
                        "Open the link below to authorize OpenAI/Codex inside this isolated OpenCode account. Omni detects completion automatically once your browser redirects."
                            .into(),
                    ),
                    authorize_url: url,
                    callback: OAuthCallback::LocalRedirect {
                        redirect_uri,
                        poll_interval_ms: 1500,
                        paste_prompt: Some(
                            "Paste the http://localhost:1455/auth/callback?... redirect URL or code (only needed if signing in from another device or remote server)"
                                .into(),
                        ),
                    },
                };
                session.set_step(step.clone()).await;
                let evicted = self
                    .auth_sessions
                    .insert(uid, params.account_dir, session)
                    .await;
                for old in evicted {
                    old.cancel().await;
                }
                Ok(step)
            }
            ("openai", "device_code") => {
                let bin = find_opencode()
                    .ok_or_else(|| RpcError::internal("`opencode` CLI not found on PATH"))?;
                let mut env = isolated_env(&params.account_dir, &load_creds(&params.account_dir));
                env.remove("OPENAI_API_KEY");

                let v2 = is_opencode_v2(&bin).await;
                let args: Vec<&str> = if v2 {
                    vec![
                        "auth",
                        "login",
                        "--standalone",
                        "openai",
                        "--method",
                        "chatgpt-headless",
                    ]
                } else {
                    vec![
                        "auth",
                        "login",
                        "-p",
                        "openai",
                        "-m",
                        "ChatGPT Pro/Plus (headless)",
                    ]
                };

                let session = CliAuthSession::spawn(
                    &bin.display().to_string(),
                    &args,
                    &env,
                    &params.account_dir,
                )?;

                let captured = match session.wait_for_device_code(Duration::from_secs(15)).await {
                    Ok(c) => c,
                    Err(err) => {
                        session.cancel().await;
                        return Err(err);
                    }
                };

                let uid = format!("openai:device_code:{}", uuid::Uuid::new_v4());
                let step = AuthStep::DeviceCode {
                    step_id: uid.clone(),
                    title: "OpenCode Device Code Login".into(),
                    description: Some(
                        "Open the link below and enter this one-time code. Omni will detect completion automatically."
                            .into(),
                    ),
                    verification_uri: captured.verification_uri,
                    user_code: captured.user_code,
                    poll_interval_ms: 2000,
                };
                session.set_step(step.clone()).await;
                let evicted = self
                    .auth_sessions
                    .insert(uid, params.account_dir, session)
                    .await;
                for old in evicted {
                    old.cancel().await;
                }
                Ok(step)
            }
            (slot, "api_key") => Ok(AuthStep::Form {
                step_id,
                title: format!("Configure {slot} API Key"),
                description: Some(format!(
                    "Stored privately inside this Omni account's isolated directory ({}).",
                    params.account_dir
                )),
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
                "unsupported opencode auth slot/method: {}/{}",
                params.slot, params.method_id
            ))),
        }
    }

    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError> {
        if params.step_id.starts_with("openai:oauth:")
            || params.step_id.starts_with("openai:device_code:")
        {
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
                    message: Some("Cancelled OpenCode OAuth sign-in".into()),
                });
            }

            let Some(session) = self.auth_sessions.get(&params.step_id).await else {
                let creds = load_creds(&params.account_dir);
                if creds.slots.contains_key("openai") {
                    return Ok(AuthStep::Done {
                        status: AuthStatus::Authenticated,
                        identity: Some("opencode-oauth".into()),
                        message: Some("Signed in to OpenAI via OpenCode".into()),
                    });
                }
                return Err(RpcError::invalid_params(
                    "OpenCode login session expired — please start sign-in again",
                ));
            };

            if let Some(raw) = extract_submitted_callback(&params.payload) {
                let auth_url = session.authorize_url().await;
                let replay_url =
                    resolve_local_redirect_url(&raw, auth_url.as_deref()).ok_or_else(|| {
                        RpcError::invalid_params(
                            "Paste the full http://localhost:1455/auth/callback?... redirect URL from your browser",
                        )
                    })?;
                replay_local_redirect(&replay_url).await?;
                let _ = session.wait_for_exit(Duration::from_secs(15)).await;
            }

            if let Some(ex) = session.exit_outcome().await {
                self.auth_sessions.remove(&params.step_id).await;
                if ex.success {
                    let mut creds = load_creds(&params.account_dir);
                    let method = if params.step_id.starts_with("openai:device_code:") {
                        "device_code"
                    } else {
                        "oauth"
                    };
                    creds.slots.insert(
                        "openai".into(),
                        SlotCred {
                            method_id: method.into(),
                            api_key: None,
                            base_url: None,
                            identity: Some("opencode-oauth".into()),
                        },
                    );
                    save_creds(&params.account_dir, &creds)?;
                    self.invalidate_models_cache(&params.account_dir).await;
                    let _ = write_opencode_config(
                        &params.account_dir,
                        &creds,
                        None,
                        None,
                        None,
                        &omni_protocol::PermissionMode::AllowAll,
                        &[],
                        &[],
                    );
                    return Ok(AuthStep::Done {
                        status: AuthStatus::Authenticated,
                        identity: Some("opencode-oauth".into()),
                        message: Some("Signed in to OpenAI via OpenCode".into()),
                    });
                }
                let detail = session.combined_output().await;
                return Err(RpcError::internal(if detail.is_empty() {
                    format!("OpenCode sign-in failed (exit {:?})", ex.code)
                } else {
                    detail
                }));
            }

            return session
                .step()
                .await
                .ok_or_else(|| RpcError::internal("missing active OpenCode OAuth step"));
        }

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
                    SlotCred {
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
                let masked = format!("{}...{}", &key[..key.len().min(6)], &key[key.len().saturating_sub(4)..]);
                creds.slots.insert(
                    slot.to_owned(),
                    SlotCred {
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
        self.invalidate_models_cache(&params.account_dir).await;
        let ollama_models = if let Some(ol) = creds.slots.get("ollama") {
            let base = ol
                .base_url
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434/v1");
            discover_ollama_models(base)
                .await
                .into_iter()
                .map(|(n, _, _)| n)
                .collect()
        } else {
            Vec::new()
        };
        let _ = write_opencode_config(
            &params.account_dir,
            &creds,
            None,
            None,
            None,
            &omni_protocol::PermissionMode::AllowAll,
            &ollama_models,
            &[],
        );

        Ok(AuthStep::Done {
            status: AuthStatus::Authenticated,
            identity: Some(identity),
            message: Some(format!("Saved `{slot}` credentials for OpenCode account")),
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
        self.invalidate_models_cache(&params.account_dir).await;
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

        for slot in ["anthropic", "openai", "google", "xai"] {
            if let Some(c) = creds.slots.get(slot) {
                let is_oauth = c.method_id == "oauth" || c.method_id == "device_code";
                let mut m = QuotaMeter::new(
                    format!("{slot}_slot"),
                    if is_oauth {
                        format!("{slot} Subscription (via OpenCode)")
                    } else {
                        format!("{slot} API")
                    },
                    if is_oauth {
                        QuotaKind::Unknown
                    } else {
                        QuotaKind::PayAsYouGo
                    },
                    now.clone(),
                );
                m.slot = Some(slot.into());
                m.unit = "usd".into();
                meters.push(m);
            }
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
                display_name: Some("OpenCode Multi-Slot".into()),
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

        // Discover local Ollama models live if configured.
        let mut ollama_names = Vec::new();
        let oc_efforts = ["low", "medium", "high", "xhigh", "max"];
        let oc_none_fb = Some(("minimal", "Uses OpenCode minimal effort"));
        if let Some(ollama) = creds.slots.get("ollama") {
            let base = ollama
                .base_url
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434/v1");
            for (name, vision, thinking) in discover_ollama_models(base).await {
                ollama_names.push(name.clone());
                models.push(ModelDescriptor {
                    id: format!("ollama/{name}"),
                    name: format!("Ollama: {name}"),
                    slot: Some("ollama".into()),
                    efforts: if thinking {
                        oc_efforts.iter().map(|&s| s.into()).collect()
                    } else {
                        vec![]
                    },
                    effort_map: if thinking {
                        omni_protocol::build_effort_map(&oc_efforts, false, None, oc_none_fb, None)
                    } else {
                        omni_protocol::build_effort_map(&[], true, None, None, None)
                    },
                    supports_vision: vision,
                    supports_thinking: thinking,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }

        // Keep opencode.json synced with discovered Ollama models.
        if !ollama_names.is_empty() {
            let _ = write_opencode_config(
                &params.account_dir,
                &creds,
                None,
                None,
                None,
                &omni_protocol::PermissionMode::AllowAll,
                &ollama_names,
                &[],
            );
        }

        // If OpenRouter is authenticated, fetch the live user-accessible catalog from
        // `/api/v1/models/user` (includes private/workspace models & real vision/reasoning metadata).
        if let Some(or_cred) = creds.slots.get("openrouter")
            && let Some(key) = &or_cred.api_key
        {
            for orm in fetch_openrouter_models(key).await {
                let full_id = format!("openrouter/{}", orm.id);
                if !models.iter().any(|m| m.id == full_id) {
                    models.push(ModelDescriptor {
                        id: full_id,
                        name: format!("{} (OpenRouter)", orm.name),
                        slot: Some("openrouter".into()),
                        efforts: if orm.reasoning {
                            oc_efforts.iter().map(|&s| s.into()).collect()
                        } else {
                            vec![]
                        },
                        effort_map: if orm.reasoning {
                            omni_protocol::build_effort_map(
                                &oc_efforts,
                                false,
                                None,
                                oc_none_fb,
                                None,
                            )
                        } else {
                            omni_protocol::build_effort_map(&[], true, None, None, None)
                        },
                        supports_vision: orm.vision,
                        supports_thinking: orm.reasoning,
                        supports_fast_mode: false,
                        fast_mode_note: None,
                    });
                }
            }
        }

        // Query `opencode models --standalone` (cached per account dir) keeping both
        // authenticated provider slots and OpenCode's built-in free `opencode/*` models
        // (e.g. `opencode/big-pickle`) so users can choose them intentionally.
        let cli_models = self
            .query_cli_models(&params.account_dir, &creds, params.force)
            .await;
        let cli_empty = cli_models.is_empty();
        for id in cli_models {
            let slot = id.split('/').next().unwrap_or("");
            if slot != "opencode" && !creds.slots.contains_key(slot) {
                continue;
            }
            if !models.iter().any(|m| m.id == id) {
                let display = if slot == "opencode" {
                    format_opencode_free_name(&id)
                } else {
                    id.clone()
                };
                models.push(ModelDescriptor {
                    id: id.clone(),
                    name: display,
                    slot: Some(slot.to_owned()),
                    efforts: oc_efforts.iter().map(|&s| s.into()).collect(),
                    effort_map: omni_protocol::build_effort_map(
                        &oc_efforts,
                        false,
                        None,
                        oc_none_fb,
                        None,
                    ),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }

        // Helpful defaults for authenticated slots if CLI returned nothing.
        if models.is_empty() {
            let fallback_map =
                omni_protocol::build_effort_map(&oc_efforts, false, None, oc_none_fb, None);
            let fallback_efforts: Vec<String> = oc_efforts.iter().map(|&s| s.into()).collect();
            if creds.slots.contains_key("openrouter") {
                for (id, name) in [
                    ("openrouter/anthropic/claude-sonnet-4.5", "Claude Sonnet 4.5 (OpenRouter)"),
                    ("openrouter/openai/gpt-5", "GPT-5 (OpenRouter)"),
                    ("openrouter/google/gemini-2.5-pro", "Gemini 2.5 Pro (OpenRouter)"),
                    ("openrouter/x-ai/grok-4", "Grok 4 (OpenRouter)"),
                ] {
                    models.push(ModelDescriptor {
                        id: id.into(),
                        name: name.into(),
                        slot: Some("openrouter".into()),
                        efforts: fallback_efforts.clone(),
                        effort_map: fallback_map.clone(),
                        supports_vision: true,
                        supports_thinking: true,
                        supports_fast_mode: false,
                        fast_mode_note: None,
                    });
                }
            }
            if creds.slots.contains_key("anthropic") {
                models.push(ModelDescriptor {
                    id: "anthropic/claude-sonnet-4-5".into(),
                    name: "Claude Sonnet 4.5 (API)".into(),
                    slot: Some("anthropic".into()),
                    efforts: fallback_efforts.clone(),
                    effort_map: fallback_map.clone(),
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
            if creds.slots.contains_key("openai") {
                models.push(ModelDescriptor {
                    id: "openai/gpt-5".into(),
                    name: "GPT-5 (OpenAI API)".into(),
                    slot: Some("openai".into()),
                    efforts: fallback_efforts,
                    effort_map: fallback_map,
                    supports_vision: true,
                    supports_thinking: true,
                    supports_fast_mode: false,
                    fast_mode_note: None,
                });
            }
        }

        let custom_model_hints = build_opencode_custom_hints(&creds);
        Ok(ModelsListResult {
            models,
            allows_custom_models: true,
            custom_model_hints,
            cache_ttl_secs: Some(if cli_empty { 15 } else { 180 }),
        })
    }

    /// OpenCode keeps all conversations in one database, so only it can delete one.
    async fn discard_session(&self, params: DiscardSessionParams) -> Result<Value, RpcError> {
        let bin = find_opencode().ok_or_else(|| RpcError::internal("opencode binary not found"))?;
        let v2 = is_opencode_v2(&bin).await;
        let env = isolated_env(&params.account_dir, &load_creds(&params.account_dir));
        // Omni asks for the rest again if these ten seconds are not enough.
        let until = Instant::now() + Duration::from_secs(10);
        let (mut gone, mut discarded) = (Vec::new(), false);
        for id in std::iter::once(&params.native_session_id).chain(&params.also) {
            if id.starts_with('-') {
                return Err(RpcError::invalid_params("not an OpenCode session ID"));
            }
            let mut cmd = Command::new(&bin);
            cmd.args(["session", "delete", id]).envs(&env).stdin(Stdio::null()).kill_on_drop(true);
            if v2 {
                cmd.arg("--standalone");
            }
            let left = until.saturating_duration_since(Instant::now());
            let Ok(Ok(out)) = tokio::time::timeout(left, cmd.output()).await else { break };
            let said = [out.stdout, out.stderr].concat();
            if out.status.success() {
                discarded |= *id == params.native_session_id;
            } else if !String::from_utf8_lossy(&said).contains("Session not found") {
                continue;
            }
            gone.push(id);
        }
        if gone.is_empty() {
            return Err(RpcError::internal("OpenCode could not delete the session"));
        }
        Ok(json!({ "discarded": discarded, "all": gone }))
    }

    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError> {
        let bin = find_opencode()
            .ok_or_else(|| RpcError::internal("opencode binary not found on PATH"))?;
        let creds = load_creds(&params.account_dir);
        let ollama_models = if let Some(ol) = creds.slots.get("ollama") {
            let base = ol
                .base_url
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434/v1");
            discover_ollama_models(base)
                .await
                .into_iter()
                .map(|(n, _, _)| n)
                .collect()
        } else {
            Vec::new()
        };
        let known_cli = self
            .cli_models_cache
            .lock()
            .await
            .get(&params.account_dir)
            .map(|(_, lines)| lines.clone())
            .unwrap_or_default();
        write_opencode_config(
            &params.account_dir,
            &creds,
            Some(&params.model),
            Some(&params.session_id),
            params.system_prompt.as_ref(),
            &params.permission_mode,
            &ollama_models,
            &known_cli,
        )?;
        let env = isolated_env(&params.account_dir, &creds);
        let acp_effort_value = params.effort.as_deref().map(|raw| match raw.trim().to_lowercase().as_str() {
            "none" | "off" => "minimal".into(),
            other => other.to_owned(),
        });

        Ok(SpawnSpec {
            command: bin.display().to_string(),
            args: vec!["acp".into()],
            env,
            cwd: Some(params.cwd),
            system_prompt_applied: params.system_prompt.is_some(),
            acp_model_config_id: Some("model".into()),
            acp_model_value: Some(params.model),
            acp_effort_config_id: acp_effort_value.as_ref().map(|_| "effort".into()),
            acp_effort_value,
            warning: None,
        })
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

fn build_opencode_custom_hints(creds: &OpenCodeCreds) -> Vec<omni_protocol::CustomModelHint> {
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
    if hints.is_empty() {
        hints.push(omni_protocol::CustomModelHint {
            prefix: "opencode/".into(),
            label: "OpenCode model ID".into(),
            placeholder: "openrouter/org/model-id".into(),
            slot: None,
        });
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
        let mut m = QuotaMeter::new("openrouter_daily", "OpenRouter Daily Spend", QuotaKind::SpendCap, now);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_opencode_config_registers_private_openrouter_and_variant_models() {
        let tmp = std::env::temp_dir().join(format!("omni_oc_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&tmp).unwrap();
        let dir = tmp.display().to_string();

        let mut creds = OpenCodeCreds::default();
        creds.slots.insert(
            "openrouter".into(),
            SlotCred {
                method_id: "api_key".into(),
                api_key: Some("sk-or-v1-test".into()),
                base_url: None,
                identity: Some("sk-or-...test".into()),
            },
        );
        creds.slots.insert(
            "ollama".into(),
            SlotCred {
                method_id: "local".into(),
                api_key: None,
                base_url: Some("http://127.0.0.1:11434/v1".into()),
                identity: Some("http://127.0.0.1:11434/v1".into()),
            },
        );

        let known = vec!["openrouter/openai/gpt-5".to_owned()];

        // Private / unlisted model with variant suffix gets merged into provider.openrouter.models.
        write_opencode_config(
            &dir,
            &creds,
            Some("openrouter/acme-private/secret-v1:nitro"),
            None,
            None,
            &omni_protocol::PermissionMode::AllowAll,
            &[],
            &known,
        )
        .unwrap();

        let cfg_path = tmp.join("config").join("opencode").join("opencode.json");
        let cfg: Value = serde_json::from_str(&std::fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert_eq!(
            cfg["model"].as_str(),
            Some("openrouter/acme-private/secret-v1:nitro")
        );
        assert_eq!(
            cfg["provider"]["openrouter"]["models"]["acme-private/secret-v1:nitro"]["name"]
                .as_str(),
            Some("acme-private/secret-v1:nitro")
        );

        // Built-in known model should NOT be overwritten with an empty synthetic entry.
        write_opencode_config(
            &dir,
            &creds,
            Some("openrouter/openai/gpt-5"),
            None,
            None,
            &omni_protocol::PermissionMode::AllowAll,
            &[],
            &known,
        )
        .unwrap();
        let cfg2: Value =
            serde_json::from_str(&std::fs::read_to_string(&cfg_path).unwrap()).unwrap();
        assert!(cfg2.pointer("/provider/openrouter/models/openai~1gpt-5").is_none());

        // Hints include openrouter/ and ollama/.
        let hints = build_opencode_custom_hints(&creds);
        assert!(hints.iter().any(|h| h.prefix == "openrouter/"));
        assert!(hints.iter().any(|h| h.prefix == "ollama/"));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
