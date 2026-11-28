//! Silicon Accounts integration and Silicon Apps CLI contract (`accounts`, `login`, `logout`).
//!
//! Silicon Accounts identity is independent of per-harness inference provider logins
//! (`omni account` / `omni auth`).

use std::fs;
use std::io::{self, Read};
use std::path::PathBuf;

use anyhow::{Context, Result, bail};
use omni_core::OmniPaths;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const APP_ID: &str = "omni";
pub const DEFAULT_ACCOUNTS_URL: &str = "https://accounts.teamofsilicons.com";
pub const DEFAULT_BASE_URL: &str = "https://omni.teamofsilicons.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredSiliconSession {
    token: String,
    #[serde(default)]
    account: Option<Value>,
}

fn accounts_url() -> String {
    std::env::var("ACCOUNTS_URL")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_ACCOUNTS_URL.to_owned())
}

fn base_url() -> String {
    std::env::var("OMNI_BASE_URL")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_BASE_URL.to_owned())
}

fn session_file_path(paths: &OmniPaths) -> PathBuf {
    if let Some(silicon_home) = std::env::var_os("SILICON_HOME").filter(|v| !v.is_empty()) {
        return PathBuf::from(silicon_home)
            .join(".omni")
            .join("silicon-account.json");
    }
    paths.root.join("silicon-account.json")
}

pub fn print_accounts(json_out: bool) -> Result<()> {
    let payload = json!({
        "app_id": APP_ID,
        "accounts_url": accounts_url(),
        "base_url": base_url(),
        "client": "silicon-omni",
        "version": env!("CARGO_PKG_VERSION"),
    });
    if json_out {
        println!("{}", serde_json::to_string_pretty(&payload)?);
    } else {
        println!("App ID:       {APP_ID}");
        println!("Accounts URL: {}", accounts_url());
        println!("Website:      {}", base_url());
        println!("Version:      {}", env!("CARGO_PKG_VERSION"));
    }
    Ok(())
}

pub fn print_login_status(paths: &OmniPaths, json_out: bool) -> Result<()> {
    let path = session_file_path(paths);
    let stored = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<StoredSiliconSession>(&raw).ok());

    let (authenticated, account) = match stored {
        Some(sess) if !sess.token.trim().is_empty() => (true, sess.account),
        _ => (false, None),
    };

    if json_out {
        let payload = json!({
            "app_id": APP_ID,
            "authenticated": authenticated,
            "account": account,
        });
        println!("{}", serde_json::to_string_pretty(&payload)?);
    } else if authenticated {
        let label = account
            .as_ref()
            .and_then(|a| a.get("id").or_else(|| a.get("display_name")))
            .and_then(Value::as_str)
            .unwrap_or("signed in");
        println!("Signed in to Silicon Accounts ({label}).");
    } else {
        println!("Not signed in to Silicon Accounts.");
    }
    Ok(())
}

pub fn login(
    paths: &OmniPaths,
    slt: Option<String>,
    slt_stdin: bool,
    json_out: bool,
) -> Result<()> {
    if slt.is_some() && slt_stdin {
        bail!("use either --slt or --slt-stdin, not both");
    }
    let token = if slt_stdin {
        let mut buf = String::new();
        io::stdin()
            .take(65_537)
            .read_to_string(&mut buf)
            .context("read SLT from stdin")?;
        if buf.len() > 65_536 {
            bail!("SLT input is too large");
        }
        buf.trim().to_owned()
    } else if let Some(t) = slt {
        t.trim().to_owned()
    } else {
        bail!(
            "pass a Silicon Login Token via `--slt <TOKEN>` or `--slt-stdin` (e.g. `silicon-accounts login --app omni -q | omni login --slt-stdin`)"
        );
    };

    if token.is_empty() {
        bail!("SLT token must not be empty");
    }

    let path = session_file_path(paths);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).with_context(|| format!("create {}", parent.display()))?;
    }
    let session = StoredSiliconSession {
        token,
        account: None,
    };
    let data = serde_json::to_vec_pretty(&session)?;
    fs::write(&path, data).with_context(|| format!("write {}", path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }

    print_login_status(paths, json_out)
}

pub fn logout(paths: &OmniPaths, json_out: bool) -> Result<()> {
    let path = session_file_path(paths);
    if path.exists() {
        let _ = fs::remove_file(&path);
    }
    if json_out {
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({
                "app_id": APP_ID,
                "authenticated": false,
                "logged_out": true,
            }))?
        );
    } else {
        println!("Signed out of Silicon Accounts.");
    }
    Ok(())
}
