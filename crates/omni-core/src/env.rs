//! Login-shell environment discovery so daemon-spawned harnesses always find CLIs
//! installed via `.zshrc`, `.bashrc`, nvm, Homebrew, or `~/.local/bin`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

const BEGIN: &str = "__OMNI_ENV_BEGIN__";
const END: &str = "__OMNI_ENV_END__";
const CACHE_TTL: Duration = Duration::from_secs(600);

struct CachedEnv {
    vars: BTreeMap<String, String>,
    fetched_at: Instant,
}

struct EnvCache {
    entry: Mutex<Option<CachedEnv>>,
    refreshing: AtomicBool,
}

impl EnvCache {
    const fn new() -> Self {
        Self {
            entry: Mutex::new(None),
            refreshing: AtomicBool::new(false),
        }
    }

    fn store(&self, vars: BTreeMap<String, String>) {
        *self.entry.lock().unwrap_or_else(|e| e.into_inner()) = Some(CachedEnv {
            vars,
            fetched_at: Instant::now(),
        });
    }
}

static CACHE: EnvCache = EnvCache::new();

fn login_shell() -> String {
    std::env::var("SHELL")
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "/bin/sh".into())
}

fn probe_shell() -> BTreeMap<String, String> {
    if std::env::var_os("OMNI_SKIP_SHELL_ENV").is_some() {
        return BTreeMap::new();
    }
    let shell = login_shell();
    let script = format!("printf '{BEGIN}'; env -0; printf '{END}'");
    let out = Command::new(&shell)
        .args(["-l", "-c", &script])
        .output()
        .ok();
    let Some(out) = out else {
        return BTreeMap::new();
    };
    let text = String::from_utf8_lossy(&out.stdout);
    parse_env_markers(&text).unwrap_or_default()
}

fn parse_env_markers(text: &str) -> Option<BTreeMap<String, String>> {
    let start = text.find(BEGIN)? + BEGIN.len();
    let end = text[start..].find(END)? + start;
    let body = &text[start..end];
    let mut vars = BTreeMap::new();
    for entry in body.split('\0') {
        let Some((k, v)) = entry.split_once('=') else {
            continue;
        };
        if k.is_empty() || k == "PWD" || k == "SHLVL" || k == "_" || k.starts_with("OMNI_") {
            continue;
        }
        vars.insert(k.to_owned(), v.to_owned());
    }
    Some(vars)
}

/// The shell's variables. Old ones are used at once and read again in the background, so that no
/// turn waits for the shell.
fn learned_from<F>(
    cache: &'static EnvCache,
    ttl: Duration,
    force_refresh: bool,
    probe: F,
) -> BTreeMap<String, String>
where
    F: FnOnce() -> BTreeMap<String, String> + Send + 'static,
{
    let known = cache
        .entry
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
        .filter(|_| !force_refresh)
        .map(|c| (c.vars.clone(), c.fetched_at.elapsed() >= ttl));
    let Some((vars, stale)) = known else {
        let vars = probe();
        cache.store(vars.clone());
        return vars;
    };
    if stale && !cache.refreshing.swap(true, Ordering::AcqRel) {
        std::thread::spawn(move || {
            cache.store(probe());
            cache.refreshing.store(false, Ordering::Release);
        });
    }
    vars
}

fn learned(force_refresh: bool) -> BTreeMap<String, String> {
    learned_from(&CACHE, CACHE_TTL, force_refresh, probe_shell)
}

fn merge_paths(first: &str, second: &str) -> String {
    let mut seen: Vec<&str> = Vec::new();
    for dir in first.split(':').chain(second.split(':')) {
        if !dir.is_empty() && !seen.contains(&dir) {
            seen.push(dir);
        }
    }
    seen.join(":")
}

/// Merged `PATH` with login-shell entries taking priority over daemon `PATH`.
pub fn merged_path() -> String {
    let own = std::env::var("PATH").unwrap_or_default();
    match learned(false).get("PATH") {
        Some(shell_path) => merge_paths(shell_path, &own),
        None => own,
    }
}

/// Environment variables for spawned plugins and ACP harnesses.
pub fn child_env() -> BTreeMap<String, String> {
    let shell_vars = learned(false);
    let own_path = std::env::var("PATH").unwrap_or_default();
    let path = match shell_vars.get("PATH") {
        Some(shell_path) => merge_paths(shell_path, &own_path),
        None => own_path,
    };
    let mut all: BTreeMap<String, String> = std::env::vars().collect();
    for (k, v) in shell_vars {
        if k != "PATH" {
            all.entry(k).or_insert(v);
        }
    }
    all.insert("PATH".into(), path);
    all
}

/// Locate an executable on the merged login-shell `PATH`.
pub fn which(program: &str) -> Option<PathBuf> {
    if program.contains('/') {
        let p = PathBuf::from(program);
        return p.is_file().then_some(p);
    }
    find_in_path(program, &merged_path()).or_else(|| {
        let refreshed = learned(true);
        let own = std::env::var("PATH").unwrap_or_default();
        let path = refreshed
            .get("PATH")
            .map(|p| merge_paths(p, &own))
            .unwrap_or(own);
        find_in_path(program, &path)
    })
}

fn find_in_path(program: &str, path: &str) -> Option<PathBuf> {
    path.split(':')
        .filter(|d| !d.is_empty())
        .map(|dir| Path::new(dir).join(program))
        .find(|p| p.is_file())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_markers_and_skips_omni_vars() {
        let raw = format!("banner\n{BEGIN}PATH=/a:/b\0FOO=bar\0OMNI_HOME=/x\0PWD=/tmp\0{END}tail");
        let parsed = parse_env_markers(&raw).unwrap();
        assert_eq!(parsed.get("PATH").map(String::as_str), Some("/a:/b"));
        assert_eq!(parsed.get("FOO").map(String::as_str), Some("bar"));
        assert!(!parsed.contains_key("OMNI_HOME"));
        assert!(!parsed.contains_key("PWD"));
    }

    #[test]
    fn merges_path_without_duplicates() {
        assert_eq!(merge_paths("/a:/b", "/b:/c"), "/a:/b:/c");
    }

    #[test]
    fn stale_env_returns_cached_immediately_and_refreshes_in_background() {
        static TEST_CACHE: EnvCache = EnvCache::new();
        let ttl = Duration::from_millis(20);

        let initial = learned_from(&TEST_CACHE, ttl, false, || {
            BTreeMap::from([("FOO".into(), "v1".into())])
        });
        assert_eq!(initial.get("FOO").map(String::as_str), Some("v1"));

        std::thread::sleep(Duration::from_millis(30));

        // Stale read must return cached v1 right away while a slow probe refreshes to v2.
        let started = Instant::now();
        let stale = learned_from(&TEST_CACHE, ttl, false, || {
            std::thread::sleep(Duration::from_millis(150));
            BTreeMap::from([("FOO".into(), "v2".into())])
        });
        assert_eq!(stale.get("FOO").map(String::as_str), Some("v1"));
        assert!(
            started.elapsed() < Duration::from_millis(80),
            "stale env lookup waited {:?} instead of refreshing in background",
            started.elapsed()
        );

        // Once the background probe finishes, subsequent reads see v2.
        for _ in 0..40 {
            let now = learned_from(&TEST_CACHE, Duration::from_secs(60), false, || {
                panic!("should not probe while fresh")
            });
            if now.get("FOO").map(String::as_str) == Some("v2") {
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
        panic!("background env refresh did not update cached value");
    }
}
