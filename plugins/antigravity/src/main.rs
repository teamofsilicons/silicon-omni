//! Out-of-process Google Antigravity (`agy acp`) plugin for Omni.
//!
//! Each Omni account keeps its own Google sign-in: `agy` keeps its sign-in under `$HOME/.gemini`
//! and has no other setting for where, so every `agy` this plugin runs for an account (sign-in,
//! `/usage`, `models`, `acp`) runs with `HOME` set to `<account_dir>/agy-home`. Tools that `agy acp`
//! runs inherit that `HOME` too.

mod login;

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use async_trait::async_trait;
use chrono::{TimeZone, Utc};
use login::{LoginMode, PtyProcess};
use omni_plugin_sdk::{
    PluginHandler,
    oauth::{AuthSessionStore, extract_redirect_uri, extract_submitted_callback, is_loopback_url},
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

/// The folder `agy` uses as its home for this account (its sign-in lives in `.gemini` inside).
fn agy_home(account_dir: &str) -> PathBuf {
    Path::new(account_dir).join("agy-home")
}

fn ensure_agy_home(account_dir: &str) -> Result<PathBuf, RpcError> {
    let home = agy_home(account_dir);
    fs::create_dir_all(&home)
        .map_err(|e| RpcError::internal(format!("cannot create {}: {e}", home.display())))?;
    let _ = fs::set_permissions(&home, fs::Permissions::from_mode(0o700));
    Ok(home)
}

/// The account's home for `agy`, and no way for it to open a browser on this machine: a signed-out
/// `agy` opens the Google sign-in page by itself (the person opens the link Omni gives them).
fn agy_env(home: &Path) -> std::io::Result<Vec<(String, String)>> {
    let no_browser = login::no_browser_dir(home)?;
    let path = std::env::var("PATH").unwrap_or_default();
    Ok(vec![
        ("HOME".into(), home.display().to_string()),
        (
            "BROWSER".into(),
            no_browser.join("xdg-open").display().to_string(),
        ),
        ("PATH".into(), format!("{}:{path}", no_browser.display())),
    ])
}

/// Older versions of `agy` stop at an option they do not know.
async fn knows_log_file(bin: &Path) -> bool {
    static KNOWN: tokio::sync::OnceCell<bool> = tokio::sync::OnceCell::const_new();
    *KNOWN
        .get_or_init(|| async {
            let help = Command::new(bin).arg("--help").stdin(Stdio::null()).kill_on_drop(true).output();
            let Ok(Ok(out)) = tokio::time::timeout(Duration::from_secs(8), help).await else {
                return false;
            };
            [out.stdout, out.stderr].iter().any(|text| String::from_utf8_lossy(text).contains("--log-file"))
        })
        .await
}

/// Run a non-interactive `agy` command for an account: the account's own home, no browser, input
/// a pipe that is closed at once, killed (with anything it started) if it outlives `timeout`.
///
/// A signed-out `agy -p ...` asks for a Google sign-in and waits a minute for a code; that is
/// answered at once as a failed run instead. The next run with the same `log` writes over it.
async fn run_agy(
    bin: &Path,
    account_dir: &str,
    log: &str,
    args: &[&str],
    use_api_key: bool,
    timeout: Duration,
) -> Option<std::process::Output> {
    use std::os::unix::process::ExitStatusExt;
    use tokio::io::AsyncReadExt;

    let home = ensure_agy_home(account_dir).ok()?;
    let mut cmd = Command::new(bin);
    // Every run leaves a log of its own otherwise, some 1,500 a day.
    if knows_log_file(bin).await {
        cmd.arg("--log-file").arg(home.join(log));
    }
    cmd.args(args)
        .envs(agy_env(&home).ok()?)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true);
    match read_api_key(account_dir).filter(|_| use_api_key) {
        Some(key) => {
            cmd.env("GEMINI_API_KEY", key);
        }
        None => {
            cmd.env_remove("GEMINI_API_KEY");
        }
    }
    let mut child = cmd.spawn().ok()?;
    drop(child.stdin.take());
    // Its own process group (see `process_group(0)`), so this reaches whatever it started too.
    let pgid = child.id().and_then(|id| i32::try_from(id).ok());
    let stop = || {
        if let Some(pgid) = pgid {
            // SAFETY: plain syscall; the group leader is our unreaped child, so the id is ours.
            unsafe { libc::killpg(pgid, libc::SIGKILL) };
        }
    };
    let mut stdout = child.stdout.take()?;
    let mut stderr = child.stderr.take()?;
    let (mut out, mut err) = (Vec::new(), Vec::new());
    let (mut out_buf, mut err_buf) = ([0u8; 4096], [0u8; 4096]);
    let (mut out_open, mut err_open) = (true, true);
    let deadline = tokio::time::Instant::now() + timeout;
    while out_open || err_open {
        tokio::select! {
            r = stdout.read(&mut out_buf), if out_open => match r {
                Ok(n) if n > 0 => out.extend_from_slice(&out_buf[..n]),
                _ => out_open = false,
            },
            r = stderr.read(&mut err_buf), if err_open => match r {
                Ok(n) if n > 0 => err.extend_from_slice(&err_buf[..n]),
                _ => err_open = false,
            },
            _ = tokio::time::sleep_until(deadline) => {
                stop();
                return None;
            }
        }
        if login::asks_for_sign_in(&String::from_utf8_lossy(&err))
            || login::asks_for_sign_in(&String::from_utf8_lossy(&out))
        {
            stop();
            return Some(std::process::Output {
                status: std::process::ExitStatus::from_raw(1 << 8),
                stdout: out,
                stderr: err,
            });
        }
    }
    match tokio::time::timeout_at(deadline, child.wait()).await {
        Ok(Ok(status)) => Some(std::process::Output {
            status,
            stdout: out,
            stderr: err,
        }),
        _ => {
            stop();
            None
        }
    }
}

/// True when this account's `agy` is signed in with Google: `agy -p /usage` only succeeds then.
async fn google_signed_in(bin: &Path, account_dir: &str, timeout: Duration) -> bool {
    run_agy(bin, account_dir, "sign-in.log", &["-p", "/usage"], false, timeout)
        .await
        .is_some_and(|o| o.status.success())
}

/// How long `agy` has to show its login menu, then the Google link (`auth/start` must answer well
/// within the daemon's 60-second limit).
const MENU_WAIT: Duration = Duration::from_secs(15);
const LINK_WAIT: Duration = Duration::from_secs(12);
const FALLBACK_LINK_WAIT: Duration = Duration::from_secs(12);
/// How long a person has to come back with the authorization code.
const CODE_WAIT: Duration = Duration::from_secs(15 * 60);
/// How long `agy` has to accept or refuse a code.
const RESULT_WAIT: Duration = Duration::from_secs(40);

/// A Google sign-in in progress: `agy` running in a pty, waiting for the authorization code.
struct AgyLogin {
    pty: PtyProcess,
    mode: LoginMode,
    step: AuthStep,
    bin: PathBuf,
    account_dir: String,
    /// One code at a time.
    busy: Mutex<()>,
    expired: AtomicBool,
}

impl AgyLogin {
    fn expire(&self) {
        self.expired.store(true, Ordering::SeqCst);
        self.pty.kill();
    }

    fn is_expired(&self) -> bool {
        self.expired.load(Ordering::SeqCst)
    }
}

/// Environment for the sign-in screen: [`agy_env`] and a terminal type.
fn login_env(home: &Path) -> Result<Vec<(String, String)>, RpcError> {
    let mut env = agy_env(home).map_err(|e| RpcError::internal(e.to_string()))?;
    env.push(("TERM".into(), "xterm-256color".into()));
    Ok(env)
}

/// Wait for a complete Google link after `mark`, letting the rest of it arrive before reading it.
async fn wait_for_link(pty: &PtyProcess, mark: usize, timeout: Duration) -> Option<String> {
    let first = pty.wait_for(mark, timeout, login::find_google_link).await?;
    tokio::time::sleep(Duration::from_millis(600)).await;
    login::find_google_link(&pty.text_since(mark)).or(Some(first))
}

/// Start agy's sign-in in a pty and return it with the Google link it shows.
///
/// Prefers the interactive screen (plain `agy`, "Google OAuth" from its login menu), which waits
/// for the code with no time limit. If that screen is not recognised, falls back to
/// `agy -p /usage` in a pty, which waits only about 60 seconds.
async fn start_login(bin: &Path, home: &Path) -> Result<(PtyProcess, LoginMode, String), RpcError> {
    let envs = login_env(home)?;
    let remove = ["GEMINI_API_KEY", "OMNI_CAPTURE_FILE"];
    let spawn_err = |e: std::io::Error| RpcError::internal(format!("cannot start agy: {e}"));

    let screen = PtyProcess::spawn(bin, &[], &envs, &remove).map_err(spawn_err)?;
    let menu = screen
        .wait_for(0, MENU_WAIT, |t| login::shows_login_menu(t).then_some(()))
        .await;
    if menu.is_some() {
        let mark = screen.mark();
        screen
            .type_text("\r") // the first choice is Google OAuth
            .map_err(|e| RpcError::internal(format!("cannot type into agy: {e}")))?;
        if let Some(link) = wait_for_link(&screen, mark, LINK_WAIT).await {
            return Ok((screen, LoginMode::Screen, link));
        }
    }
    let first_tail = login::screen_tail(&screen.text_since(0), "");
    drop(screen);

    let fallback = PtyProcess::spawn(bin, &["-p", "/usage"], &envs, &remove).map_err(spawn_err)?;
    if let Some(link) = wait_for_link(&fallback, 0, FALLBACK_LINK_WAIT).await {
        return Ok((fallback, LoginMode::PrintFallback, link));
    }
    let second_tail = login::screen_tail(&fallback.text_since(0), "");
    Err(RpcError::internal(format!(
        "agy did not show a Google sign-in link. Its sign-in screen showed: {}; `agy -p /usage` showed: {}",
        if first_tail.is_empty() {
            "nothing"
        } else {
            &first_tail
        },
        if second_tail.is_empty() {
            "nothing"
        } else {
            &second_tail
        },
    )))
}

enum CodeOutcome {
    SignedIn,
    Refused(String),
    Unfinished(String),
}

/// After a code was typed at `mark`: wait for agy to refuse it, or for the account to be signed in.
async fn wait_for_code_result(login: &AgyLogin, mark: usize, code: &str) -> CodeOutcome {
    let start = tokio::time::Instant::now();
    let deadline = start + RESULT_WAIT;
    let mut next_check = start + Duration::from_millis(2500);
    loop {
        let text = login.pty.text_since(mark);
        if let Some(reason) = login::find_refusal(&text) {
            return CodeOutcome::Refused(reason);
        }
        let now = tokio::time::Instant::now();
        let exited = login.pty.exited().is_some();
        if exited || now >= next_check {
            if google_signed_in(&login.bin, &login.account_dir, Duration::from_secs(20)).await {
                return CodeOutcome::SignedIn;
            }
            next_check = tokio::time::Instant::now() + Duration::from_secs(3);
        }
        if exited || tokio::time::Instant::now() >= deadline {
            let text = login.pty.text_since(mark);
            if let Some(reason) = login::find_refusal(&text) {
                return CodeOutcome::Refused(reason);
            }
            return CodeOutcome::Unfinished(login::screen_tail(&text, code));
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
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
    auth_sessions: AuthSessionStore<AgyLogin>,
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
        let out = run_agy(
            &bin,
            account_dir,
            "models.log",
            &["models"],
            true,
            Duration::from_secs(20),
        )
        .await;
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
        let h = omni_plugin_sdk::harness_health(&bin, "Antigravity ACP harness ready").await;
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
                let home = ensure_agy_home(&params.account_dir)?;

                if google_signed_in(&bin, &params.account_dir, Duration::from_secs(15)).await {
                    let _ = fs::remove_file(api_key_file(&params.account_dir));
                    self.invalidate_models_cache(&params.account_dir).await;
                    return Ok(AuthStep::Done {
                        status: AuthStatus::Authenticated,
                        identity: Some("google-oauth".into()),
                        message: Some("Already signed in to Google Antigravity".into()),
                    });
                }

                let (pty, mode, url) = start_login(&bin, &home).await?;

                let step_id = format!("agy:oauth:{}", uuid::Uuid::new_v4());
                let redirect_uri = extract_redirect_uri(&url);
                let has_local_redirect = redirect_uri.as_deref().is_some_and(is_loopback_url);
                let paste_hint = match mode {
                    LoginMode::Screen => {
                        "Open the link below, sign in with Google, then paste the authorization code Google shows (or the whole address of that page) below."
                    }
                    LoginMode::PrintFallback => {
                        "Open the link below, sign in with Google, then paste the authorization code Google shows (or the whole address of that page) below. This link stops working about a minute after it was made; if it has, start sign-in again."
                    }
                };
                let step = AuthStep::OAuth {
                    step_id: step_id.clone(),
                    title: "Sign in with Google Antigravity".into(),
                    description: Some(if has_local_redirect {
                        "Open the link below to sign in with Google. Omni detects completion automatically once your browser redirects."
                            .into()
                    } else {
                        paste_hint.into()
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
                let login = Arc::new(AgyLogin {
                    pty,
                    mode,
                    step: step.clone(),
                    bin,
                    account_dir: params.account_dir.clone(),
                    busy: Mutex::new(()),
                    expired: AtomicBool::new(false),
                });
                // A person has CODE_WAIT to come back with the code; then the screen is closed.
                let watched = Arc::downgrade(&login);
                tokio::spawn(async move {
                    tokio::time::sleep(CODE_WAIT).await;
                    if let Some(login) = watched.upgrade() {
                        login.expire();
                    }
                });
                let evicted = self
                    .auth_sessions
                    .insert(step_id, params.account_dir, login)
                    .await;
                for old in evicted {
                    old.expire();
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
                if let Some(login) = self.auth_sessions.remove(&params.step_id).await {
                    login.expire();
                }
                return Ok(AuthStep::Done {
                    status: AuthStatus::Unauthenticated,
                    identity: None,
                    message: Some("Cancelled Google Antigravity sign-in".into()),
                });
            }

            let signed_in_step = || AuthStep::Done {
                status: AuthStatus::Authenticated,
                identity: Some("google-oauth".into()),
                message: Some("Signed in to Google Antigravity".into()),
            };

            let Some(login) = self.auth_sessions.get(&params.step_id).await else {
                let report = self
                    .auth_status(AccountDirParams {
                        account_dir: params.account_dir,
                        force: false,
                    })
                    .await?;
                if report.status == AuthStatus::Authenticated {
                    return Ok(signed_in_step());
                }
                return Err(RpcError::invalid_params(
                    "Antigravity login session expired — please start sign-in again",
                ));
            };
            let _one_code_at_a_time = login.busy.lock().await;

            // The sign-in screen has gone away (timed out, or agy's one-minute fallback ended).
            if login.is_expired() || login.pty.exited().is_some() {
                self.auth_sessions.remove(&params.step_id).await;
                login.expire();
                if google_signed_in(&login.bin, &login.account_dir, Duration::from_secs(20)).await {
                    let _ = fs::remove_file(api_key_file(&params.account_dir));
                    self.invalidate_models_cache(&params.account_dir).await;
                    return Ok(signed_in_step());
                }
                return Err(RpcError::invalid_params(match login.mode {
                    LoginMode::Screen => {
                        "This Antigravity sign-in has ended — please start sign-in again for a new link"
                    }
                    LoginMode::PrintFallback => {
                        "agy's one-minute sign-in window has ended — please start sign-in again for a new link"
                    }
                }));
            }

            let Some(raw) = extract_submitted_callback(&params.payload) else {
                // A poll: the code has not been pasted yet.
                return Ok(login.step.clone());
            };
            let code = login::code_from_paste(&raw);
            if code.is_empty() {
                return Err(RpcError::invalid_params(
                    "Paste the authorization code Google showed you",
                ));
            }

            let mark = login.pty.mark();
            login
                .pty
                .type_text(&format!("{code}\r"))
                .map_err(|e| RpcError::internal(format!("cannot type into agy: {e}")))?;
            let outcome = wait_for_code_result(&login, mark, &code).await;
            if matches!(outcome, CodeOutcome::SignedIn) {
                // Let whatever agy shows after a first sign-in reach the log.
                tokio::time::sleep(Duration::from_millis(1500)).await;
            }
            login::write_sign_in_log(
                &agy_home(&login.account_dir),
                match &outcome {
                    CodeOutcome::SignedIn => "signed in",
                    CodeOutcome::Refused(_) => "code refused",
                    CodeOutcome::Unfinished(_) => "sign-in did not finish",
                },
                &login.pty.text_since(mark),
                &code,
            );
            self.auth_sessions.remove(&params.step_id).await;
            login.expire();

            return match outcome {
                CodeOutcome::SignedIn => {
                    let _ = fs::remove_file(api_key_file(&params.account_dir));
                    self.invalidate_models_cache(&params.account_dir).await;
                    Ok(signed_in_step())
                }
                CodeOutcome::Refused(reason) => Err(RpcError::invalid_params(format!(
                    "Google did not accept that code ({reason}). Start sign-in again for a new link; a code works only once, with the link it came from."
                ))),
                CodeOutcome::Unfinished(tail) => Err(RpcError::internal(if tail.is_empty() {
                    "Antigravity did not finish the sign-in — start sign-in again".to_owned()
                } else {
                    format!(
                        "Antigravity did not finish the sign-in — start sign-in again. Its screen last showed: {tail}"
                    )
                })),
            };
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
        let out = run_agy(
            &bin,
            &params.account_dir,
            "usage.log",
            &["--output-format", "stream-json", "-p=/usage"],
            false,
            Duration::from_secs(30),
        )
        .await;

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
        // This account's own Google sign-in. Tools agy runs inherit this HOME as well.
        let home = ensure_agy_home(&params.account_dir)?;
        env.insert("HOME".into(), home.display().to_string());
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
