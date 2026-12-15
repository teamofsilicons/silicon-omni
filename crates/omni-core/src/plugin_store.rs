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
const MAX_ARCHIVE_BYTES: u64 = 256 * 1024 * 1024;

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
    let url = reqwest::Url::parse(&store_url()).map_err(|_| "invalid OMNI_BASE_URL")?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    if !(url.scheme() == "https" || (local && url.scheme() == "http"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err("use an HTTPS store URL or a loopback development server".into());
    }
    reqwest::Client::builder()
        .user_agent(concat!("omni/", env!("CARGO_PKG_VERSION")))
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())
}

fn unreachable(e: reqwest::Error) -> String {
    format!("could not reach the plugin store: {}", e.without_url())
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

#[derive(serde::Serialize, serde::Deserialize)]
pub struct Publisher {
    #[serde(rename = "type")]
    pub kind: String,
    pub id: String,
    pub name: String,
}

#[derive(serde::Serialize, serde::Deserialize)]
pub struct SearchResult {
    pub id: String,
    pub name: String,
    pub description: String,
    pub publisher: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub owner: Option<Publisher>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub organization_id: Option<String>,
    pub version: String,
    pub visibility: String,
    pub targets: Vec<String>,
}

pub struct SearchPage {
    pub plugins: Vec<SearchResult>,
    pub weak: bool,
    pub degraded: bool,
}

pub async fn search(query: Option<&str>, token: Option<&str>) -> Result<SearchPage, String> {
    let request = http()?
        .get(format!("{}/api/plugins", store_url()))
        .query(&[("q", query.unwrap_or_default())]);
    let mut result = reply(signed(request, token).send().await.map_err(unreachable)?).await?;
    let plugins: Vec<SearchResult> = serde_json::from_value(result["plugins"].take())
        .map_err(|e| format!("invalid plugin search response: {e}"))?;
    for p in &plugins {
        if !is_valid_plugin_id(&p.id)
            || p.owner.as_ref().is_some_and(|owner| {
                [&owner.kind, &owner.id, &owner.name]
                    .iter()
                    .any(|s| s.chars().any(char::is_control))
            })
            || p.organization_id.as_ref().is_some_and(|id| {
                !(3..=30).contains(&id.len())
                    || !id.bytes().all(|b| {
                        b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_'
                    })
            })
            || [&p.name, &p.description, &p.publisher, &p.version]
                .iter()
                .any(|s| s.chars().any(char::is_control))
        {
            return Err("invalid plugin metadata".into());
        }
    }
    let weak = result["weak"].as_bool().unwrap_or(false);
    let degraded = result["degraded"].as_bool().unwrap_or(false);
    Ok(SearchPage {
        plugins,
        weak,
        degraded,
    })
}

const MAX_UNPACKED: u64 = 512 * 1024 * 1024;
const MAX_ENTRIES: usize = 4096;

fn relative(path: &Path) -> anyhow::Result<PathBuf> {
    let mut result = PathBuf::new();
    for part in path.components() {
        match part {
            Component::Normal(name) if name != ".git" => result.push(name),
            Component::CurDir => (),
            _ => anyhow::bail!("unsafe plugin path: {}", path.display()),
        }
    }
    Ok(result)
}

// A manifest opts in to individual companion files. Never publish the whole
// source tree (which may include credentials, build output or local state).
fn package_files(dir: &Path) -> anyhow::Result<Vec<PathBuf>> {
    #[derive(serde::Deserialize)]
    struct Files {
        entrypoint: String,
        #[serde(default)]
        assets: Vec<String>,
    }
    let manifest = dir.join("plugin.toml");
    anyhow::ensure!(
        manifest.symlink_metadata()?.is_file(),
        "expected a regular plugin.toml"
    );
    anyhow::ensure!(
        manifest.metadata()?.len() < 1024 * 1024,
        "oversized manifest"
    );
    let spec: Files = toml::from_str(&std::fs::read_to_string(manifest)?)?;
    let mut files = vec![PathBuf::from("plugin.toml")];
    let mut size = dir.join("plugin.toml").metadata()?.len();
    for file in std::iter::once(spec.entrypoint).chain(spec.assets) {
        let path = relative(Path::new(&file))?;
        let mut full = dir.to_owned();
        for name in path.iter() {
            full.push(name);
            anyhow::ensure!(!full.is_symlink(), "symlink in plugin path {file}");
        }
        let meta = full
            .metadata()
            .map_err(|e| anyhow::anyhow!("{file}: {e}"))?;
        anyhow::ensure!(
            meta.is_file() && !files.contains(&path),
            "expected a unique regular file: {file}"
        );
        if files.len() == 1 {
            use std::os::unix::fs::PermissionsExt;
            anyhow::ensure!(
                meta.permissions().mode() & 0o100 != 0 && meta.len() > 0,
                "entrypoint {file} must be executable"
            );
        }
        size += meta.len();
        anyhow::ensure!(
            size <= MAX_UNPACKED && files.len() < MAX_ENTRIES,
            "plugin exceeds unpacked size or file limit"
        );
        files.push(path);
    }
    Ok(files)
}

fn pack(dir: &Path) -> anyhow::Result<Vec<u8>> {
    let mut tar = tar::Builder::new(flate2::write::GzEncoder::new(
        Vec::new(),
        flate2::Compression::fast(),
    ));
    tar.follow_symlinks(false);
    // Linkers may emit sparse ELF binaries on Linux. Store their logical
    // bytes as regular files, matching the portable allow-list on install.
    tar.sparse(false);
    for path in package_files(dir)? {
        tar.append_path_with_name(dir.join(&path), &path)?;
        anyhow::ensure!(
            tar.get_ref().get_ref().len() as u64 <= MAX_ARCHIVE_BYTES,
            "archive exceeds 256 MiB"
        );
    }
    let bytes = tar.into_inner()?.finish()?;
    anyhow::ensure!(
        bytes.len() as u64 <= MAX_ARCHIVE_BYTES,
        "archive exceeds 256 MiB"
    );
    Ok(bytes)
}

fn unpack(archive: &Path, dir: &Path, id: &str, version: &str) -> anyhow::Result<()> {
    use std::io::Read;
    use std::os::unix::fs::PermissionsExt;
    let decoder = flate2::read::GzDecoder::new(std::fs::File::open(archive)?);
    let mut tar = tar::Archive::new(decoder.take(MAX_UNPACKED + 8 * 1024 * 1024));
    let mut left = MAX_UNPACKED;
    for (i, entry) in tar.entries()?.enumerate() {
        anyhow::ensure!(i < MAX_ENTRIES, "too many archive entries");
        let mut entry = entry?;
        let path = relative(&entry.path()?)?;
        let dest = dir.join(&path);
        let kind = entry.header().entry_type();
        if kind.is_dir() {
            std::fs::create_dir_all(dest)?;
            continue;
        }
        anyhow::ensure!(
            kind.is_file() && !path.as_os_str().is_empty(),
            "expected a regular plugin file"
        );
        let mode = if entry.header().mode()? & 0o100 != 0 {
            0o700
        } else {
            0o600
        };
        let size = entry.size();
        anyhow::ensure!(
            path != Path::new("plugin.toml") || size < 1024 * 1024,
            "oversized manifest"
        );
        left = left
            .checked_sub(size)
            .ok_or_else(|| anyhow::anyhow!("unpacked plugin exceeds 512 MiB"))?;
        std::fs::create_dir_all(dest.parent().unwrap())?;
        let mut file = std::fs::File::create_new(dest)?;
        anyhow::ensure!(
            std::io::copy(&mut entry, &mut file)? == size,
            "truncated plugin archive"
        );
        file.set_permissions(std::fs::Permissions::from_mode(mode))?;
    }
    let plugin = load_plugin_dir(dir)?;
    anyhow::ensure!(
        plugin.manifest.id == id && plugin.manifest.version == version,
        "manifest does not match {id}@{version}"
    );
    anyhow::ensure!(
        plugin.manifest.protocol_version == omni_protocol::PLUGIN_PROTOCOL_VERSION,
        "unsupported plugin protocol"
    );
    package_files(dir)?;
    Ok(())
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

    let selected = info["version"].as_str().ok_or("missing plugin version")?;
    if info["id"] != id
        || info["target"] != host_target()?
        || version.is_some_and(|v| v != selected)
    {
        return Err("the download does not match the requested plugin".into());
    }
    // Only unsigned asset GETs follow redirects (GitHub release downloads).
    let download = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(unreachable)?;
    let mut response = download.get(url).send().await.map_err(unreachable)?;
    if !response.status().is_success() {
        return Err(format!("download failed: HTTP {}", response.status()));
    }
    use tokio::io::AsyncWriteExt;
    let tmp = tempfile::tempdir().map_err(|e| e.to_string())?;
    let archive = tmp.path().join("plugin.tar.gz");
    let dir = tmp.path().join("plugin");
    let mut out = tokio::fs::File::create(&archive)
        .await
        .map_err(|e| e.to_string())?;
    let mut hash = Sha256::new();
    let mut downloaded = 0;
    while let Some(chunk) = response.chunk().await.map_err(unreachable)? {
        downloaded += chunk.len() as u64;
        if downloaded > size {
            return Err("the download is larger than the store's record of it".into());
        }
        hash.update(&chunk);
        out.write_all(&chunk).await.map_err(|e| e.to_string())?;
    }
    out.flush().await.map_err(|e| e.to_string())?;
    drop(out);
    if downloaded != size || hex::encode(hash.finalize()) != sha256 {
        return Err(format!(
            "checksum mismatch for `{id}`: nothing was installed"
        ));
    }
    unpack(&archive, &dir, id, selected).map_err(|e| format!("invalid plugin archive: {e}"))?;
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
    let target = match target {
        Some(target) => target,
        None => host_target()?,
    };
    let bytes = pack(dir).map_err(|e| format!("cannot pack plugin: {e}"))?;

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
        http.post(&endpoint)
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .map_err(unreachable)?,
    )
    .await?;
    let upload_url = begun["upload_url"]
        .as_str()
        .ok_or("the plugin store did not return an upload address")?;
    let uploaded = http
        .put(upload_url)
        .header("Content-Type", "application/gzip")
        .header("If-None-Match", "*")
        .body(bytes)
        .send()
        .await
        .map_err(unreachable)?;
    if !uploaded.status().is_success() {
        return Err(format!("upload failed: HTTP {}", uploaded.status()));
    }
    body["upload_id"] = begun["upload_id"].clone();
    reply(
        http.put(&endpoint)
            .bearer_auth(token)
            .json(&body)
            .send()
            .await
            .map_err(unreachable)?,
    )
    .await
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
        for bad in [
            "",
            "a",
            "../x",
            "a/b",
            ".hidden",
            "-lead",
            "UPPER",
            "a b",
            &"x".repeat(31),
        ] {
            assert!(!is_valid_plugin_id(bad), "{bad}");
        }
    }

    #[test]
    fn sessions_expire() {
        assert!(session_expired("2020-01-01T00:00:00.000Z"));
        assert!(session_expired("not a date"));
        assert!(!session_expired("2999-01-01T00:00:00.000Z"));
    }
    #[test]
    fn archives_only_contain_declared_files_and_must_match_the_listing() {
        use std::fs;
        use std::os::unix::fs::{PermissionsExt, symlink};
        let src = tempfile::tempdir().unwrap();
        let root = src.path();
        fs::create_dir(root.join("data")).unwrap();
        fs::write(root.join("data/tool"), "tool").unwrap();
        fs::write(root.join(".env"), "private").unwrap();
        fs::write(root.join("bin"), "run").unwrap();
        fs::OpenOptions::new()
            .write(true)
            .open(root.join("bin"))
            .unwrap()
            .set_len(1024 * 1024)
            .unwrap();
        fs::set_permissions(root.join("bin"), fs::Permissions::from_mode(0o755)).unwrap();
        fs::write(
            root.join("plugin.toml"),
            r#"
id = "example"
name = "Example"
version = "1.0.0"
entrypoint = "./bin"
assets = ["data/tool"]"#,
        )
        .unwrap();
        let archive = root.join("archive.tar.gz");
        fs::write(&archive, pack(root).unwrap()).unwrap();
        let dest = root.join("ok");
        unpack(&archive, &dest, "example", "1.0.0").unwrap();
        assert_eq!(dest.join("bin").metadata().unwrap().len(), 1024 * 1024);
        assert_eq!(fs::read(dest.join("data/tool")).unwrap(), b"tool");
        assert!(!dest.join(".env").exists());
        assert!(unpack(&archive, &root.join("bad"), "example", "1.0.1").is_err());
        assert!(unpack(&archive, &root.join("other"), "other", "1.0.0").is_err());
        fs::remove_file(root.join("bin")).unwrap();
        symlink("/bin/sh", root.join("bin")).unwrap();
        assert!(pack(root).is_err());
        let mut bad = tar::Builder::new(flate2::write::GzEncoder::new(
            Vec::new(),
            Default::default(),
        ));
        bad.follow_symlinks(false);
        bad.append_path_with_name(root.join("bin"), "bin").unwrap();
        fs::write(&archive, bad.into_inner().unwrap().finish().unwrap()).unwrap();
        assert!(unpack(&archive, &root.join("link"), "example", "1.0.0").is_err());
        assert!(!root.join("link/bin").is_symlink());
        for bad in ["/bin/sh", "../escape", "dir/../escape", "./.git/config"] {
            assert!(relative(Path::new(bad)).is_err());
        }
    }
}
