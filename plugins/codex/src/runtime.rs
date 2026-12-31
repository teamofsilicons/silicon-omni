//! Keep the official Codex package together. The app server discovers its tool
//! host, exec server, ripgrep and Linux sandbox relative to the executable.
use std::fs::{self, File};
use std::io::Write;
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
const MAX_UNPACKED: u64 = 768 << 20;
const ARCHIVE: &str = "codex-package.tar.zst";
const ENTRY: &str = "bin/codex";
const HOST: &str = "bin/codex-code-mode-host";
/// Locked by everything that runs a version.
const IN_USE: &str = "in-use";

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
        let name = format!("codex-package-{}.tar.zst", target());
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
            "https://github.com/openai/codex/releases/download/rust-v{}/codex-package-{}.tar.zst",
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

    fn extract(&self, archive: &Path, dir: &Path) -> Result<tempfile::TempDir> {
        use std::io::Seek;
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
        let staged = tempfile::Builder::new()
            .prefix("runtime-")
            .tempdir_in(dir)?;
        let mut tar = tar::Archive::new(zstd::Decoder::new(input)?);
        let mut remaining = MAX_UNPACKED;
        for entry in tar.entries()? {
            let mut entry = entry?;
            let kind = entry.header().entry_type();
            ensure!(
                kind.is_dir() || kind.is_file(),
                "unexpected Codex package entry"
            );
            remaining = remaining
                .checked_sub(entry.size())
                .context("Codex package too large")?;
            ensure!(
                entry.unpack_in(staged.path())?,
                "invalid Codex package path"
            );
        }
        Ok(staged)
    }
}

fn client() -> Result<Client> {
    Ok(Client::builder()
        .user_agent(concat!("silicon-omni/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .timeout(Duration::from_secs(900))
        .build()?)
}

async fn probe(bin: &Path, arg: &str) -> Option<String> {
    let result = tokio::time::timeout(
        Duration::from_secs(8),
        Command::new(bin)
            .arg(arg)
            .stdin(std::process::Stdio::null())
            .kill_on_drop(true)
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    result
        .status
        .success()
        .then(|| String::from_utf8_lossy(&result.stdout).trim().to_owned())
}

async fn package_version(root: &Path) -> Option<Version> {
    let manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(root.join("codex-package.json")).ok()?).ok()?;
    if manifest["target"] != target() || manifest["entrypoint"] != ENTRY {
        return None;
    }
    for relative in [
        ENTRY,
        HOST,
        "bin/codex-exec-server",
        "codex-path/rg",
        "codex-resources/bwrap",
    ] {
        if relative == "codex-resources/bwrap" && !cfg!(target_os = "linux") {
            continue;
        }
        let metadata = fs::metadata(root.join(relative)).ok()?;
        if !metadata.is_file() || metadata.len() == 0 {
            return None;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if metadata.permissions().mode() & 0o111 == 0 {
                return None;
            }
        }
    }
    // A working `codex --version` alone says nothing about tool execution.
    probe(&root.join(HOST), "--help").await?;
    let cli = probe(&root.join(ENTRY), "--version").await?;
    let version = Version::parse(cli.strip_prefix("codex-cli ")?).ok()?;
    (manifest["version"] == version.to_string()).then_some(version)
}

// Release packaging runs natively on each supported platform.
pub async fn bundle(dir: &Path, upstream: Option<&Path>) -> Result<()> {
    let client = client()?;
    let release = match upstream {
        Some(path) => Release::from_github(&serde_json::from_slice(&fs::read(path)?)?)?,
        None => Release::latest(&client).await?,
    };
    let archive = release.download(&client, dir).await?;
    let staged = release.extract(archive.path(), dir)?;
    ensure!(
        package_version(staged.path()).await.as_ref() == Some(&release.version),
        "Codex package or tool host validation failed"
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
    archive.persist(dir.join(ARCHIVE))?;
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
        package_version(staged.path()).await.as_ref() == Some(&expected),
        "Codex package or tool host validation failed"
    );
    // Another daemon may have installed a newer build while we downloaded.
    let lock = File::create(dir.join("install.lock"))?;
    let _guard =
        tokio::task::spawn_blocking(move || fs2::FileExt::lock_exclusive(&lock).map(|_| lock))
            .await??;
    let current = dir.join("current");
    if package_version(&current)
        .await
        .is_some_and(|v| v >= expected)
    {
        return Ok(());
    }
    // Switch the whole tree in one rename. Running app servers resolve their
    // original executable directory and can still start matching helpers.
    #[cfg(unix)]
    {
        let link = staged.path().join("next");
        std::os::unix::fs::symlink(staged.path(), &link)?;
        fs::rename(link, &current)?;
        let _active = staged.keep();
        Ok(())
    }
    #[cfg(not(unix))]
    anyhow::bail!("managed Codex packages require macOS or Linux")
}

/// Use this Codex until the file is dropped: `prune` leaves it alone for as long. The path is the
/// version itself and not `current`, so that it finds the helpers that belong to it.
pub fn hold(bin: PathBuf) -> (PathBuf, Option<File>) {
    for _ in 0..3 {
        let Ok(real) = bin.canonicalize() else { break };
        let Some(root) = real.ancestors().nth(2).filter(|root| is_version(root)) else { break };
        let open = File::options().create(true).append(true).open(root.join(IN_USE));
        let Ok(file) = open else { break };
        // If it went in this very moment, `current` is a newer one.
        if fs2::FileExt::lock_shared(&file).is_ok() && real.is_file() {
            return (real, Some(file));
        }
    }
    (bin, None)
}

fn is_version(dir: &Path) -> bool {
    dir.file_name().is_some_and(|name| name.to_string_lossy().starts_with("runtime-"))
}

/// Delete the versions that nothing runs from any more, and downloads that were never finished.
/// Each one takes half a gigabyte. `grace` after the switch to the newer one at the earliest: until
/// then, something may still run that an older plugin has started, and that holds no lock.
fn prune(dir: &Path, grace: Duration) {
    let old = |path: &Path| {
        fs::symlink_metadata(path)
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > grace)
    };
    let Ok(lock) = File::create(dir.join("install.lock")) else { return };
    let Ok(active) = dir.join("current").canonicalize() else { return };
    let settled = old(&dir.join("current"));
    if fs2::FileExt::try_lock_exclusive(&lock).is_err() {
        return;
    }
    for item in fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = item.path();
        let Ok(kind) = item.file_type() else { continue };
        if kind.is_file() && item.file_name().to_string_lossy().starts_with(".tmp") && old(&path) {
            let _ = fs::remove_file(path);
        } else if kind.is_dir() && is_version(&path) && path.file_name() != active.file_name() {
            let unused = match File::open(path.join(IN_USE)) {
                Ok(file) => fs2::FileExt::try_lock_exclusive(&file).is_ok(),
                // Perhaps just being unpacked.
                Err(_) => old(&path),
            };
            if settled && unused {
                let _ = fs::remove_dir_all(path);
            }
        }
    }
}

/// The archive is as good as the version unpacked from it. If that ever breaks, Codex is
/// downloaded again. Only in Omni's own folder: elsewhere it is a package that is being made.
fn drop_archive(bundle: &Path) {
    if bundle.join("../../sessions").is_dir() && bundle.join("../../accounts").is_dir() {
        let _ = fs::remove_file(bundle.join(ARCHIVE));
    }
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
    if package_version(&dir.join("current"))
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
    let active = dir.join("current");
    let current = package_version(&active).await;
    let installed = if current.as_ref().is_some_and(|v| *v >= release.version) {
        Ok(())
    } else if bundle.join(ARCHIVE).is_file() {
        install(release, bundle.join(ARCHIVE), &dir).await
    } else {
        let archive = release.download(&client()?, &dir).await?;
        install(release, archive.path().to_owned(), &dir).await
    };
    match installed {
        Ok(()) => drop_archive(bundle),
        Err(err) if current.is_none() => return Err(err),
        Err(err) => eprintln!("Keeping existing Codex: {err}"),
    }
    let tidy = dir.clone();
    tokio::task::spawn_blocking(move || prune(&tidy, 24 * HOUR));
    if std::env::var("OMNI_CODEX_AUTO_UPDATE").as_deref() != Ok("0") {
        tokio::spawn(async move {
            loop {
                if let Err(error) = update(&dir).await {
                    eprintln!("Codex update deferred: {error}");
                }
                let tidy = dir.clone();
                let _ = tokio::task::spawn_blocking(move || prune(&tidy, 24 * HOUR)).await;
                tokio::time::sleep(HOUR).await;
            }
        });
    }
    Ok(active.join(ENTRY))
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
            "assets": [{"name": format!("codex-package-{}.tar.zst",target()),"digest":format!("sha256:{}", "a".repeat(64))}]
        });
        assert_eq!(
            Release::from_github(&data).unwrap().version,
            Version::new(0, 177, 4)
        );
        let mut standalone = data.clone();
        standalone["assets"][0]["name"] = json!(format!("codex-{}.zst", target()));
        assert!(Release::from_github(&standalone).is_err());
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
    async fn updates_keep_matching_helpers_and_repair_partial_installs() {
        let cache = tempfile::tempdir().unwrap();
        let dir = cache.path();
        let archive = dir.join(ARCHIVE);
        let active = dir.join("current");
        let stage = |advertised: u64, actual: u64, host: &str| {
            let mut tar = tar::Builder::new(Vec::new());
            let mut append = |name: &str, data: &str| {
                let mut header = tar::Header::new_gnu();
                header.set_mode(0o755);
                header.set_size(data.len() as u64);
                header.set_cksum();
                tar.append_data(&mut header, name, data.as_bytes()).unwrap();
            };
            let version = Version::new(0, 1, advertised);
            append(
                "codex-package.json",
                &json!({"target":target(), "version":version, "entrypoint":ENTRY}).to_string(),
            );
            append(ENTRY, &format!("#!/bin/sh\necho codex-cli 0.1.{actual}\n"));
            if !host.is_empty() {
                append(HOST, host);
            }
            for name in [
                "bin/codex-exec-server",
                "codex-path/rg",
                "codex-resources/bwrap",
            ] {
                append(name, "#!/bin/sh\nexit 0\n");
            }
            let bytes = zstd::encode_all(tar.into_inner().unwrap().as_slice(), 1).unwrap();
            fs::write(&archive, &bytes).unwrap();
            Release {
                version,
                target: target(),
                sha256: hex::encode(Sha256::digest(&bytes)),
            }
        };
        let ok = "#!/bin/sh\nexit 0\n";
        install(stage(1, 1, ok), archive.clone(), dir)
            .await
            .unwrap();
        let first = active.canonicalize().unwrap();
        let corrupt = stage(2, 2, ok);
        fs::write(&archive, b"invalid").unwrap();
        assert!(install(corrupt, archive.clone(), dir).await.is_err());
        assert!(
            install(stage(2, 3, ok), archive.clone(), dir)
                .await
                .is_err()
        );
        for host in ["", "#!/bin/sh\nexit 1\n"] {
            assert!(
                install(stage(2, 2, host), archive.clone(), dir)
                    .await
                    .is_err()
            );
            assert_eq!(active.canonicalize().unwrap(), first);
        }
        install(stage(2, 2, ok), archive.clone(), dir)
            .await
            .unwrap();
        assert_eq!(package_version(&first).await, Some(Version::new(0, 1, 1)));
        install(stage(1, 1, ok), archive.clone(), dir)
            .await
            .unwrap();
        assert_eq!(package_version(&active).await, Some(Version::new(0, 1, 2)));
        fs::remove_file(active.join(HOST)).unwrap();
        install(stage(2, 2, ok), archive.clone(), dir).await.unwrap();
        assert_eq!(package_version(&active).await, Some(Version::new(0, 1, 2)));

        // A version goes once nothing runs from it.
        let versions = || {
            let names = fs::read_dir(dir).unwrap().map(|e| e.unwrap().path());
            names.filter(|path| path.is_dir() && !path.is_symlink()).count()
        };
        prune(dir, 24 * HOUR);
        assert_eq!(versions(), 3, "an older plugin may still run what nobody holds");
        let (bin, held) = hold(active.join(ENTRY));
        let second = active.canonicalize().unwrap();
        assert!(held.is_some() && bin.starts_with(&second));
        install(stage(3, 3, ok), archive, dir).await.unwrap();
        prune(dir, Duration::ZERO);
        assert!(second.exists(), "held");
        assert_eq!(versions(), 2, "nobody holds the others");
        drop(held);
        prune(dir, 24 * HOUR);
        assert!(second.exists(), "it was replaced only just now");
        prune(dir, Duration::ZERO);
        assert!(!second.exists() && active.join(ENTRY).is_file());
        assert_eq!(hold("/usr/bin/true".into()).1.map(drop), None);
    }
}
