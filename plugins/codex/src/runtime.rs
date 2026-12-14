//! Native, per-user Codex runtime. The shipped archive works offline. Updates only
//! replace our private executable, so running app servers keep their original inode.
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, ensure};
use reqwest::Client;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tempfile::NamedTempFile;
use tokio::process::Command;
use tokio::sync::OnceCell;

const RELEASES: &str = "https://api.github.com/repos/openai/codex/releases/latest";
const HOUR: Duration = Duration::from_secs(3600);
const MAX_ARCHIVE: u64 = 256 << 20;
const MAX_BINARY: u64 = 768 << 20;

fn target() -> String {
    let platform = if cfg!(target_os = "macos") {
        "apple-darwin"
    } else {
        "unknown-linux-musl"
    };
    format!("{}-{platform}", std::env::consts::ARCH)
}

#[derive(Serialize, Deserialize, Debug)]
struct Release {
    version: Version,
    target: String,
    sha256: String,
}

impl Release {
    fn from_github(json: &serde_json::Value) -> Result<Self> {
        ensure!(
            json["draft"] == false && json["prerelease"] == false,
            "not a stable release"
        );
        let tag = json["tag_name"]
            .as_str()
            .and_then(|s| s.strip_prefix("rust-v"))
            .context("missing Codex version")?;
        let version = Version::parse(tag)?;
        ensure!(
            version.pre.is_empty() && version.build.is_empty(),
            "invalid stable version"
        );
        let name = format!("codex-{}.zst", target());
        let asset = json["assets"]
            .as_array()
            .context("missing assets")?
            .iter()
            .find(|a| a["name"] == name)
            .context("no Codex for this platform")?;
        let digest = asset["digest"]
            .as_str()
            .and_then(|s| s.strip_prefix("sha256:"))
            .context("missing SHA-256")?;
        ensure!(hex::decode(digest)?.len() == 32, "invalid SHA-256");
        Ok(Self {
            version,
            target: target(),
            sha256: digest.to_owned(),
        })
    }

    async fn latest(client: &Client) -> Result<Self> {
        let response = client
            .get(RELEASES)
            .timeout(Duration::from_secs(15))
            .send()
            .await?
            .error_for_status()?;
        Self::from_github(&response.json().await?)
    }

    async fn download(&self, client: &Client, dir: &Path) -> Result<NamedTempFile> {
        let url = format!(
            "https://github.com/openai/codex/releases/download/rust-v{}/codex-{}.zst",
            self.version, self.target
        );
        let mut response = client.get(url).send().await?.error_for_status()?;
        let mut file = NamedTempFile::new_in(dir)?;
        let mut size = 0;
        while let Some(chunk) = response.chunk().await? {
            size += chunk.len() as u64;
            ensure!(size <= MAX_ARCHIVE, "oversized Codex archive");
            file.write_all(&chunk)?;
        }
        Ok(file)
    }

    fn extract(&self, archive: &Path, dir: &Path) -> Result<tempfile::TempPath> {
        use std::io::Seek;
        #[cfg(unix)]
        use std::os::unix::fs::PermissionsExt;
        ensure!(self.target == target(), "wrong Codex architecture");
        let mut input = File::open(archive)?;
        ensure!(
            input.metadata()?.len() <= MAX_ARCHIVE,
            "oversized Codex archive"
        );
        let mut hash = Sha256::new();
        std::io::copy(&mut input, &mut hash)?;
        ensure!(
            hex::encode(hash.finalize()) == self.sha256,
            "Codex SHA-256 mismatch"
        );
        input.rewind()?;
        let mut decoder = zstd::Decoder::new(input)?.take(MAX_BINARY + 1);
        let mut staged = NamedTempFile::new_in(dir)?;
        let size = std::io::copy(&mut decoder, &mut staged)?;
        ensure!(
            (1..=MAX_BINARY).contains(&size),
            "invalid Codex executable size"
        );
        #[cfg(unix)]
        staged
            .as_file()
            .set_permissions(fs::Permissions::from_mode(0o700))?;
        Ok(staged.into_temp_path())
    }
}

fn client() -> Result<Client> {
    Ok(Client::builder()
        .user_agent(concat!("silicon-omni/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .timeout(Duration::from_secs(300))
        .build()?)
}

async fn version(bin: &Path) -> Option<Version> {
    let result = tokio::time::timeout(
        Duration::from_secs(8),
        Command::new(bin)
            .arg("--version")
            .stdin(std::process::Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    if !result.status.success() {
        return None;
    }
    let stdout = std::str::from_utf8(&result.stdout).ok()?;
    Version::parse(stdout.trim().strip_prefix("codex-cli ")?).ok()
}

// Release packaging runs natively on each supported platform.
pub async fn bundle(dir: &Path) -> Result<()> {
    let client = client()?;
    let release = Release::latest(&client).await?;
    let archive = release.download(&client, dir).await?;
    let bin = release.extract(archive.path(), dir)?;
    ensure!(
        version(&bin).await.as_ref() == Some(&release.version),
        "Codex version check failed"
    );
    for name in ["LICENSE", "NOTICE"] {
        let url = format!(
            "https://raw.githubusercontent.com/openai/codex/rust-v{}/{name}",
            release.version
        );
        let bytes = client
            .get(url)
            .send()
            .await?
            .error_for_status()?
            .bytes()
            .await?;
        ensure!(!bytes.is_empty(), "empty Codex {name}");
        fs::write(dir.join(format!("codex.{name}")), bytes)?;
    }
    archive.persist(dir.join("codex.zst"))?;
    fs::write(
        dir.join("codex-release.json"),
        serde_json::to_vec(&release)?,
    )?;
    eprintln!("Bundled Codex {} ({})", release.version, release.target);
    Ok(())
}

async fn install(release: Release, archive: PathBuf, dir: &Path) -> Result<()> {
    let dest = dir.to_owned();
    let expected = release.version.clone();
    let staged = tokio::task::spawn_blocking(move || release.extract(&archive, &dest)).await??;
    ensure!(
        version(&staged).await == Some(expected.clone()),
        "Codex version check failed"
    );
    // Another daemon may have installed a newer build while we downloaded.
    let lock = File::create(dir.join("install.lock"))?;
    let _guard =
        tokio::task::spawn_blocking(move || fs2::FileExt::lock_exclusive(&lock).map(|_| lock))
            .await??;
    let bin = dir.join("codex");
    if version(&bin).await.is_none_or(|v| v < expected) {
        staged.persist(bin)?;
    }
    Ok(())
}

async fn update(dir: &Path) -> Result<()> {
    let lock = File::options()
        .create(true)
        .append(true)
        .open(dir.join("update.lock"))?;
    if fs2::FileExt::try_lock_exclusive(&lock).is_err() {
        return Ok(());
    }
    let checked = dir.join("checked");
    let recent = |name: &Path, ttl: Duration| {
        fs::metadata(name)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|elapsed| elapsed < ttl)
    };
    let attempted = dir.join("attempted");
    if recent(&checked, 24 * HOUR) || recent(&attempted, HOUR) {
        return Ok(());
    }
    fs::write(attempted, b"")?;
    let client = client()?;
    let release = Release::latest(&client).await?;
    if version(&dir.join("codex"))
        .await
        .is_none_or(|v| v < release.version)
    {
        let archive = release.download(&client, dir).await?;
        install(release, archive.path().to_owned(), dir).await?;
    }
    fs::write(checked, b"")?;
    Ok(())
}

async fn managed(bundle: &Path, dir: PathBuf) -> Result<PathBuf> {
    let release: Release = serde_json::from_slice(&fs::read(bundle.join("codex-release.json"))?)?;
    fs::create_dir_all(&dir)?;
    let bin = dir.join("codex");
    let current = version(&bin).await;
    if current.as_ref().is_none_or(|v| *v < release.version) {
        if let Err(err) = install(release, bundle.join("codex.zst"), &dir).await {
            if current.is_none() {
                return Err(err);
            }
            eprintln!("Keeping existing Codex: {err}");
        }
    }
    if std::env::var("OMNI_CODEX_AUTO_UPDATE").as_deref() != Ok("0") {
        tokio::spawn(async move {
            loop {
                if let Err(error) = update(&dir).await {
                    eprintln!("Codex update deferred: {error}");
                }
                tokio::time::sleep(HOUR).await;
            }
        });
    }
    Ok(bin)
}

pub async fn binary() -> Option<PathBuf> {
    static BIN: OnceCell<Option<PathBuf>> = OnceCell::const_new();
    BIN.get_or_init(|| async {
        if let Some(file) = std::env::var_os("OMNI_CODEX_BIN") {
            let bin = PathBuf::from(file);
            return (bin.is_absolute() && bin.is_file()).then_some(bin);
        }
        if let Some(exe) = std::env::current_exe().ok()
            && let Some(root) = exe.parent()
            && root.join("codex-release.json").is_file()
            && let Some(home) = std::env::var_os("HOME")
                .map(PathBuf::from)
                .filter(|h| h.is_absolute())
        {
            let dir = home.join(".cache/silicon-omni/codex").join(target());
            match managed(root, dir).await {
                Ok(bin) => return Some(bin),
                Err(err) => eprintln!("Bundled Codex unavailable: {err}"),
            }
        }
        std::env::split_paths(&std::env::var_os("PATH")?)
            .filter(|dir| dir.is_absolute())
            .map(|dir| dir.join("codex"))
            .find(|p| p.is_file())
    })
    .await
    .clone()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_stable_native_assets_with_sha256_are_eligible() {
        let mut data = json!({
            "tag_name": "rust-v0.177.4", "prerelease": false, "draft": false,
            "assets": [{"name": format!("codex-{}.zst",target()),"digest":format!("sha256:{}", "a".repeat(64))}]
        });
        assert_eq!(
            Release::from_github(&data).unwrap().version,
            Version::new(0, 177, 4)
        );
        data["prerelease"] = json!(true);
        assert!(Release::from_github(&data).is_err());
        data["prerelease"] = json!(false);
        data["tag_name"] = json!("rust-v0.178.0-alpha.1");
        assert!(Release::from_github(&data).is_err());
        data["tag_name"] = json!("rust-v0.177.4");
        data["assets"][0]["digest"] = json!("sha256:bad");
        assert!(Release::from_github(&data).is_err());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn replaces_only_with_verified_newer_working_binaries() {
        let cache = tempfile::tempdir().unwrap();
        let dir = cache.path();
        let archive = dir.join("codex.zst");
        let bin = dir.join("codex");
        let stage = |advertised: u64, actual: u64| {
            let script = format!("#!/bin/sh\necho codex-cli 0.1.{actual}\n");
            let bytes = zstd::encode_all(script.as_bytes(), 1).unwrap();
            fs::write(&archive, &bytes).unwrap();
            Release {
                version: Version::new(0, 1, advertised),
                target: target(),
                sha256: hex::encode(Sha256::digest(&bytes)),
            }
        };
        install(stage(1, 1), archive.clone(), dir).await.unwrap();
        let corrupt = stage(2, 2);
        fs::write(&archive, b"invalid").unwrap();
        assert!(install(corrupt, archive.clone(), dir).await.is_err());
        assert!(install(stage(2, 3), archive.clone(), dir).await.is_err());
        assert_eq!(version(&bin).await, Some(Version::new(0, 1, 1)));
        install(stage(2, 2), archive.clone(), dir).await.unwrap();
        install(stage(1, 1), archive.clone(), dir).await.unwrap();
        assert_eq!(version(&bin).await, Some(Version::new(0, 1, 2)));
    }
}
