//! Reusable plugin-side OAuth & Device Code CLI driver.
//!
//! Spawns a harness CLI's native login flow inside an isolated account environment,
//! intercepts OS browser-launch calls (`open` / `xdg-open` / `sensible-browser` / `$BROWSER`)
//! so no unwanted browser window pops open and the exact `http://localhost:<port>/...` callback
//! URL is captured, watches for automatic local redirect completion, and supports pasting or
//! forwarding either a redirect URL (replayed locally to the loopback listener) or an auth code
//! (synthesized into a loopback callback or written to child stdin).

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use omni_protocol::{AuthStep, RpcError};
use serde_json::Value;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::process::{ChildStdin, Command};
use tokio::sync::{Mutex, oneshot};
use url::Url;
use uuid::Uuid;

const SESSION_TTL: Duration = Duration::from_secs(15 * 60);

/// Private temporary directory containing `open`, `xdg-open`, `sensible-browser`,
/// `x-www-browser`, and `browser-capture.sh` shims.
/// Prepended to `PATH` and set as `BROWSER` so CLIs hand their OAuth URL to the plugin
/// instead of spawning a system browser window behind the scenes.
pub struct BrowserCaptureShim {
    dir: PathBuf,
    capture_file: PathBuf,
}

impl BrowserCaptureShim {
    pub fn new() -> Result<Self, RpcError> {
        let dir = std::env::temp_dir().join(format!("omni-auth-{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).map_err(|e| RpcError::internal(format!("shim dir: {e}")))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
        }

        let capture_file = dir.join("captured_url.txt");
        let script = r#"#!/bin/sh
for arg in "$@"; do
  case "$arg" in
    http://*|https://*)
      printf '%s\n' "$arg" > "${OMNI_CAPTURE_FILE}.tmp" && mv "${OMNI_CAPTURE_FILE}.tmp" "${OMNI_CAPTURE_FILE}"
      exit 0
      ;;
  esac
done
exit 0
"#;
        for name in [
            "browser-capture.sh",
            "open",
            "xdg-open",
            "sensible-browser",
            "x-www-browser",
        ] {
            let p = dir.join(name);
            fs::write(&p, script).map_err(|e| RpcError::internal(format!("write shim: {e}")))?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                let _ = fs::set_permissions(&p, fs::Permissions::from_mode(0o700));
            }
        }

        Ok(Self { dir, capture_file })
    }

    pub fn apply_to_command(&self, cmd: &mut Command, extra_env: &BTreeMap<String, String>) {
        let base_path = extra_env
            .get("PATH")
            .cloned()
            .or_else(|| std::env::var("PATH").ok())
            .unwrap_or_else(|| "/usr/local/bin:/usr/bin:/bin".into());
        let new_path = format!("{}:{base_path}", self.dir.display());
        cmd.envs(extra_env);
        cmd.env("PATH", new_path);
        cmd.env("BROWSER", self.dir.join("browser-capture.sh"));
        cmd.env("OMNI_CAPTURE_FILE", &self.capture_file);
    }

    pub fn captured_url(&self) -> Option<String> {
        let raw = fs::read_to_string(&self.capture_file).ok()?;
        let trimmed = raw.trim();
        if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
            Some(trimmed.to_owned())
        } else {
            None
        }
    }
}

impl Drop for BrowserCaptureShim {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.dir);
    }
}

/// Strip ANSI CSI (`\x1b[...`) and OSC (`\x1b]...`) escape sequences from CLI output.
pub fn strip_ansi(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == 0x1b && i + 1 < bytes.len() {
            match bytes[i + 1] {
                b'[' => {
                    i += 2;
                    while i < bytes.len() {
                        let b = bytes[i];
                        i += 1;
                        if (0x40..=0x7e).contains(&b) {
                            break;
                        }
                    }
                    continue;
                }
                b']' => {
                    i += 2;
                    while i < bytes.len() {
                        if bytes[i] == 0x07 {
                            i += 1;
                            break;
                        }
                        if bytes[i] == 0x1b && i + 1 < bytes.len() && bytes[i + 1] == b'\\' {
                            i += 2;
                            break;
                        }
                        i += 1;
                    }
                    continue;
                }
                _ => {
                    i += 2;
                    continue;
                }
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// Extract all `https://` URLs from text after stripping ANSI escapes.
pub fn extract_https_urls(raw: &str) -> Vec<String> {
    let clean = strip_ansi(raw);
    let mut urls = Vec::new();
    for token in clean.split_whitespace() {
        let Some(pos) = token.find("https://") else {
            continue;
        };
        let candidate = token[pos..].trim_end_matches(|c: char| {
            matches!(c, '.' | ',' | ';' | ')' | ']' | '>' | '"' | '\'' | '`')
        });
        if candidate.len() > "https://".len() && !urls.iter().any(|u| u == candidate) {
            urls.push(candidate.to_owned());
        }
    }
    urls
}

/// Extract a decoded query parameter by `key` from any valid URL.
pub fn extract_query_param(raw_url: &str, key: &str) -> Option<String> {
    let parsed = Url::parse(raw_url.trim()).ok()?;
    parsed
        .query_pairs()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.into_owned())
        .filter(|s| !s.is_empty())
}

/// Extract the decoded `redirect_uri` query parameter from an OAuth authorize URL.
pub fn extract_redirect_uri(authorize_url: &str) -> Option<String> {
    extract_query_param(authorize_url, "redirect_uri")
}

/// Trim surrounding whitespace and common copy-paste delimiters (`<...>`, quotes, backticks).
fn clean_pasted_input(raw: &str) -> &str {
    let mut s = raw.trim();
    loop {
        let next = if let Some(inner) = s.strip_prefix('<').and_then(|x| x.strip_suffix('>')) {
            inner.trim()
        } else if let Some(inner) = s.strip_prefix('"').and_then(|x| x.strip_suffix('"')) {
            inner.trim()
        } else if let Some(inner) = s.strip_prefix('\'').and_then(|x| x.strip_suffix('\'')) {
            inner.trim()
        } else if let Some(inner) = s.strip_prefix('`').and_then(|x| x.strip_suffix('`')) {
            inner.trim()
        } else {
            break;
        };
        if next == s {
            break;
        }
        s = next;
    }
    s
}

/// Extract a user- or application-submitted OAuth redirect URL or authorization code from
/// an `auth/submit` payload. Accepts `redirectUrl`, `redirect_url`, `url`, or `code`.
pub fn extract_submitted_callback(payload: &Value) -> Option<String> {
    for key in ["redirectUrl", "redirect_url", "url", "code"] {
        if let Some(raw) = payload.get(key).and_then(Value::as_str) {
            let cleaned = clean_pasted_input(raw);
            if !cleaned.is_empty() {
                return Some(cleaned.to_owned());
            }
        }
    }
    None
}

/// Normalize a loopback `http://` URL (including scheme-less browser address-bar copies like
/// `localhost:54321/callback?code=...` or `127.0.0.1:1455/auth/callback?...`).
/// Returns `None` for any non-loopback host or non-`http` scheme.
pub fn normalize_loopback_url(raw: &str) -> Option<String> {
    let cleaned = clean_pasted_input(raw);
    if cleaned.is_empty() {
        return None;
    }
    let candidate = if cleaned.starts_with("http://") {
        cleaned.to_owned()
    } else if cleaned.starts_with("localhost:")
        || cleaned.starts_with("127.0.0.1:")
        || cleaned.starts_with("[::1]:")
    {
        format!("http://{cleaned}")
    } else {
        return None;
    };

    let parsed = Url::parse(&candidate).ok()?;
    if parsed.scheme() != "http" {
        return None;
    }
    let is_loopback_host = matches!(
        parsed.host_str(),
        Some("localhost") | Some("127.0.0.1") | Some("[::1]") | Some("::1")
    );
    if !is_loopback_host {
        return None;
    }
    Some(parsed.to_string())
}

/// Returns true if `raw` is an `http://` (or scheme-less `localhost:<port>/...`) URL
/// pointing exclusively to localhost / loopback.
pub fn is_loopback_url(raw: &str) -> bool {
    normalize_loopback_url(raw).is_some()
}

/// Resolve a submitted redirect URL or authorization code into a loopback URL targeting
/// the active CLI's local callback listener, when applicable.
///
/// Handles all remote submission formats:
/// - Full loopback URL: `http://localhost:<port>/callback?code=...&state=...`
/// - Scheme-less loopback URL copied from browser bar: `localhost:<port>/callback?code=...`
/// - Loopback URL captured on a different local proxy port (remapped to the session's listener port)
/// - Query-only callback fragment: `?code=...&state=...` or `code=...&state=...`
/// - `code#state` or bare authorization code when the session expects a loopback `redirect_uri`
///
/// Returns `None` when the session uses a non-loopback `PasteCode` flow and `raw` is not a
/// loopback URL (signaling the caller to pass the code to CLI stdin instead).
pub fn resolve_local_redirect_url(raw: &str, authorize_url: Option<&str>) -> Option<String> {
    let cleaned = clean_pasted_input(raw);
    if cleaned.is_empty() {
        return None;
    }

    let expected_redirect = authorize_url
        .and_then(extract_redirect_uri)
        .and_then(|u| normalize_loopback_url(&u));
    let expected_state = authorize_url.and_then(|u| extract_query_param(u, "state"));

    // 1. Direct loopback redirect URL (with or without `http://`).
    if let Some(norm) = normalize_loopback_url(cleaned) {
        let parsed = Url::parse(&norm).ok()?;
        if let Some(exp_str) = &expected_redirect
            && let Ok(mut target) = Url::parse(exp_str)
        {
            if !parsed.path().is_empty() && parsed.path() != "/" {
                target.set_path(parsed.path());
            }
            target.set_query(parsed.query());
            return Some(target.to_string());
        }
        return Some(norm);
    }

    // 2. If the active session is listening on a loopback `redirect_uri`, reconstruct the
    // loopback callback URL from query params, `code#state`, or a bare code.
    let exp_str = expected_redirect?;
    let mut target = Url::parse(&exp_str).ok()?;

    // Case 2a: Query string (`?code=...&state=...` or `code=...&state=...`).
    let stripped_query = cleaned.strip_prefix('?').unwrap_or(cleaned);
    if stripped_query.contains("code=") && !cleaned.contains("://") {
        let pairs: Vec<(String, String)> =
            url::form_urlencoded::parse(stripped_query.as_bytes())
                .map(|(k, v)| (k.into_owned(), v.into_owned()))
                .collect();
        if pairs.iter().any(|(k, v)| k == "code" && !v.is_empty()) {
            let has_state = pairs.iter().any(|(k, v)| k == "state" && !v.is_empty());
            {
                let mut qp = target.query_pairs_mut();
                qp.clear();
                for (k, v) in &pairs {
                    qp.append_pair(k, v);
                }
                if !has_state
                    && let Some(st) = &expected_state
                {
                    qp.append_pair("state", st);
                }
            }
            return Some(target.to_string());
        }
    }

    // Case 2b: `code#state` format (or bare code without URL scheme / whitespace).
    if !cleaned.contains("://") && !cleaned.chars().any(char::is_whitespace) {
        let (code, state_opt) = if let Some((c, s)) = cleaned.split_once('#') {
            (c.trim(), Some(s.trim()).filter(|s| !s.is_empty()))
        } else {
            (cleaned, None)
        };
        if !code.is_empty() {
            {
                let mut qp = target.query_pairs_mut();
                qp.clear();
                qp.append_pair("code", code);
                if let Some(st) = state_opt.or(expected_state.as_deref()) {
                    qp.append_pair("state", st);
                }
            }
            return Some(target.to_string());
        }
    }

    None
}

/// If the user pasted a callback URL containing `?code=...`, extract the decoded `code`.
pub fn extract_code_param(raw: &str) -> Option<String> {
    extract_query_param(clean_pasted_input(raw), "code")
}

/// Extract a hyphenated device code like `0R1B-P9A1N` or `ABCD-1234` from CLI output.
pub fn extract_device_code(raw: &str) -> Option<String> {
    let clean = strip_ansi(raw);
    for line in clean.lines() {
        if line.contains("http://") || line.contains("https://") {
            continue;
        }
        for tok in line.split_whitespace() {
            let trimmed = tok.trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '-');
            if let Some((left, right)) = trimmed.split_once('-')
                && !right.contains('-')
                && (3..=6).contains(&left.len())
                && (3..=6).contains(&right.len())
                && left
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
                && right
                    .bytes()
                    .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
                && trimmed.bytes().any(|b| b.is_ascii_digit())
            {
                return Some(trimmed.to_owned());
            }
        }
    }
    None
}

/// Replay a user-pasted or app-forwarded loopback redirect URL (`http://localhost:<port>/...`
/// or `http://127.0.0.1:<port>/...`) directly to the CLI's local callback server over TCP.
/// Refuses non-loopback hosts and reports HTTP 4xx/5xx rejections immediately.
pub async fn replay_local_redirect(raw_url: &str) -> Result<u16, RpcError> {
    let normalized = normalize_loopback_url(raw_url).ok_or_else(|| {
        RpcError::invalid_params(
            "only http://localhost or http://127.0.0.1 redirect URLs can be replayed locally",
        )
    })?;
    let parsed = Url::parse(&normalized)
        .map_err(|e| RpcError::invalid_params(format!("invalid redirect URL: {e}")))?;
    let port = parsed
        .port()
        .ok_or_else(|| RpcError::invalid_params("redirect URL is missing a port"))?;
    let host_header = format!("{}:{port}", parsed.host_str().unwrap_or("127.0.0.1"));
    let mut path_and_query = parsed.path().to_owned();
    if path_and_query.is_empty() {
        path_and_query.push('/');
    }
    if let Some(q) = parsed.query() {
        path_and_query.push('?');
        path_and_query.push_str(q);
    }

    let mut stream = match tokio::time::timeout(
        Duration::from_secs(5),
        TcpStream::connect(("127.0.0.1", port)),
    )
    .await
    {
        Ok(Ok(s)) => s,
        _ => tokio::time::timeout(
            Duration::from_secs(5),
            TcpStream::connect(("::1", port)),
        )
        .await
        .map_err(|_| RpcError::internal("timed out connecting to local OAuth callback listener"))?
        .map_err(|e| {
            RpcError::internal(format!(
                "local OAuth callback listener on port {port} is no longer active: {e}"
            ))
        })?,
    };

    let req = format!(
        "GET {path_and_query} HTTP/1.1\r\nHost: {host_header}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .await
        .map_err(|e| RpcError::internal(format!("failed writing callback request: {e}")))?;
    let _ = stream.flush().await;

    let mut buf = vec![0u8; 2048];
    let n = tokio::time::timeout(Duration::from_secs(10), stream.read(&mut buf))
        .await
        .map_err(|_| RpcError::internal("timed out waiting for local OAuth callback response"))?
        .map_err(|e| RpcError::internal(format!("failed reading callback response: {e}")))?;

    let head = String::from_utf8_lossy(&buf[..n]);
    let status = head
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .and_then(|code| code.parse::<u16>().ok())
        .unwrap_or(200);
    if status >= 400 {
        let body = head
            .split_once("\r\n\r\n")
            .or_else(|| head.split_once("\n\n"))
            .map(|(_, b)| b.trim())
            .filter(|b| !b.is_empty());
        let detail = body
            .map(|b| {
                let compact: String = b.split_whitespace().collect::<Vec<_>>().join(" ");
                let preview: String = compact.chars().take(180).collect();
                format!(": {preview}")
            })
            .unwrap_or_default();
        return Err(RpcError::invalid_params(format!(
            "local OAuth callback listener rejected the redirect (HTTP {status}){detail}"
        )));
    }
    Ok(status)
}

#[derive(Debug, Clone)]
pub struct ExitOutcome {
    pub success: bool,
    pub code: Option<i32>,
}

#[derive(Default)]
struct OutputBuf {
    stdout: String,
    stderr: String,
    exit: Option<ExitOutcome>,
}

#[derive(Debug, Clone)]
pub enum CapturedOAuthUrl {
    Found { url: String, from_shim: bool },
    AlreadyCompleted,
}

#[derive(Debug, Clone)]
pub struct CapturedDeviceCode {
    pub verification_uri: String,
    pub user_code: String,
}

/// Live child process driving a CLI OAuth or Device Code login flow.
pub struct CliAuthSession {
    pub account_dir: String,
    pub created_at: Instant,
    shim: BrowserCaptureShim,
    stdin: Mutex<Option<ChildStdin>>,
    output: Arc<Mutex<OutputBuf>>,
    step: Mutex<Option<AuthStep>>,
    cancel_tx: Mutex<Option<oneshot::Sender<()>>>,
}

impl CliAuthSession {
    pub fn spawn(
        command: &str,
        args: &[&str],
        env: &BTreeMap<String, String>,
        account_dir: &str,
    ) -> Result<Arc<Self>, RpcError> {
        let shim = BrowserCaptureShim::new()?;
        let mut cmd = Command::new(command);
        cmd.args(args)
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .kill_on_drop(true);
        shim.apply_to_command(&mut cmd, env);

        let mut child = cmd
            .spawn()
            .map_err(|e| RpcError::internal(format!("failed to start `{command}`: {e}")))?;

        let stdin = child.stdin.take();
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        let output = Arc::new(Mutex::new(OutputBuf::default()));

        if let Some(mut out) = stdout {
            let buf_ref = Arc::clone(&output);
            tokio::spawn(async move {
                let mut chunk = [0u8; 2048];
                while let Ok(n) = out.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    let s = String::from_utf8_lossy(&chunk[..n]);
                    let mut guard = buf_ref.lock().await;
                    if guard.stdout.len() < 32_768 {
                        guard.stdout.push_str(&s);
                    }
                }
            });
        }

        if let Some(mut err) = stderr {
            let buf_ref = Arc::clone(&output);
            tokio::spawn(async move {
                let mut chunk = [0u8; 2048];
                while let Ok(n) = err.read(&mut chunk).await {
                    if n == 0 {
                        break;
                    }
                    let s = String::from_utf8_lossy(&chunk[..n]);
                    let mut guard = buf_ref.lock().await;
                    if guard.stderr.len() < 32_768 {
                        guard.stderr.push_str(&s);
                    }
                }
            });
        }

        let (cancel_tx, cancel_rx) = oneshot::channel::<()>();
        let exit_ref = Arc::clone(&output);
        tokio::spawn(async move {
            tokio::select! {
                res = child.wait() => {
                    let outcome = match res {
                        Ok(st) => ExitOutcome {
                            success: st.success(),
                            code: st.code(),
                        },
                        Err(_) => ExitOutcome {
                            success: false,
                            code: None,
                        },
                    };
                    exit_ref.lock().await.exit = Some(outcome);
                }
                _ = cancel_rx => {
                    let _ = child.start_kill();
                    let _ = child.wait().await;
                    exit_ref.lock().await.exit = Some(ExitOutcome {
                        success: false,
                        code: None,
                    });
                }
            }
        });

        Ok(Arc::new(Self {
            account_dir: account_dir.to_owned(),
            created_at: Instant::now(),
            shim,
            stdin: Mutex::new(stdin),
            output,
            step: Mutex::new(None),
            cancel_tx: Mutex::new(Some(cancel_tx)),
        }))
    }

    pub async fn set_step(&self, step: AuthStep) {
        *self.step.lock().await = Some(step);
    }

    pub async fn step(&self) -> Option<AuthStep> {
        self.step.lock().await.clone()
    }

    pub async fn authorize_url(&self) -> Option<String> {
        match self.step.lock().await.as_ref() {
            Some(AuthStep::OAuth { authorize_url, .. }) => Some(authorize_url.clone()),
            _ => None,
        }
    }

    /// Wait for the CLI to emit an OAuth URL (preferring the browser-shim URL which
    /// carries the local redirect listener URI over printed manual fallback URLs).
    pub async fn wait_for_oauth_url<F>(
        &self,
        timeout: Duration,
        matches_url: F,
    ) -> Result<CapturedOAuthUrl, RpcError>
    where
        F: Fn(&str) -> bool,
    {
        let deadline = Instant::now() + timeout;
        let mut fallback_seen_at: Option<(Instant, String)> = None;

        while Instant::now() < deadline {
            if let Some(url) = self.shim.captured_url()
                && matches_url(&url)
            {
                return Ok(CapturedOAuthUrl::Found {
                    url,
                    from_shim: true,
                });
            }

            let (combined, exit) = {
                let g = self.output.lock().await;
                (format!("{}\n{}", g.stdout, g.stderr), g.exit.clone())
            };

            if fallback_seen_at.is_none() {
                if let Some(url) = extract_https_urls(&combined)
                    .into_iter()
                    .find(|u| matches_url(u))
                {
                    fallback_seen_at = Some((Instant::now(), url));
                }
            } else if let Some((seen, ref url)) = fallback_seen_at
                && seen.elapsed() >= Duration::from_millis(450)
            {
                return Ok(CapturedOAuthUrl::Found {
                    url: url.clone(),
                    from_shim: false,
                });
            }

            if let Some(ex) = exit {
                if let Some(url) = self.shim.captured_url().filter(|u| matches_url(u)) {
                    return Ok(CapturedOAuthUrl::Found {
                        url,
                        from_shim: true,
                    });
                }
                if ex.success {
                    return Ok(CapturedOAuthUrl::AlreadyCompleted);
                }
                let msg = strip_ansi(&combined).trim().to_owned();
                return Err(RpcError::internal(if msg.is_empty() {
                    format!("login process exited with code {:?}", ex.code)
                } else {
                    msg
                }));
            }

            tokio::time::sleep(Duration::from_millis(75)).await;
        }

        if let Some((_, url)) = fallback_seen_at {
            return Ok(CapturedOAuthUrl::Found {
                url,
                from_shim: false,
            });
        }

        let detail = self.combined_output().await;
        Err(RpcError::internal(if detail.is_empty() {
            "timed out waiting for OAuth login URL from CLI".into()
        } else {
            format!("timed out waiting for OAuth login URL: {detail}")
        }))
    }

    /// Wait for a CLI device-code flow to emit both its verification URL and one-time user code.
    pub async fn wait_for_device_code(
        &self,
        timeout: Duration,
    ) -> Result<CapturedDeviceCode, RpcError> {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            let (combined, exit) = {
                let g = self.output.lock().await;
                (format!("{}\n{}", g.stdout, g.stderr), g.exit.clone())
            };

            let url = self
                .shim
                .captured_url()
                .or_else(|| extract_https_urls(&combined).into_iter().next());
            let code = extract_device_code(&combined);
            if let (Some(verification_uri), Some(user_code)) = (url, code) {
                return Ok(CapturedDeviceCode {
                    verification_uri,
                    user_code,
                });
            }

            if let Some(ex) = exit {
                let msg = strip_ansi(&combined).trim().to_owned();
                return Err(RpcError::internal(if msg.is_empty() {
                    format!("device-code login exited with code {:?}", ex.code)
                } else {
                    msg
                }));
            }

            tokio::time::sleep(Duration::from_millis(75)).await;
        }

        let detail = self.combined_output().await;
        Err(RpcError::internal(if detail.is_empty() {
            "timed out waiting for device code from CLI".into()
        } else {
            format!("timed out waiting for device code: {detail}")
        }))
    }

    pub async fn send_stdin_line(&self, line: &str) -> Result<(), RpcError> {
        let mut guard = self.stdin.lock().await;
        let stdin = guard
            .as_mut()
            .ok_or_else(|| RpcError::internal("login process stdin is closed"))?;
        let mut payload = line.trim().to_owned();
        payload.push('\n');
        stdin
            .write_all(payload.as_bytes())
            .await
            .map_err(|e| RpcError::internal(format!("failed sending code to CLI: {e}")))?;
        stdin
            .flush()
            .await
            .map_err(|e| RpcError::internal(format!("failed flushing CLI stdin: {e}")))?;
        Ok(())
    }

    pub async fn exit_outcome(&self) -> Option<ExitOutcome> {
        self.output.lock().await.exit.clone()
    }

    pub async fn wait_for_exit(&self, timeout: Duration) -> Option<ExitOutcome> {
        let deadline = Instant::now() + timeout;
        while Instant::now() < deadline {
            if let Some(ex) = self.exit_outcome().await {
                return Some(ex);
            }
            tokio::time::sleep(Duration::from_millis(120)).await;
        }
        None
    }

    pub async fn combined_output(&self) -> String {
        let g = self.output.lock().await;
        strip_ansi(&format!("{}\n{}", g.stdout, g.stderr))
            .trim()
            .to_owned()
    }

    pub async fn cancel(&self) {
        if let Some(tx) = self.cancel_tx.lock().await.take() {
            let _ = tx.send(());
        }
    }
}

/// Thread-safe registry of active auth sessions keyed by `step_id`.
/// Automatically evicts expired sessions and cancels any previous pending login for
/// the same `account_dir` so local callback ports are cleanly freed.
pub struct AuthSessionStore<T> {
    sessions: Mutex<HashMap<String, (String, Instant, Arc<T>)>>,
}

impl<T> Default for AuthSessionStore<T> {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
        }
    }
}

impl<T> AuthSessionStore<T> {
    pub fn new() -> Self {
        Self::default()
    }

    /// Insert a session under `step_id`, returning any evicted previous sessions
    /// (expired ones or an older pending login for the same `account_dir`).
    pub async fn insert(&self, step_id: String, account_dir: String, session: Arc<T>) -> Vec<Arc<T>> {
        let mut map = self.sessions.lock().await;
        let now = Instant::now();
        let mut evicted = Vec::new();
        let to_remove: Vec<String> = map
            .iter()
            .filter(|(_, (dir, created, _))| {
                dir == &account_dir || now.duration_since(*created) > SESSION_TTL
            })
            .map(|(k, _)| k.clone())
            .collect();
        for k in to_remove {
            if let Some((_, _, old)) = map.remove(&k) {
                evicted.push(old);
            }
        }
        map.insert(step_id, (account_dir, now, session));
        evicted
    }

    pub async fn get(&self, step_id: &str) -> Option<Arc<T>> {
        self.sessions
            .lock()
            .await
            .get(step_id)
            .map(|(_, _, s)| Arc::clone(s))
    }

    pub async fn remove(&self, step_id: &str) -> Option<Arc<T>> {
        self.sessions
            .lock()
            .await
            .remove(step_id)
            .map(|(_, _, s)| s)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tokio::net::TcpListener;

    #[test]
    fn parses_urls_and_device_codes_through_ansi() {
        let claude_out = "If the browser didn't open, visit: \x1b]8;;https://claude.com/cai/oauth/authorize?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A64257%2Fcallback\x07https://claude.com/cai/oauth/authorize?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A64257%2Fcallback\x1b]8;;\x07\n";
        let urls = extract_https_urls(claude_out);
        assert_eq!(urls.len(), 1);
        let redir = extract_redirect_uri(&urls[0]).unwrap();
        assert_eq!(redir, "http://localhost:64257/callback");
        assert!(is_loopback_url(&redir));
        assert!(is_loopback_url("localhost:64257/callback?code=abc"));
        assert!(!is_loopback_url(
            "https://platform.claude.com/oauth/code/callback"
        ));
        assert!(!is_loopback_url("http://evil.example.com:64257/callback"));

        let dev_out = "1. Open \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\n2. Enter code \x1b[94m0R1B-P9A1N\x1b[0m\n";
        assert_eq!(
            extract_https_urls(dev_out),
            vec!["https://auth.openai.com/codex/device"]
        );
        assert_eq!(extract_device_code(dev_out).as_deref(), Some("0R1B-P9A1N"));

        assert_eq!(
            extract_code_param(
                "https://antigravity.google/oauth-callback?code=4%2F0Abc123&scope=openid"
            )
            .as_deref(),
            Some("4/0Abc123")
        );
    }

    #[test]
    fn extracts_submitted_callback_across_aliases() {
        assert_eq!(
            extract_submitted_callback(&json!({ "redirectUrl": " <http://localhost:1455/auth/callback?code=a> " }))
                .as_deref(),
            Some("http://localhost:1455/auth/callback?code=a")
        );
        assert_eq!(
            extract_submitted_callback(&json!({ "redirect_url": "\"localhost:52952/callback?code=b\"" }))
                .as_deref(),
            Some("localhost:52952/callback?code=b")
        );
        assert_eq!(
            extract_submitted_callback(&json!({ "url": "`http://127.0.0.1:52952/callback?code=c`" }))
                .as_deref(),
            Some("http://127.0.0.1:52952/callback?code=c")
        );
        assert_eq!(
            extract_submitted_callback(&json!({ "code": "abc#xyz" })).as_deref(),
            Some("abc#xyz")
        );
        assert_eq!(extract_submitted_callback(&json!({ "poll": true })), None);
    }

    #[test]
    fn resolves_remote_loopback_submissions() {
        let auth_url = "https://claude.com/cai/oauth/authorize?code=true&redirect_uri=http%3A%2F%2Flocalhost%3A52952%2Fcallback&state=state_123";

        // Full redirect URL
        assert_eq!(
            resolve_local_redirect_url(
                "http://localhost:52952/callback?code=abc&state=state_123",
                Some(auth_url)
            )
            .as_deref(),
            Some("http://localhost:52952/callback?code=abc&state=state_123")
        );

        // Scheme-less copy from browser bar
        assert_eq!(
            resolve_local_redirect_url(
                "localhost:52952/callback?code=abc&state=state_123",
                Some(auth_url)
            )
            .as_deref(),
            Some("http://localhost:52952/callback?code=abc&state=state_123")
        );

        // Different local proxy port remapped to session's listener port
        assert_eq!(
            resolve_local_redirect_url(
                "http://127.0.0.1:9999/callback?code=abc&state=state_123",
                Some(auth_url)
            )
            .as_deref(),
            Some("http://localhost:52952/callback?code=abc&state=state_123")
        );

        // Query-only submission
        assert_eq!(
            resolve_local_redirect_url("?code=abc", Some(auth_url)).as_deref(),
            Some("http://localhost:52952/callback?code=abc&state=state_123")
        );

        // code#state submission
        assert_eq!(
            resolve_local_redirect_url("abc#custom_state", Some(auth_url)).as_deref(),
            Some("http://localhost:52952/callback?code=abc&state=custom_state")
        );

        // Bare code uses state from authorize_url
        assert_eq!(
            resolve_local_redirect_url("bare_code_xyz", Some(auth_url)).as_deref(),
            Some("http://localhost:52952/callback?code=bare_code_xyz&state=state_123")
        );

        // Non-loopback PasteCode flow returns None so caller sends raw code to stdin
        let manual_url = "https://claude.com/cai/oauth/authorize?code=true&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=st";
        assert_eq!(
            resolve_local_redirect_url("bare_code_xyz", Some(manual_url)),
            None
        );
    }

    #[tokio::test]
    async fn replays_loopback_redirect_and_checks_status() {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 1024];
            let n = sock.read(&mut buf).await.unwrap();
            let req = String::from_utf8_lossy(&buf[..n]).into_owned();
            sock.write_all(b"HTTP/1.1 302 Found\r\nLocation: https://claude.ai\r\nContent-Length: 0\r\n\r\n")
                .await
                .unwrap();
            req
        });

        let status = replay_local_redirect(&format!(
            "localhost:{port}/callback?code=hello&state=world"
        ))
        .await
        .unwrap();
        assert_eq!(status, 302);
        let received = server.await.unwrap();
        assert!(received.starts_with("GET /callback?code=hello&state=world HTTP/1.1"));

        // Verify 400 rejection surfaces immediately as an error
        let err_listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let err_port = err_listener.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (mut sock, _) = err_listener.accept().await.unwrap();
            let mut buf = [0u8; 1024];
            let _ = sock.read(&mut buf).await;
            let _ = sock
                .write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 13\r\n\r\ninvalid state")
                .await;
        });
        let err = replay_local_redirect(&format!(
            "http://127.0.0.1:{err_port}/callback?code=bad"
        ))
        .await
        .unwrap_err();
        assert!(err.message.contains("HTTP 400"));
        assert!(err.message.contains("invalid state"));

        // Verify non-loopback host is rejected
        assert!(
            replay_local_redirect("http://example.com:8080/callback?code=x")
                .await
                .is_err()
        );
    }
}
