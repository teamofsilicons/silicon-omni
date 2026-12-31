//! `OMNI_HOME` directory layout and strict Unix file permissions (`0700` / `0600`).

use std::fs;
use std::io;
use std::path::{Path, PathBuf};

/// All filesystem locations owned by one Omni daemon instance.
#[derive(Debug, Clone)]
pub struct OmniPaths {
    pub root: PathBuf,
}

impl OmniPaths {
    /// Resolve from `OMNI_HOME` or default to `~/.omni`.
    pub fn from_env() -> Self {
        let root = std::env::var_os("OMNI_HOME")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| dirs_home().join(".omni"));
        Self { root }
    }

    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn sessions_dir(&self) -> PathBuf {
        self.root.join("sessions")
    }

    /// What running turns have so far, see `turn_file`.
    pub fn turns_dir(&self) -> PathBuf {
        self.root.join("turns")
    }

    pub fn blobs_dir(&self) -> PathBuf {
        self.root.join("blobs")
    }

    pub fn plugins_dir(&self) -> PathBuf {
        self.root.join("plugins")
    }

    pub fn accounts_dir(&self) -> PathBuf {
        self.root.join("accounts")
    }

    pub fn account_dir(&self, account_id: &str) -> PathBuf {
        self.accounts_dir().join(account_id)
    }

    pub fn accounts_file(&self) -> PathBuf {
        self.root.join("accounts.json")
    }

    pub fn routing_file(&self) -> PathBuf {
        self.root.join("routing.json")
    }

    pub fn session_log(&self, session_id: &str) -> PathBuf {
        self.sessions_dir().join(format!("{session_id}.jsonl"))
    }

    /// The older part of a session, see `storage::packed`.
    pub fn session_packed(&self, session_id: &str) -> PathBuf {
        self.sessions_dir().join(format!("{session_id}.jsonl.zst"))
    }

    pub fn session_meta(&self, session_id: &str) -> PathBuf {
        self.sessions_dir().join(format!("{session_id}.meta.json"))
    }

    pub fn blob_path(&self, blob_id: &str) -> PathBuf {
        self.blobs_dir().join(blob_id)
    }

    pub fn socket_path(&self) -> PathBuf {
        self.root.join("omni.sock")
    }

    pub fn pid_file(&self) -> PathBuf {
        self.root.join("daemon.pid")
    }

    pub fn traces_db(&self) -> PathBuf {
        self.root.join("traces.db")
    }

    pub fn limits_cache_file(&self) -> PathBuf {
        self.root.join("limits-cache.json")
    }

    pub fn models_cache_file(&self) -> PathBuf {
        self.root.join("models-cache.json")
    }

    pub fn logs_dir(&self) -> PathBuf {
        self.root.join("logs")
    }

    pub fn bin_dir(&self) -> PathBuf {
        self.root.join("bin")
    }

    /// Ensure all core directories exist with mode `0700`.
    pub fn ensure_layout(&self) -> io::Result<()> {
        for dir in [
            self.root.clone(),
            self.sessions_dir(),
            self.blobs_dir(),
            self.plugins_dir(),
            self.accounts_dir(),
        ] {
            ensure_private_dir(&dir)?;
        }
        Ok(())
    }
}

pub fn dirs_home() -> PathBuf {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."))
}

pub fn ensure_private_dir(path: &Path) -> io::Result<()> {
    fs::create_dir_all(path)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o700));
    }
    Ok(())
}

pub fn set_private_file_perms(path: &Path) -> io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

/// Atomically write bytes to `path` (`0600`, fsynced staging file, atomic rename).
pub fn atomic_write_private(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        ensure_private_dir(parent)?;
    }
    let tmp = path.with_extension(format!(
        "tmp.{}",
        uuid::Uuid::new_v4().simple()
    ));
    {
        use std::io::Write;
        let mut file = fs::File::create(&tmp)?;
        set_private_file_perms(&tmp)?;
        file.write_all(bytes)?;
        file.sync_all()?;
    }
    fs::rename(&tmp, path)?;
    Ok(())
}
