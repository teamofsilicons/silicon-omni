//! Out-of-process Google Antigravity (`agy acp`) plugin for Omni.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::{TimeZone, Utc};
use omni_plugin_sdk::{
    PluginHandler,
    oauth::{
        AuthSessionStore, CapturedOAuthUrl, CliAuthSession, extract_code_param,
        extract_redirect_uri, extract_submitted_callback, is_loopback_url, replay_local_redirect,
        resolve_local_redirect_url,
    },
    serve_stdio,
};
use omni_protocol::{
    AccountAuthReport, AccountDirParams, ActionScope, AuthLogoutParams, AuthMethodDescriptor,
    AuthMethodKind, AuthSlotStatus, AuthStartParams, AuthStatus, AuthStep, AuthSubmitParams,
    BillingModel, FormField, FormFieldKind, LimitsGetResult, MeterState, ModelDescriptor,
    ModelsListResult, OAuthCallback, PermissionMode, PlanInfo, PluginActionDescriptor,
    PluginHealth, PrepareSpawnParams, QuotaKind, QuotaMeter, QuotaScope, RpcError,
    RunActionParams, RunActionResult, SpawnSpec, SystemPromptMode,
};
use serde_json::{Value, json};
use tokio::process::Command;
use tokio::sync::Mutex;

#[tokio::main]
async fn main() -> std::io::Result<()> {
    serve_stdio(AntigravityPlugin::new()).await
}

fn find_agy() -> Option<PathBuf> {
    if let Ok(path) = std::env::var("PATH") {
        for dir in path.split(':').filter(|s| !s.is_empty()) {
            let cand = Path::new(dir).join("agy");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

fn api_key_file(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("gemini_api_key")
}

fn read_api_key(account_dir: &str) -> Option<String> {
    fs::read_to_string(api_key_file(account_dir))
        .ok()
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
}

fn parse_agy_models(output: &str) -> Vec<ModelDescriptor> {
    let mut seen = BTreeSet::new();
    let mut out = Vec::new();
    for line in output.lines() {
        let Some((id_raw, name_raw)) = line.split_once('\t') else {
            continue;
        };
        let id = id_raw.trim();
        let name = name_raw.trim();
        if id.is_empty()
            || id.starts_with('-')
            || id.len() > 120
            || !id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':' | '/'))
        {
            continue;
        }
        if seen.insert(id.to_owned()) {
            let fixed_effort = if id.ends_with("-xhigh") {
                "xhigh"
            } else if id.ends_with("-high") {
                "high"
            } else if id.ends_with("-medium") {
                "medium"
            } else if id.ends_with("-low") {
                "low"
            } else {
                "medium"
            };
            let note = format!(
                "Antigravity model variant runs at fixed `{fixed_effort}` effort (pick another variant to change)"
            );
            out.push(ModelDescriptor {
                id: id.to_owned(),
                name: if name.is_empty() {
                    id.to_owned()
                } else {
                    name.to_owned()
                },
                slot: Some("google".into()),
                efforts: vec![fixed_effort.into()],
                effort_map: omni_protocol::build_effort_map(
                    &[fixed_effort],
                    false,
                    None,
                    None,
                    Some(&note),
                ),
                supports_vision: true,
                supports_thinking: true,
                supports_fast_mode: false,
                fast_mode_note: None,
            });
        }
    }
    out
}

fn parse_group_models(desc: Option<&str>) -> Vec<String> {
    let Some(d) = desc else {
        return Vec::new();
    };
    let tail = d
        .split_once(':')
        .map(|(_, rest)| rest)
        .unwrap_or(d);
    tail.split(',')
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .collect()
}

fn parse_agy_usage(output: &str) -> Vec<QuotaMeter> {
    let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let mut seen_ids = BTreeSet::new();
    let mut meters = Vec::new();

    for line in output.lines() {
        let Ok(val) = serde_json::from_str::<Value>(line.trim()) else {
            continue;
        };
        let groups = val
            .pointer("/command/data/groups")
            .or_else(|| val.pointer("/result/command/data/groups"))
            .and_then(Value::as_array);
        let Some(groups) = groups else {
            continue;
        };
        for group in groups {
            let group_name = group
                .get("name")
                .and_then(Value::as_str)
                .unwrap_or("Antigravity")
                .to_owned();
            let models = parse_group_models(group.get("description").and_then(Value::as_str));
            let Some(buckets) = group.get("buckets").and_then(Value::as_array) else {
                continue;
            };
            for bucket in buckets {
                let win = bucket.get("window").and_then(Value::as_str).unwrap_or("");
                let bucket_id = bucket
                    .get("id")
                    .and_then(Value::as_str)
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("{group_name}:{win}"));
                if !seen_ids.insert(bucket_id.clone()) {
                    continue;
                }
                let Some(rem) = bucket
                    .get("remaining_fraction")
                    .and_then(Value::as_f64)
                    .filter(|f| f.is_finite())
                else {
                    continue;
                };
                let rem_clamped = rem.clamp(0.0, 1.0);
                let used = ((1.0 - rem_clamped) * 10_000.0).round() / 10_000.0;
                let remaining = (rem_clamped * 10_000.0).round() / 10_000.0;

                let raw_reset = bucket.get("reset_time").and_then(parse_reset_time);
                // Antigravity returns epoch 1970-01-01T00:00:00Z when a window has not started yet.
                let reset_at = raw_reset.filter(|s| !s.starts_with("1970-01-01"));

                let (window_label, window_secs) = match win {
                    "5h" => ("5-hour window", Some(18_000)),
                    "weekly" | "7d" => ("7-day window", Some(604_800)),
                    "24h" | "daily" => ("24-hour window", Some(86_400)),
                    other if !other.is_empty() => (other, None),
                    _ => (
                        bucket
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("Quota window"),
                        None,
                    ),
                };

                let state = if used >= 0.9999 {
                    MeterState::Exhausted
                } else if reset_at.is_none() && used <= 0.0001 {
                    MeterState::Idle
                } else {
                    MeterState::Active
                };

                let mut meter = QuotaMeter::new(
                    bucket_id,
                    format!("{group_name} · {window_label}"),
                    QuotaKind::RollingWindow,
                    now.clone(),
                );
                meter.slot = Some("google".into());
                meter.scope = QuotaScope::ModelGroup {
                    name: group_name.clone(),
                    models: models.clone(),
                };
                meter.state = state;
                meter.window_secs = window_secs;
                meter.used = Some(used);
                meter.limit = Some(1.0);
                meter.remaining = Some(remaining);
                meter.used_ratio = Some(used);
                meter.reset_at = reset_at;
                meters.push(meter);
            }
        }
    }

    meters
}

fn parse_reset_time(v: &Value) -> Option<String> {
    if let Some(s) = v.as_str()
        && !s.is_empty()
    {
        return Some(s.to_owned());
    }
    if let Some(ts) = v.as_i64() {
        return Utc
            .timestamp_opt(ts, 0)
            .single()
            .map(|dt| dt.to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
    }
    None
}

struct AntigravityPlugin {
    auth_sessions: AuthSessionStore<CliAuthSession>,
    /// Coalesced 60s cache of `agy models` keyed by account_dir, shared by auth_status & models_list.
    models_cache: Mutex<HashMap<String, (Instant, Vec<ModelDescriptor>)>>,
    health_cache: Mutex<Option<(Instant, PluginHealth)>>,
}

impl AntigravityPlugin {
    fn new() -> Self {
        Self {
            auth_sessions: AuthSessionStore::new(),
            models_cache: Mutex::new(HashMap::new()),
            health_cache: Mutex::new(None),
        }
    }

    async fn invalidate_models_cache(&self, account_dir: &str) {
        self.models_cache.lock().await.remove(account_dir);
    }

    /// Singleflight cached `agy models` lookup (holding the mutex while fetching avoids spawning
    /// duplicate concurrent `agy models` processes when auth_status + models_list fire together).
    async fn fetch_models_cached(&self, account_dir: &str, force: bool) -> Vec<ModelDescriptor> {
        const TTL: Duration = Duration::from_secs(60);
        let mut cache = self.models_cache.lock().await;
        if !force
            && let Some((at, list)) = cache.get(account_dir)
            && at.elapsed() < TTL
        {
            return list.clone();
        }
        let Some(bin) = find_agy() else {
            return Vec::new();
        };
        let mut cmd = Command::new(&bin);
        cmd.arg("models");
        if let Some(key) = read_api_key(account_dir) {
            cmd.env("GEMINI_API_KEY", key);
        }
        let out = tokio::time::timeout(Duration::from_secs(20), cmd.output())
            .await
            .ok()
            .and_then(Result::ok);
        let models = out
            .filter(|o| o.status.success())
            .map(|o| parse_agy_models(&String::from_utf8_lossy(&o.stdout)))
            .unwrap_or_default();
        cache.insert(account_dir.to_owned(), (Instant::now(), models.clone()));
        models
    }
}

#[async_trait]
impl PluginHandler for AntigravityPlugin {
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
        let Some(bin) = find_agy() else {
            return Ok(PluginHealth {
                ready: false,
                harness_installed: false,
                harness_version: None,
                harness_path: None,
                message: Some("agy CLI not found on PATH".into()),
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
            message: Some("Antigravity ACP harness ready".into()),
            cache_ttl_secs: Some(60),
        };
        *self.health_cache.lock().await = Some((Instant::now(), h.clone()));
        Ok(h)
    }

    async fn actions(&self) -> Result<Vec<PluginActionDescriptor>, RpcError> {
        Ok(vec![PluginActionDescriptor {
            id: "discover_models".into(),
            label: "Discover agy Models".into(),
            description: Some("Query live models available on this Antigravity login".into()),
            scope: ActionScope::Account,
            dangerous: false,
            fields: vec![],
        }])
    }

    async fn run_action(&self, params: RunActionParams) -> Result<RunActionResult, RpcError> {
        let dir = params
            .account_dir
            .ok_or_else(|| RpcError::invalid_params("account_dir is required"))?;
        match params.action_id.as_str() {
            "discover_models" => {
                let models = self.fetch_models_cached(&dir, true).await;
                Ok(RunActionResult {
                    ok: !models.is_empty(),
                    message: format!("Discovered {} Antigravity models", models.len()),
                    data: serde_json::to_value(models).unwrap_or(Value::Null),
                })
            }
            other => Err(RpcError::invalid_params(format!(
                "unknown antigravity action `{other}`"
            ))),
        }
    }

    async fn auth_methods(&self) -> Result<Vec<AuthMethodDescriptor>, RpcError> {
        Ok(vec![
            AuthMethodDescriptor {
                slot: "google".into(),
                method_id: "oauth".into(),
                label: "Google Antigravity OAuth".into(),
                description: Some("Sign in with your Google account via browser OAuth".into()),
                kind: AuthMethodKind::OAuth,
            },
            AuthMethodDescriptor {
                slot: "google".into(),
                method_id: "api_key".into(),
                label: "Gemini API Key".into(),
                description: Some("Use a Gemini Developer API key".into()),
                kind: AuthMethodKind::ApiKey,
            },
        ])
    }

    async fn auth_status(&self, params: AccountDirParams) -> Result<AccountAuthReport, RpcError> {
        if read_api_key(&params.account_dir).is_some() {
            return Ok(AccountAuthReport {
                status: AuthStatus::Authenticated,
                slots: vec![AuthSlotStatus {
                    slot: "google".into(),
                    status: AuthStatus::Authenticated,
                    method_id: Some("api_key".into()),
                    identity: Some("gemini-api-key".into()),
                    expires_at: None,
                    detail: None,
                }],
            });
        }
        if find_agy().is_none() {
            return Ok(AccountAuthReport::default());
        }
        let ok = !self.fetch_models_cached(&params.account_dir, false).await.is_empty();

        let status = if ok {
            AuthStatus::Authenticated
        } else {
            AuthStatus::Unauthenticated
        };
        Ok(AccountAuthReport {
            status: status.clone(),
            slots: vec![AuthSlotStatus {
                slot: "google".into(),
                status,
                method_id: Some("oauth".into()),
                identity: ok.then(|| "google-oauth".into()),
                expires_at: None,
                detail: None,
            }],
        })
    }

    async fn auth_start(&self, params: AuthStartParams) -> Result<AuthStep, RpcError> {
        match params.method_id.as_str() {
            "api_key" => Ok(AuthStep::Form {
                step_id: "agy:api_key".into(),
                title: "Enter Gemini API Key".into(),
                description: Some("Stored privately in this Omni account directory.".into()),
                fields: vec![FormField {
                    name: "api_key".into(),
                    label: "GEMINI_API_KEY".into(),
                    kind: FormFieldKind::Secret,
                    required: true,
                    placeholder: Some("AIza...".into()),
                    default_value: None,
                    options: vec![],
                }],
            }),
            "oauth" => {
                let bin = find_agy()
                    .ok_or_else(|| RpcError::internal("`agy` CLI not found on PATH"))?;
                let env = BTreeMap::new();
                let session = CliAuthSession::spawn(
                    &bin.display().to_string(),
                    &["-p", "/usage"],
                    &env,
                    &params.account_dir,
                )?;

                let captured = session
                    .wait_for_oauth_url(Duration::from_secs(15), |u| {
                        u.contains("accounts.google.com") || u.contains("antigravity.google")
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
                            identity: Some("google-oauth".into()),
                            message: Some("Signed in to Google Antigravity".into()),
                        });
                    }
                    Ok(CapturedOAuthUrl::Found { url, .. }) => url,
                    Err(err) => {
                        session.cancel().await;
                        return Err(err);
                    }
                };

                let step_id = format!("agy:oauth:{}", uuid::Uuid::new_v4());
                let redirect_uri = extract_redirect_uri(&url);
                let has_local_redirect = redirect_uri.as_deref().is_some_and(is_loopback_url);
                let step = AuthStep::OAuth {
                    step_id: step_id.clone(),
                    title: "Sign in with Google Antigravity".into(),
                    description: Some(if has_local_redirect {
                        "Open the link below to sign in with Google. Omni detects completion automatically once your browser redirects."
                            .into()
                    } else {
                        "Open the link below to sign in with Google, then paste the authorization code or callback URL below."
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
                            prompt: "Authorization code or callback URL".into(),
                            placeholder: Some("Paste authorization code or redirect URL…".into()),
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
                "unknown antigravity auth method `{other}`"
            ))),
        }
    }

    async fn auth_submit(&self, params: AuthSubmitParams) -> Result<AuthStep, RpcError> {
        if params.step_id == "agy:api_key" {
            let key = params
                .payload
                .get("api_key")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if key.is_empty() {
                return Err(RpcError::invalid_params("api_key is required"));
            }
            fs::create_dir_all(&params.account_dir)
                .map_err(|e| RpcError::internal(e.to_string()))?;
            fs::write(api_key_file(&params.account_dir), key)
                .map_err(|e| RpcError::internal(e.to_string()))?;
            return Ok(AuthStep::Done {
                status: AuthStatus::Authenticated,
                identity: Some("gemini-api-key".into()),
                message: Some("Saved Gemini API key".into()),
            });
        }

        if params.step_id.starts_with("agy:oauth:") {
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
                    message: Some("Cancelled Google Antigravity sign-in".into()),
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
                        identity: Some("google-oauth".into()),
                        message: Some("Signed in to Google Antigravity".into()),
                    });
                }
                return Err(RpcError::invalid_params(
                    "Antigravity login session expired — please start sign-in again",
                ));
            };

            if let Some(raw) = extract_submitted_callback(&params.payload) {
                let auth_url = session.authorize_url().await;
                if let Some(replay_url) = resolve_local_redirect_url(&raw, auth_url.as_deref()) {
                    replay_local_redirect(&replay_url).await?;
                } else {
                    let code = extract_code_param(&raw).unwrap_or(raw);
                    session.send_stdin_line(&code).await?;
                }

                let outcome = session.wait_for_exit(Duration::from_secs(15)).await;
                if let Some(ex) = outcome {
                    self.auth_sessions.remove(&params.step_id).await;
                    if ex.success {
                        let _ = fs::remove_file(api_key_file(&params.account_dir));
                        self.invalidate_models_cache(&params.account_dir).await;
                        let report = self
                            .auth_status(AccountDirParams {
                                account_dir: params.account_dir,
                                force: false,
                            })
                            .await?;
                        return Ok(AuthStep::Done {
                            status: report.status,
                            identity: Some("google-oauth".into()),
                            message: Some("Signed in to Google Antigravity".into()),
                        });
                    }
                    let detail = session.combined_output().await;
                    return Err(RpcError::internal(if detail.is_empty() {
                        format!("Antigravity sign-in failed (exit {:?})", ex.code)
                    } else {
                        detail
                    }));
                }

                return Err(RpcError::internal(
                    "Antigravity sign-in did not complete — check the authorization code and try again",
                ));
            }

            if let Some(ex) = session.exit_outcome().await {
                self.auth_sessions.remove(&params.step_id).await;
                if ex.success {
                    let _ = fs::remove_file(api_key_file(&params.account_dir));
                    self.invalidate_models_cache(&params.account_dir).await;
                    let report = self
                        .auth_status(AccountDirParams {
                            account_dir: params.account_dir,
                            force: false,
                        })
                        .await?;
                    return Ok(AuthStep::Done {
                        status: report.status,
                        identity: Some("google-oauth".into()),
                        message: Some("Signed in to Google Antigravity".into()),
                    });
                }
                let detail = session.combined_output().await;
                return Err(RpcError::internal(if detail.is_empty() {
                    format!("Antigravity sign-in failed (exit {:?})", ex.code)
                } else {
                    detail
                }));
            }

            return session
                .step()
                .await
                .ok_or_else(|| RpcError::internal("missing active Antigravity OAuth step"));
        }

        Err(RpcError::invalid_params(format!(
            "unknown step_id `{}`",
            params.step_id
        )))
    }

    async fn auth_logout(&self, params: AuthLogoutParams) -> Result<Value, RpcError> {
        let _ = fs::remove_file(api_key_file(&params.account_dir));
        self.invalidate_models_cache(&params.account_dir).await;
        Ok(json!({ "ok": true }))
    }

    async fn limits_get(&self, params: AccountDirParams) -> Result<LimitsGetResult, RpcError> {
        let now = Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        if read_api_key(&params.account_dir).is_some() {
            let mut m = QuotaMeter::new(
                "gemini_api",
                "Gemini Developer API",
                QuotaKind::PayAsYouGo,
                now,
            );
            m.slot = Some("google".into());
            m.unit = "usd".into();
            return Ok(LimitsGetResult {
                authenticated: true,
                plan: Some(PlanInfo {
                    tier_id: Some("api_key".into()),
                    display_name: Some("Gemini API".into()),
                    billing_model: BillingModel::PayAsYouGo,
                    extra_usage_enabled: None,
                }),
                meters: vec![m],
                cache_ttl_secs: Some(300),
            });
        }
        let Some(bin) = find_agy() else {
            return Ok(LimitsGetResult {
                authenticated: false,
                plan: None,
                meters: vec![],
                cache_ttl_secs: Some(30),
            });
        };
        // Note: `-p=/usage` must come AFTER `--output-format stream-json`, and slash commands
        // must remain enabled so `/usage` executes locally at 0 tokens instead of prompting the LLM.
        let out = tokio::time::timeout(
            Duration::from_secs(30),
            Command::new(&bin)
                .args(["--output-format", "stream-json", "-p=/usage"])
                .output(),
        )
        .await
        .ok()
        .and_then(Result::ok);

        if let Some(o) = out
            && o.status.success()
        {
            let text = String::from_utf8_lossy(&o.stdout);
            let meters = parse_agy_usage(&text);
            if !meters.is_empty() {
                return Ok(LimitsGetResult {
                    authenticated: true,
                    plan: Some(PlanInfo {
                        tier_id: Some("google_ai".into()),
                        display_name: Some("Google Antigravity".into()),
                        billing_model: BillingModel::Subscription,
                        extra_usage_enabled: None,
                    }),
                    meters,
                    cache_ttl_secs: Some(90),
                });
            }
        }

        // Fall back to auth_status so a transient /usage failure never mislabels an authenticated account.
        let auth = self.auth_status(params).await?;
        let is_authed = auth.status == AuthStatus::Authenticated;
        Ok(LimitsGetResult {
            authenticated: is_authed,
            plan: is_authed.then(|| PlanInfo {
                tier_id: Some("google_ai".into()),
                display_name: Some("Google Antigravity".into()),
                billing_model: BillingModel::Subscription,
                extra_usage_enabled: None,
            }),
            meters: vec![],
            cache_ttl_secs: Some(60),
        })
    }

    async fn models_list(&self, params: AccountDirParams) -> Result<ModelsListResult, RpcError> {
        let models = self.fetch_models_cached(&params.account_dir, params.force).await;
        Ok(ModelsListResult {
            models,
            allows_custom_models: false,
            custom_model_hints: Vec::new(),
            cache_ttl_secs: Some(300),
        })
    }

    async fn prepare_spawn(&self, params: PrepareSpawnParams) -> Result<SpawnSpec, RpcError> {
        let bin = find_agy().ok_or_else(|| RpcError::internal("agy binary not found on PATH"))?;
        // Bare-bones flags: strip default customizations/skills and disable telemetry.
        // System prompts and consumer MCP servers travel over ACP JSON-RPC (no CLI argv limit).
        let mut args = vec![
            "acp".into(),
            "--include-default-customizations=false".into(),
            "--disable-telemetry".into(),
        ];
        if params.permission_mode == PermissionMode::AllowAll {
            args.push("--dangerously-skip-permissions".into());
        }
        let mut env = BTreeMap::new();
        if let Some(key) = read_api_key(&params.account_dir) {
            env.insert("GEMINI_API_KEY".into(), key);
        }
        let warning = params
            .system_prompt
            .as_ref()
            .filter(|sp| sp.mode == SystemPromptMode::Overwrite)
            .map(|_| {
                "antigravity ACP supports systemPrompt append only; Omni prepended override instructions".into()
            });

        Ok(SpawnSpec {
            command: bin.display().to_string(),
            args,
            env,
            cwd: Some(params.cwd),
            system_prompt_applied: false,
            acp_model_config_id: Some("model".into()),
            acp_model_value: Some(params.model),
            acp_effort_config_id: params.effort.as_ref().map(|_| "effort".into()),
            acp_effort_value: params.effort,
            warning,
        })
    }
}
