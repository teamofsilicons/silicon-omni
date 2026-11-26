//! Login-shell environment discovery so daemon-spawned harnesses always find CLIs
//! installed via `.zshrc`, `.bashrc`, nvm, Homebrew, or `~/.local/bin`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const BEGIN: &str = "__OMNI_ENV_BEGIN__";
const END: &str = "__OMNI_ENV_END__";
const CACHE_TTL: Duration = Duration::from_secs(600);

struct CachedEnv {
    vars: BTreeMap<String, String>,
    fetched_at: Instant,
}

static CACHE: OnceLock<Mutex<Option<CachedEnv>>> = OnceLock::new();

fn cache() -> &'static Mutex<Option<CachedEnv>> {
    CACHE.get_or_init(|| Mutex::new(None))
}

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

fn learned(force_refresh: bool) -> BTreeMap<String, String> {
    let mut guard = cache().lock().unwrap_or_else(|e| e.into_inner());
    let fresh = guard
        .as_ref()
        .is_some_and(|c| !force_refresh && c.fetched_at.elapsed() < CACHE_TTL);
    if !fresh {
        let vars = probe_shell();
        *guard = Some(CachedEnv {
            vars,
            fetched_at: Instant::now(),
        });
    }
    guard
        .as_ref()
        .map(|c| c.vars.clone())
        .unwrap_or_default()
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
    let mut all: BTreeMap<String, String> = std::env::vars().collect();
    for (k, v) in learned(false) {
        if k != "PATH" {
            all.entry(k).or_insert(v);
        }
    }
    all.insert("PATH".into(), merged_path());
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
}
