//! Client for the Omni plugin store: `omni add`, `omni publish`, invites, and the sign-in exchange.

use std::path::{Component, Path, PathBuf};
use std::time::Duration;

use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tempfile::TempDir;

use crate::registry::load_plugin_dir;

pub const DEFAULT_STORE_URL: &str = "https://omni.teamofsilicons.com";
/// The same ceiling the store enforces when a plugin is published.
const MAX_ARCHIVE_BYTES: u64 = 64 * 1024 * 1024;

/// Where the store lives (`OMNI_BASE_URL` overrides it, e.g. for a local `next dev`).
pub fn store_url() -> String {
    std::env::var("OMNI_BASE_URL")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_STORE_URL.to_owned())
        .trim_end_matches('/')
        .to_owned()
}

/// The store's name for the platform this binary runs on.
pub fn host_target() -> Result<&'static str, String> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => Ok("macos-aarch64"),
        ("macos", "x86_64") => Ok("macos-x86_64"),
        ("linux", "aarch64") => Ok("linux-aarch64"),
        ("linux", "x86_64") => Ok("linux-x86_64"),
        (os, arch) => Err(format!("the plugin store has no builds for {os}-{arch}")),
    }
}

/// Store ids double as folder names under `~/.omni/plugins`: 2 to 30 of `a-z 0-9 - _`, starting with a letter or digit.
pub fn is_valid_plugin_id(id: &str) -> bool {
    (2..=30).contains(&id.len())
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

/// True once a saved store session's `expires_at` has passed (or cannot be read).
pub fn session_expired(expires_at: &str) -> bool {
    DateTime::parse_from_rfc3339(expires_at)
        .map(|at| at <= Utc::now())
        .unwrap_or(true)
}

fn http() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent(concat!("omni/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())
}

fn unreachable(e: reqwest::Error) -> String {
    format!("could not reach the plugin store: {e}")
}

/// Reads a store reply, turning its `{error: {message}}` shape into an `Err`.
async fn reply(response: reqwest::Response) -> Result<Value, String> {
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if status.is_success() {
        return Ok(body);
    }
    Err(body
        .pointer("/error/message")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or_else(|| format!("the plugin store returned HTTP {status}")))
}

fn signed(request: reqwest::RequestBuilder, token: Option<&str>) -> reqwest::RequestBuilder {
    match token {
        Some(token) => request.bearer_auth(token),
        None => request,
    }
}

async fn tar(args: &[&std::ffi::OsStr]) -> Result<(), String> {
    let out = tokio::process::Command::new("tar")
        .args(args)
        // Keeps macOS from adding `._*` resource-fork files to the archive.
        .env("COPYFILE_DISABLE", "1")
        .output()
        .await
        .map_err(|e| format!("could not run `tar`: {e}"))?;
    if out.status.success() {
        return Ok(());
    }
    Err(format!("tar failed: {}", String::from_utf8_lossy(&out.stderr).trim()))
}

/// Trades a one-time Silicon Login Token for a store session: `{session_token, account, expires_at}`.
pub async fn exchange_slt(slt: &str) -> Result<Value, String> {
    let request = http()?
        .post(format!("{}/api/auth/slt", store_url()))
        .json(&json!({ "slt": slt }));
    reply(request.send().await.map_err(unreachable)?).await
}

/// Downloads `id` (its latest build for this machine, or `version`), checks it against the
/// store's SHA-256, and unpacks it. The plugin folder lives inside the returned temp dir.
pub async fn fetch(
    id: &str,
    version: Option<&str>,
    token: Option<&str>,
) -> Result<(TempDir, PathBuf), String> {
    if !is_valid_plugin_id(id) {
        return Err(format!("`{id}` is not a valid plugin id"));
    }
    let http = http()?;
    let mut query = vec![("target", host_target()?)];
    if let Some(version) = version {
        query.push(("version", version));
    }
    let lookup = http
        .get(format!("{}/api/plugins/{id}/download", store_url()))
        .query(&query);
    let info = reply(signed(lookup, token).send().await.map_err(unreachable)?).await?;
    let (Some(sha256), Some(size), Some(url)) = (
        info["sha256"].as_str(),
        info["size"].as_u64(),
        info["url"].as_str(),
    ) else {
        return Err("the plugin store returned an incomplete download".into());
    };
    if size > MAX_ARCHIVE_BYTES {
        return Err("the plugin archive is larger than Omni accepts".into());
    }

    let mut response = http.get(url).send().await.map_err(unreachable)?;
    if !response.status().is_success() {
        return Err(format!("download failed: HTTP {}", response.status()));
    }
    let mut bytes = Vec::with_capacity(size as usize);
    while let Some(chunk) = response.chunk().await.map_err(unreachable)? {
        bytes.extend_from_slice(&chunk);
        if bytes.len() as u64 > size {
            return Err("the download is larger than the store's record of it".into());
        }
    }
    if hex::encode(Sha256::digest(&bytes)) != sha256 {
        return Err(format!(
            "checksum mismatch for `{id}`: the download does not match what was published; nothing was installed"
        ));
    }

    let tmp = tempfile::Builder::new()
        .prefix("omni-add-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let archive = tmp.path().join("plugin.tar.gz");
    let dir = tmp.path().join("plugin");
    std::fs::write(&archive, &bytes).map_err(|e| e.to_string())?;
    std::fs::create_dir(&dir).map_err(|e| e.to_string())?;
    // System tar refuses `..` and absolute member paths by default, so nothing lands outside `dir`.
    tar(&["-xzf".as_ref(), archive.as_os_str(), "-C".as_ref(), dir.as_os_str()]).await?;
    Ok((tmp, dir))
}

/// Packs the plugin folder `dir` and publishes it for one platform. Returns the store's plugin record.
pub async fn publish(
    dir: &Path,
    target: Option<&str>,
    organization: Option<&str>,
    visibility: Option<&str>,
    token: &str,
) -> Result<Value, String> {
    let loaded = load_plugin_dir(dir).map_err(|e| e.to_string())?;
    let manifest = &loaded.manifest;
    if !is_valid_plugin_id(&manifest.id) {
        return Err(format!(
            "plugin id `{}` cannot be published: use 2 to 30 lowercase letters, digits, `-` or `_`",
            manifest.id
        ));
    }
    let entry = Path::new(&manifest.entrypoint);
    let inside = entry
        .components()
        .all(|c| matches!(c, Component::Normal(_) | Component::CurDir));
    if !inside || !loaded.executable.is_file() {
        return Err(format!(
            "`entrypoint` ({}) must be a file inside the plugin folder; build the plugin first",
            manifest.entrypoint
        ));
    }
    let target = match target {
        Some(target) => target,
        None => host_target()?,
    };

    let tmp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let archive = tmp.path().join("plugin.tar.gz");
    tar(&[
        "-czf".as_ref(),
        archive.as_os_str(),
        "--exclude".as_ref(),
        ".git".as_ref(),
        "-C".as_ref(),
        dir.as_os_str(),
        ".".as_ref(),
    ])
    .await?;
    let bytes = tokio::fs::read(&archive).await.map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX_ARCHIVE_BYTES {
        return Err(format!(
            "the packed plugin is {} MiB; the store accepts up to 64 MiB (publish a folder holding only plugin.toml and its executable)",
            bytes.len() / (1024 * 1024)
        ));
    }

    let mut body = json!({
        "version": manifest.version,
        "target": target,
        "sha256": hex::encode(Sha256::digest(&bytes)),
        "size": bytes.len(),
        "name": manifest.name,
        "description": manifest.description,
        "organization": organization,
        "visibility": visibility,
    });
    // The store rejects explicit nulls for optional fields.
    body.as_object_mut().unwrap().retain(|_, v| !v.is_null());

    let http = http()?;
    let endpoint = format!("{}/api/plugins/{}/publish", store_url(), manifest.id);
    let begun = reply(
        http.post(&endpoint).bearer_auth(token).json(&body).send().await.map_err(unreachable)?,
    )
    .await?;
    let upload_url = begun["upload_url"]
        .as_str()
        .ok_or("the plugin store did not return an upload address")?;
    let uploaded = http
        .put(upload_url)
        .header("Content-Type", "application/gzip")
        .body(bytes)
        .send()
        .await
        .map_err(unreachable)?;
    if !uploaded.status().is_success() {
        return Err(format!("upload failed: HTTP {}", uploaded.status()));
    }
    body["upload_id"] = begun["upload_id"].clone();
    reply(http.put(&endpoint).bearer_auth(token).json(&body).send().await.map_err(unreachable)?).await
}

/// Owner only: invites accounts to a private plugin and/or removes them. Returns `{id, visibility, access}`.
pub async fn update_access(
    id: &str,
    invite: &[String],
    remove: &[String],
    token: &str,
) -> Result<Value, String> {
    if !is_valid_plugin_id(id) {
        return Err(format!("`{id}` is not a valid plugin id"));
    }
    let request = http()?
        .post(format!("{}/api/plugins/{id}/access", store_url()))
        .bearer_auth(token)
        .json(&json!({ "invite": invite, "remove": remove }));
    reply(request.send().await.map_err(unreachable)?).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plugin_ids_are_single_safe_folder_names() {
        for ok in ["pi", "claude-code", "my_plugin2"] {
            assert!(is_valid_plugin_id(ok), "{ok}");
        }
        for bad in ["", "a", "../x", "a/b", ".hidden", "-lead", "UPPER", "a b", &"x".repeat(31)] {
            assert!(!is_valid_plugin_id(bad), "{bad}");
        }
    }

    #[test]
    fn sessions_expire() {
        assert!(session_expired("2020-01-01T00:00:00.000Z"));
        assert!(session_expired("not a date"));
        assert!(!session_expired("2999-01-01T00:00:00.000Z"));
    }
}
