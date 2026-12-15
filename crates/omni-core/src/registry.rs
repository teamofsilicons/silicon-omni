//! Plugin discovery/installation and multi-account registry.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use omni_protocol::{AccountRecord, IsolationMode, PluginManifest, is_valid_account_id};
use serde::{Deserialize, Serialize};

use crate::paths::{OmniPaths, atomic_write_private, ensure_private_dir};
use crate::store::now_iso;

#[derive(Debug, thiserror::Error)]
pub enum RegistryError {
    #[error("plugin not found: {0}")]
    PluginNotFound(String),
    #[error("account not found: {0}")]
    AccountNotFound(String),
    #[error("account already exists: {0}")]
    AccountExists(String),
    #[error("invalid account id `{0}`: must be lowercase slug `[a-z0-9][a-z0-9_-]*`")]
    InvalidAccountId(String),
    #[error("plugin `{plugin}` uses system-home auth and supports at most one account (existing: `{existing}`)")]
    SystemHomeAccountLimit { plugin: String, existing: String },
    #[error("invalid plugin manifest at `{path}`: {reason}")]
    InvalidManifest { path: String, reason: String },
    #[error("plugin install failed: {0}")]
    InstallFailed(String),
    #[error("i/o error: {0}")]
    Io(#[from] std::io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

/// Discovered plugin manifest plus its resolved directory & executable path.
#[derive(Debug, Clone)]
pub struct LoadedPlugin {
    pub manifest: PluginManifest,
    pub dir: PathBuf,
    pub executable: PathBuf,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct AccountsFile {
    #[serde(default)]
    accounts: BTreeMap<String, AccountRecord>,
}

/// Manages installed plugins (`~/.omni/plugins/`) and accounts (`~/.omni/accounts/`).
#[derive(Debug, Clone)]
pub struct Registry {
    paths: OmniPaths,
    /// Optional additional plugin search directories (e.g. bundled/dev plugins).
    extra_plugin_dirs: Vec<PathBuf>,
}

impl Registry {
    pub fn new(paths: OmniPaths) -> Self {
        let mut extra_plugin_dirs = Vec::new();
        if let Ok(raw) = std::env::var("OMNI_PLUGINS_DIR") {
            for dir in raw.split(':').filter(|s| !s.is_empty()) {
                let p = PathBuf::from(dir);
                if !extra_plugin_dirs.contains(&p) {
                    extra_plugin_dirs.push(p);
                }
            }
        }
        Self {
            paths,
            extra_plugin_dirs,
        }
    }

    pub fn with_extra_plugin_dir(mut self, dir: impl Into<PathBuf>) -> Self {
        self.extra_plugin_dirs.push(dir.into());
        self
    }

    pub fn paths(&self) -> &OmniPaths {
        &self.paths
    }

    /// Scan installed plugins (with `~/.omni/plugins` taking precedence over extra dirs).
    pub fn list_plugins(&self) -> Result<Vec<LoadedPlugin>, RegistryError> {
        let mut by_id: BTreeMap<String, LoadedPlugin> = BTreeMap::new();
        // Scan extra dirs first so user-installed plugins in `~/.omni/plugins` win on collision.
        for dir in self
            .extra_plugin_dirs
            .iter()
            .chain(std::iter::once(&self.paths.plugins_dir()))
        {
            if !dir.exists() {
                continue;
            }
            for entry in fs::read_dir(dir)? {
                let entry = entry?;
                let plugin_dir = entry.path();
                if !plugin_dir.is_dir() {
                    continue;
                }
                let manifest_path = plugin_dir.join("plugin.toml");
                if !manifest_path.is_file() {
                    continue;
                }
                match load_plugin_dir(&plugin_dir) {
                    Ok(loaded) => {
                        by_id.insert(loaded.manifest.id.clone(), loaded);
                    }
                    Err(err) => {
                        tracing::warn!(path = %plugin_dir.display(), "skipping invalid plugin: {err}");
                    }
                }
            }
        }
        Ok(by_id.into_values().collect())
    }

    pub fn get_plugin(&self, plugin_id: &str) -> Result<LoadedPlugin, RegistryError> {
        self.list_plugins()?
            .into_iter()
            .find(|p| p.manifest.id == plugin_id)
            .ok_or_else(|| RegistryError::PluginNotFound(plugin_id.to_owned()))
    }

    /// Install a plugin from a local directory path (copying into `~/.omni/plugins/<id>`)
    /// or a git URL (`https://...` / `git@...`, cloned into a temp dir first).
    pub fn install_plugin(&self, source: &str) -> Result<LoadedPlugin, RegistryError> {
        self.paths.ensure_layout()?;

        let (source_dir, _temp_guard) = if source.starts_with("http://")
            || source.starts_with("https://")
            || source.starts_with("git@")
        {
            let tmp = std::env::temp_dir().join(format!(
                "omni-plugin-clone-{}",
                uuid::Uuid::new_v4().simple()
            ));
            let status = std::process::Command::new("git")
                .args(["clone", "--depth", "1", source])
                .arg(&tmp)
                .status()
                .map_err(|e| RegistryError::InstallFailed(format!("failed to run git: {e}")))?;
            if !status.success() {
                let _ = fs::remove_dir_all(&tmp);
                return Err(RegistryError::InstallFailed(format!(
                    "git clone exited with {status}"
                )));
            }
            (tmp.clone(), Some(TempDirCleanup(tmp)))
        } else {
            let path = PathBuf::from(source);
            if !path.is_dir() {
                return Err(RegistryError::InstallFailed(format!(
                    "plugin source `{source}` does not exist or is not a directory"
                )));
            }
            (path, None)
        };

        let validated = load_plugin_dir(&source_dir)?;
        let dest_dir = self.plugin_dir(&validated.manifest.id)?;
        // Keep incomplete copies and backups out of discovery. Only replace the
        // existing installation once the copy is ready, on the same filesystem.
        let stage = tempfile::tempdir_in(self.paths.plugins_dir())?;
        let next = stage.path().join("next");
        let previous = stage.path().join("previous");
        copy_dir_recursive(&source_dir, &next)?;
        load_plugin_dir(&next)?;
        if dest_dir.try_exists()? {
            fs::rename(&dest_dir, &previous)?;
        }
        if let Err(error) = fs::rename(&next, &dest_dir) {
            if previous.exists() && fs::rename(&previous, &dest_dir).is_err() {
                let backup = stage.keep().join("previous");
                return Err(RegistryError::InstallFailed(format!(
                    "{error}. Previous installation saved at {}", backup.display()
                )));
            }
            return Err(error.into());
        }
        load_plugin_dir(&dest_dir)
    }

    /// `~/.omni/plugins/<id>`. Ids come from manifests we did not write, and this path is later
    /// deleted and overwritten, so anything but one plain folder name (`../x`, `/abs`) is refused.
    fn plugin_dir(&self, plugin_id: &str) -> Result<PathBuf, RegistryError> {
        let mut parts = Path::new(plugin_id).components();
        match (parts.next(), parts.next()) {
            (Some(std::path::Component::Normal(_)), None) => {
                Ok(self.paths.plugins_dir().join(plugin_id))
            }
            _ => Err(RegistryError::InstallFailed(format!(
                "`{plugin_id}` is not a valid plugin id"
            ))),
        }
    }

    /// Remove an installed plugin from `~/.omni/plugins/<plugin_id>`.
    pub fn remove_plugin(&self, plugin_id: &str) -> Result<(), RegistryError> {
        let dir = self.plugin_dir(plugin_id)?;
        if !dir.exists() {
            return Err(RegistryError::PluginNotFound(plugin_id.to_owned()));
        }
        fs::remove_dir_all(&dir)?;
        Ok(())
    }

    // ---- Accounts ----

    fn load_accounts_file(&self) -> Result<AccountsFile, RegistryError> {
        let path = self.paths.accounts_file();
        if !path.exists() {
            return Ok(AccountsFile::default());
        }
        let raw = fs::read_to_string(path)?;
        Ok(serde_json::from_str(&raw)?)
    }

    fn save_accounts_file(&self, file: &AccountsFile) -> Result<(), RegistryError> {
        self.paths.ensure_layout()?;
        let bytes = serde_json::to_vec_pretty(file)?;
        atomic_write_private(&self.paths.accounts_file(), &bytes)?;
        Ok(())
    }

    pub fn list_accounts(&self) -> Result<Vec<AccountRecord>, RegistryError> {
        Ok(self.load_accounts_file()?.accounts.into_values().collect())
    }

    pub fn get_account(&self, account_id: &str) -> Result<AccountRecord, RegistryError> {
        self.load_accounts_file()?
            .accounts
            .remove(account_id)
            .ok_or_else(|| RegistryError::AccountNotFound(account_id.to_owned()))
    }

    pub fn account_dir(&self, account_id: &str) -> PathBuf {
        self.paths.account_dir(account_id)
    }

    /// Create a new isolated Omni Account backed by `plugin_id`.
    pub fn create_account(
        &self,
        account_id: String,
        plugin_id: String,
        label: Option<String>,
    ) -> Result<AccountRecord, RegistryError> {
        if !is_valid_account_id(&account_id) {
            return Err(RegistryError::InvalidAccountId(account_id));
        }
        let plugin = self.get_plugin(&plugin_id)?;
        let mut store = self.load_accounts_file()?;
        if store.accounts.contains_key(&account_id) {
            return Err(RegistryError::AccountExists(account_id));
        }
        if plugin.manifest.isolation == IsolationMode::SystemHome
            && let Some(existing) = store
                .accounts
                .values()
                .find(|a| a.plugin_id == plugin_id)
        {
            return Err(RegistryError::SystemHomeAccountLimit {
                plugin: plugin_id,
                existing: existing.id.clone(),
            });
        }

        let dir = self.paths.account_dir(&account_id);
        ensure_private_dir(&dir)?;

        let record = AccountRecord {
            id: account_id.clone(),
            plugin_id,
            label: label.unwrap_or_else(|| account_id.clone()),
            created_at: now_iso(),
            enabled: true,
            metadata: serde_json::Value::Null,
        };
        store.accounts.insert(account_id, record.clone());
        self.save_accounts_file(&store)?;
        Ok(record)
    }

    pub fn delete_account(&self, account_id: &str) -> Result<(), RegistryError> {
        let mut store = self.load_accounts_file()?;
        if store.accounts.remove(account_id).is_none() {
            return Err(RegistryError::AccountNotFound(account_id.to_owned()));
        }
        self.save_accounts_file(&store)?;
        let dir = self.paths.account_dir(account_id);
        if dir.exists() {
            fs::remove_dir_all(dir)?;
        }
        Ok(())
    }
}

pub(crate) fn load_plugin_dir(dir: &Path) -> Result<LoadedPlugin, RegistryError> {
    let manifest_path = dir.join("plugin.toml");
    let raw = fs::read_to_string(&manifest_path)?;
    let manifest: PluginManifest =
        toml::from_str(&raw).map_err(|e| RegistryError::InvalidManifest {
            path: manifest_path.display().to_string(),
            reason: e.to_string(),
        })?;
    let entry = PathBuf::from(&manifest.entrypoint);
    let executable = if entry.is_absolute() {
        entry
    } else {
        dir.join(entry)
    };
    Ok(LoadedPlugin {
        manifest,
        dir: dir.to_path_buf(),
        executable,
    })
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let name = entry.file_name();
        if name == ".git" {
            continue;
        }
        let from = entry.path();
        let to = dst.join(name);
        if from.is_dir() {
            copy_dir_recursive(&from, &to)?;
        } else {
            fs::copy(&from, &to)?;
            #[cfg(unix)]
            {
                let perms = fs::metadata(&from)?.permissions();
                let _ = fs::set_permissions(&to, perms);
            }
        }
    }
    Ok(())
}

struct TempDirCleanup(PathBuf);
impl Drop for TempDirCleanup {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write_manifest(dir: &Path, id: &str, isolation: &str) {
        fs::create_dir_all(dir).unwrap();
        let toml = format!(
            r#"
id = "{id}"
name = "{id}"
version = "0.1.0"
entrypoint = "./bin"
isolation = "{isolation}"
"#
        );
        fs::write(dir.join("plugin.toml"), toml).unwrap();
        fs::write(dir.join("bin"), "#!/bin/sh\n").unwrap();
    }

    #[test]
    fn enforces_multi_account_vs_system_home_isolation() {
        let tmp = tempfile::tempdir().unwrap();
        let reg = Registry::new(OmniPaths::new(tmp.path().join("home")));
        let src_codex = tmp.path().join("src-codex");
        let src_agy = tmp.path().join("src-agy");
        write_manifest(&src_codex, "codex", "account_dir");
        write_manifest(&src_agy, "antigravity", "system_home");

        reg.install_plugin(src_codex.to_str().unwrap()).unwrap();
        reg.install_plugin(src_agy.to_str().unwrap()).unwrap();

        // Multiple accounts allowed for account_dir plugins.
        reg.create_account("codex-1".into(), "codex".into(), None).unwrap();
        reg.create_account("codex-2".into(), "codex".into(), None).unwrap();
        reg.create_account("codex-3".into(), "codex".into(), None).unwrap();

        // SystemHome plugin capped at one account.
        reg.create_account("agy-main".into(), "antigravity".into(), None).unwrap();
        let err = reg
            .create_account("agy-second".into(), "antigravity".into(), None)
            .unwrap_err();
        assert!(matches!(err, RegistryError::SystemHomeAccountLimit { .. }));
    }

    #[test]
    fn refuses_plugin_ids_that_escape_the_plugins_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let reg = Registry::new(OmniPaths::new(tmp.path().join("home")));
        let victim = tmp.path().join("home").join("victim");
        fs::create_dir_all(&victim).unwrap();
        let src = tmp.path().join("src-evil");
        write_manifest(&src, "../victim", "account_dir");

        assert!(reg.install_plugin(src.to_str().unwrap()).is_err());
        assert!(reg.remove_plugin("../victim").is_err());
        assert!(victim.is_dir(), "a traversing id must not delete outside plugins/");
    }
}
