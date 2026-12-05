//! Google sign-in for `agy`, run in a terminal (pty) this plugin owns.
//!
//! `agy` refuses to sign in when its input is a pipe ("authentication required. Run 'agy' to log
//! in"), and `agy -p /usage` in a terminal waits only 60 seconds for the code. Plain `agy` in a
//! terminal shows a login menu; choosing Google OAuth prints the Google link and then waits for a
//! pasted authorization code with no time limit. This module drives that screen: it reads the link
//! off a very wide terminal (so the link is never wrapped), types the code a person pastes back,
//! and reports Google's refusal ("Got an error: …") as such.
//!
//! Every process started here runs in its own session with the pty as its controlling terminal,
//! so closing the pty or killing the process group ends `agy` and anything it started.

use std::ffi::CStr;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::os::fd::{AsRawFd, FromRawFd};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use omni_plugin_sdk::oauth::strip_ansi;

/// Rows and columns of the terminal `agy` sees. The width keeps the ~700-character Google link on
/// one line.
const PTY_ROWS: u16 = 50;
const PTY_COLS: u16 = 4000;
/// Keep at most this much of what the screen printed (the sign-in spinner redraws constantly).
const MAX_BUFFER: usize = 1 << 20;

const GOOGLE_LINK_PREFIX: &str = "https://accounts.google.com/";

static PTSNAME_LOCK: StdMutex<()> = StdMutex::new(());

/// Which `agy` screen is running.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LoginMode {
    /// Plain `agy`: login menu, then a code prompt with no time limit.
    Screen,
    /// `agy -p /usage`: link and code prompt, but agy gives up after about 60 seconds.
    PrintFallback,
}

#[derive(Default)]
struct Output {
    data: Vec<u8>,
    /// Absolute offset of `data[0]` in everything the screen has printed.
    base: usize,
    closed: bool,
}

/// One `agy` process running in a pty.
pub struct PtyProcess {
    master: File,
    child: StdMutex<Child>,
    pgid: i32,
    output: Arc<StdMutex<Output>>,
}

impl PtyProcess {
    /// Start `bin args…` with the pty as stdin, stdout, stderr and controlling terminal.
    ///
    /// The process leads its own session, so when this plugin exits (even when killed) and the
    /// master side of the pty closes, the kernel hangs up the terminal and sends it SIGHUP.
    pub fn spawn(
        bin: &Path,
        args: &[&str],
        envs: &[(String, String)],
        remove_envs: &[&str],
    ) -> io::Result<Self> {
        let (master, slave) = open_pty(PTY_ROWS, PTY_COLS)?;
        let mut cmd = Command::new(bin);
        cmd.args(args)
            .envs(envs.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .stdin(Stdio::from(slave.try_clone()?))
            .stdout(Stdio::from(slave.try_clone()?))
            .stderr(Stdio::from(slave));
        for key in remove_envs {
            cmd.env_remove(key);
        }
        // SAFETY: only async-signal-safe libc calls between fork and exec.
        unsafe {
            cmd.pre_exec(|| {
                if libc::setsid() < 0 {
                    return Err(io::Error::last_os_error());
                }
                if libc::ioctl(0, libc::TIOCSCTTY as _, 0) < 0 {
                    return Err(io::Error::last_os_error());
                }
                Ok(())
            });
        }
        let child = cmd.spawn()?;
        // `cmd` still holds the slave copies handed to the child; drop them so a read on the
        // master ends once the child (and everything it started) has closed the terminal.
        drop(cmd);
        let pgid = child.id() as i32;

        let output = Arc::new(StdMutex::new(Output::default()));
        let mut reader = master.try_clone()?;
        let sink = Arc::clone(&output);
        std::thread::Builder::new()
            .name("agy-login-pty".into())
            .spawn(move || {
                let mut chunk = vec![0u8; 64 * 1024];
                loop {
                    match reader.read(&mut chunk) {
                        Ok(0) => break,
                        Ok(n) => {
                            let mut out = sink.lock().unwrap_or_else(|e| e.into_inner());
                            out.data.extend_from_slice(&chunk[..n]);
                            if out.data.len() > MAX_BUFFER {
                                let drop_n = out.data.len() - MAX_BUFFER / 2;
                                out.data.drain(..drop_n);
                                out.base += drop_n;
                            }
                        }
                        Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                        // EIO once the last process holding the terminal has exited.
                        Err(_) => break,
                    }
                }
                sink.lock().unwrap_or_else(|e| e.into_inner()).closed = true;
            })?;

        Ok(Self {
            master,
            child: StdMutex::new(child),
            pgid,
            output,
        })
    }

    /// Absolute offset of the end of what the screen has printed so far.
    pub fn mark(&self) -> usize {
        let out = self.output.lock().unwrap_or_else(|e| e.into_inner());
        out.base + out.data.len()
    }

    /// What the screen printed since `mark`, without escape sequences, carriage returns as newlines.
    pub fn text_since(&self, mark: usize) -> String {
        let out = self.output.lock().unwrap_or_else(|e| e.into_inner());
        let start = mark.saturating_sub(out.base).min(out.data.len());
        screen_text(&out.data[start..])
    }

    pub fn type_text(&self, text: &str) -> io::Result<()> {
        (&self.master).write_all(text.as_bytes())?;
        (&self.master).flush()
    }

    /// `Some(success)` once the process has exited.
    pub fn exited(&self) -> Option<bool> {
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        child.try_wait().ok().flatten().map(|s| s.success())
    }

    /// Wait up to `timeout` for `found` to return something from the text printed since `mark`.
    pub async fn wait_for<T>(
        &self,
        mark: usize,
        timeout: Duration,
        mut found: impl FnMut(&str) -> Option<T>,
    ) -> Option<T> {
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            if let Some(v) = found(&self.text_since(mark)) {
                return Some(v);
            }
            let closed = self.output.lock().unwrap_or_else(|e| e.into_inner()).closed;
            if closed || tokio::time::Instant::now() >= deadline {
                return found(&self.text_since(mark));
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }
    }

    /// End `agy` and everything it started: SIGTERM to the process group, then SIGKILL.
    pub fn kill(&self) {
        let mut child = self.child.lock().unwrap_or_else(|e| e.into_inner());
        if child.try_wait().ok().flatten().is_some() {
            return;
        }
        // SAFETY: plain signal delivery to the process group this module created.
        unsafe {
            libc::kill(-self.pgid, libc::SIGTERM);
        }
        for _ in 0..10 {
            if child.try_wait().ok().flatten().is_some() {
                break;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        unsafe {
            libc::kill(-self.pgid, libc::SIGKILL);
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

impl Drop for PtyProcess {
    fn drop(&mut self) {
        self.kill();
    }
}

fn open_pty(rows: u16, cols: u16) -> io::Result<(File, File)> {
    // SAFETY: standard POSIX pty setup; every fd is checked and wrapped in an owning File.
    unsafe {
        let master_fd = libc::posix_openpt(libc::O_RDWR | libc::O_NOCTTY);
        if master_fd < 0 {
            return Err(io::Error::last_os_error());
        }
        let master = File::from_raw_fd(master_fd);
        libc::fcntl(master_fd, libc::F_SETFD, libc::FD_CLOEXEC);
        if libc::grantpt(master_fd) != 0 || libc::unlockpt(master_fd) != 0 {
            return Err(io::Error::last_os_error());
        }
        let slave_name = {
            let _guard = PTSNAME_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let name = libc::ptsname(master_fd);
            if name.is_null() {
                return Err(io::Error::last_os_error());
            }
            CStr::from_ptr(name).to_owned()
        };
        let slave_fd = libc::open(slave_name.as_ptr(), libc::O_RDWR | libc::O_NOCTTY);
        if slave_fd < 0 {
            return Err(io::Error::last_os_error());
        }
        let slave = File::from_raw_fd(slave_fd);
        libc::fcntl(slave_fd, libc::F_SETFD, libc::FD_CLOEXEC);
        let size = libc::winsize {
            ws_row: rows,
            ws_col: cols,
            ws_xpixel: 0,
            ws_ypixel: 0,
        };
        libc::ioctl(master.as_raw_fd(), libc::TIOCSWINSZ as _, &size);
        Ok((master, slave))
    }
}

/// Screen output as plain text: escape sequences removed, carriage returns turned into newlines.
pub fn screen_text(raw: &[u8]) -> String {
    strip_ansi(&String::from_utf8_lossy(raw)).replace('\r', "\n")
}

/// True once agy's login menu is on screen.
pub fn shows_login_menu(text: &str) -> bool {
    text.contains("Select login method")
}

/// True when a non-interactive agy call (`agy -p ...`) stopped to ask for a Google sign-in. It
/// then tries to open a browser and waits a minute for a code, so callers stop it at once.
pub fn asks_for_sign_in(text: &str) -> bool {
    text.to_ascii_lowercase()
        .contains("authentication required")
        || text.contains("https://accounts.google.com/o/oauth2")
}

/// The last complete Google sign-in link on screen, if any.
pub fn find_google_link(text: &str) -> Option<String> {
    let start = text.rfind(GOOGLE_LINK_PREFIX)?;
    let link: String = text[start..]
        .chars()
        .take_while(|c| c.is_ascii_graphic())
        .collect();
    let complete = link.contains("redirect_uri=") && link.contains("state=");
    complete.then_some(link)
}

/// Google's or agy's refusal of a pasted code: the text after "Got an error:".
pub fn find_refusal(text: &str) -> Option<String> {
    let at = text.find("Got an error:")?;
    let reason = text[at + "Got an error:".len()..]
        .lines()
        .next()
        .unwrap_or("")
        .trim()
        .to_owned();
    Some(if reason.is_empty() {
        "agy refused the code".to_owned()
    } else {
        reason
    })
}

/// The authorization code in what a person pasted: a bare code, or the `code` parameter of the
/// callback URL (`https://antigravity.google/oauth-callback?code=…&state=…`).
pub fn code_from_paste(raw: &str) -> String {
    let text = raw.trim();
    if (text.starts_with("http://") || text.starts_with("https://"))
        && let Some(code) = omni_plugin_sdk::oauth::extract_code_param(text)
    {
        return code;
    }
    text.to_owned()
}

/// The last `max` lines a sign-in screen showed: no links, no code, no spinner, no repeats.
pub fn screen_lines(text: &str, secret: &str, max: usize) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty()
            || line.chars().all(|c| !c.is_ascii_alphanumeric())
            || line.contains(GOOGLE_LINK_PREFIX)
        {
            continue;
        }
        if shows_secret(line, secret) {
            continue;
        }
        let line: String = line.chars().take(200).collect();
        if lines.last() != Some(&line) {
            lines.push(line);
        }
    }
    let keep = lines.len().saturating_sub(max);
    lines.split_off(keep)
}

/// True when a screen line shows any real piece of `secret`. agy redraws a typed code with spaces
/// in it and may cut or wrap it, so: spaces ignored, any run of 8 of its characters (all of it when
/// shorter), or a line that is nothing but a piece of it.
fn shows_secret(line: &str, secret: &str) -> bool {
    if secret.is_empty() {
        return false;
    }
    let squashed: String = line.chars().filter(|c| c.is_ascii_graphic()).collect();
    if squashed.len() >= 4 && secret.contains(&squashed) {
        return true;
    }
    let run = secret.len().min(8);
    let shown = squashed.as_bytes();
    secret
        .as_bytes()
        .windows(run)
        .any(|piece| shown.windows(run).any(|w| w == piece))
}

/// The last lines a sign-in screen showed, on one line for an error message.
pub fn screen_tail(text: &str, secret: &str) -> String {
    screen_lines(text, secret, 6).join(" | ")
}

/// Keep what the sign-in screen showed after the code was typed in `<agy_home>/agy-sign-in.log`
/// (readable only by this user), for when a sign-in fails or agy adds a screen. Never the code
/// or the link.
pub fn write_sign_in_log(agy_home: &Path, outcome: &str, text: &str, secret: &str) {
    use std::os::unix::fs::OpenOptionsExt;
    let mut body = format!(
        "{} {outcome}\n",
        chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
    );
    for line in screen_lines(text, secret, 40) {
        body.push_str(&line);
        body.push('\n');
    }
    let _ = fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(agy_home.join("agy-sign-in.log"))
        .and_then(|mut f| f.write_all(body.as_bytes()));
}

/// A folder of do-nothing browser openers, so `agy` cannot open a browser on the machine Omni runs
/// on: the person opens the link Omni hands them instead.
pub fn no_browser_dir(agy_home: &Path) -> io::Result<std::path::PathBuf> {
    let dir = agy_home.join(".omni-no-browser");
    fs::create_dir_all(&dir)?;
    for name in [
        "open",
        "xdg-open",
        "sensible-browser",
        "x-www-browser",
        "www-browser",
    ] {
        let path = dir.join(name);
        if !path.exists() {
            fs::write(&path, "#!/bin/sh\nexit 0\n")?;
            fs::set_permissions(&path, fs::Permissions::from_mode(0o755))?;
        }
    }
    Ok(dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LINK: &str = "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=abc.apps.googleusercontent.com&code_challenge=xyz&code_challenge_method=S256&prompt=consent&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&scope=openid&state=S1";

    #[test]
    fn reads_link_off_the_screen_through_escapes() {
        let raw = format!(
            "\x1b[?2026$p Your browser should open automatically. If not:\r\n \x1b[1m{LINK}\x1b[0m\r\n \x1b]8;;{LINK}\x07→ Click here to authenticate\x1b]8;;\x07\r\n"
        );
        let text = screen_text(raw.as_bytes());
        assert_eq!(find_google_link(&text).as_deref(), Some(LINK));
    }

    #[test]
    fn ignores_a_link_still_arriving() {
        let partial = &LINK[..LINK.find("&response_type").unwrap()];
        assert_eq!(find_google_link(partial), None);
    }

    #[test]
    fn spots_menu_and_refusal() {
        let menu = screen_text(b" Select login method:\r\n \x1b[36m> 1. Google OAuth\x1b[0m\r\n");
        assert!(shows_login_menu(&menu));
        let refusal = screen_text(
            b"\x1b[31m Got an error: token exchange failed: oauth2: \"invalid_grant\" \"Bad Request\"\x1b[0m\r\n Press any key to go back.\r\n",
        );
        assert_eq!(
            find_refusal(&refusal).as_deref(),
            Some("token exchange failed: oauth2: \"invalid_grant\" \"Bad Request\"")
        );
        assert_eq!(find_refusal("Signing in..."), None);
    }

    #[test]
    fn spots_a_print_mode_sign_in_prompt() {
        let prompt = format!(
            "Authentication required. Please visit the URL to log in:\n  {LINK}\n\nWaiting for authentication (timeout 60s)...\n"
        );
        assert!(asks_for_sign_in(&prompt));
        assert!(asks_for_sign_in(
            "Error: authentication required. Run 'agy' to log in, then retry."
        ));
        assert!(!asks_for_sign_in(
            "{\"event\":\"result\",\"result\":{\"status\":\"OK\",\"response\":\"5h window: 12% used\"}}"
        ));
    }

    #[test]
    fn takes_code_from_callback_url_or_bare_paste() {
        assert_eq!(
            code_from_paste("https://antigravity.google/oauth-callback?code=4%2F0Abc-def&state=S1"),
            "4/0Abc-def"
        );
        assert_eq!(code_from_paste("  4/0Abc-def \n"), "4/0Abc-def");
    }

    #[test]
    fn screen_tail_hides_links_and_the_code() {
        let text = format!(
            "Signing in...\n{LINK}\n4/ 0A bc-def\nGot an error: token exchange failed\nPress any key to go back.\n"
        );
        let tail = screen_tail(&text, "4/0Abc-def");
        assert!(!tail.contains("accounts.google.com"));
        assert!(!tail.contains("0A bc"));
        assert!(tail.contains("Got an error: token exchange failed"));
    }

    #[test]
    fn hides_a_redrawn_cut_or_wrapped_code() {
        let code = "4/0MADEUPCODE";
        // As agy 1.5.25 redrew it: spaces in it and the last letter cut off.
        assert!(shows_secret("4 /0M A D EU PC OD", code));
        assert!(shows_secret("> 4/0MADEUPC", code));
        assert!(shows_secret("PCODE", code));
        assert!(!shows_secret("Got an error: token exchange failed", code));
        assert!(!shows_secret("Signing in...", code));
        let lines = screen_lines(
            "4 /0M A D EU PC OD\nSigning in...\nGot an error: bad code\n",
            code,
            10,
        );
        assert_eq!(lines, vec!["Signing in...", "Got an error: bad code"]);
    }
}
