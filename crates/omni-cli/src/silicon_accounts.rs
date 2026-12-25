//! Silicon Accounts integration and Silicon Apps CLI contract (`accounts`, `login`, `logout`).
//!
//! Silicon Accounts identity is independent of per-harness inference provider logins
//! (`omni account` / `omni auth`). It is what the plugin store knows you by: needed to
//! publish, and to add private plugins.

use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use omni_core::{OmniPaths, plugin_store};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

pub const APP_ID: &str = "omni";
pub const DEFAULT_ACCOUNTS_URL: &str = "https://accounts.teamofsilicons.com";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct StoredSiliconSession {
    token: String,
    #[serde(default)]
    account: Option<Value>,
    /// When the store session ends (RFC 3339). Files from before sign-in was exchanged lack it and count as signed out.
    #[serde(default)]
    expires_at: Option<String>,
}

fn accounts_url() -> String {
    std::env::var("ACCOUNTS_URL")
        .ok()
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_ACCOUNTS_URL.to_owned())
}

fn base_url() -> String {
    plugin_store::store_url()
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
    let (authenticated, account) = match load_session(paths) {
        Some(sess) => (true, sess.account),
        None => (false, None),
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

/// The saved store session, if there is one and it has not expired. Works offline.
fn load_session(paths: &OmniPaths) -> Option<StoredSiliconSession> {
    let raw = fs::read_to_string(session_file_path(paths)).ok()?;
    let session: StoredSiliconSession = serde_json::from_str(&raw).ok()?;
    let live = session
        .expires_at
        .as_deref()
        .is_some_and(|at| !plugin_store::session_expired(at));
    (live && !session.token.trim().is_empty()).then_some(session)
}

/// The store session token when signed in. `omni add` sends it so private plugins resolve.
pub fn session_token(paths: &OmniPaths) -> Option<String> {
    load_session(paths).map(|s| s.token)
}

fn require_session(paths: &OmniPaths) -> Result<String> {
    session_token(paths).context(
        "not signed in, or the 30-minute session ended. Run: silicon-accounts login --app omni -q | omni login --slt-stdin",
    )
}

pub async fn login(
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
    // An SLT is single-use and dies in two minutes, so it is traded for a store session right away.
    let exchanged = plugin_store::exchange_slt(&token)
        .await
        .map_err(anyhow::Error::msg)?;
    let session = StoredSiliconSession {
        token: exchanged["session_token"]
            .as_str()
            .context("the plugin store returned no session")?
            .to_owned(),
        account: exchanged.get("account").cloned(),
        expires_at: exchanged["expires_at"].as_str().map(str::to_owned),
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

pub async fn publish(
    paths: &OmniPaths,
    dir: &Path,
    target: Option<&str>,
    org: Option<&str>,
    visibility: Option<&str>,
    json_out: bool,
) -> Result<()> {
    let token = require_session(paths)?;
    let plugin = plugin_store::publish(dir, target, org, visibility, &token)
        .await
        .map_err(anyhow::Error::msg)?;
    if json_out {
        println!("{}", serde_json::to_string_pretty(&plugin)?);
        return Ok(());
    }
    let id = plugin["id"].as_str().unwrap_or_default();
    let private = plugin["visibility"] == "private";
    println!(
        "Published `{id}` as {} ({}).",
        plugin["owner"]["id"].as_str().unwrap_or("you"),
        if private { "private" } else { "public" }
    );
    if private {
        println!("Give others access with: omni invite {id} <c:name|si:name>");
    }
    println!("Install with: omni add {id}");
    Ok(())
}

/// Invites accounts to a private plugin and/or removes them; with neither, shows who has access.
pub async fn access(
    paths: &OmniPaths,
    plugin: &str,
    invite: &[String],
    remove: &[String],
    json_out: bool,
) -> Result<()> {
    let token = require_session(paths)?;
    let result = plugin_store::update_access(plugin, invite, remove, &token)
        .await
        .map_err(anyhow::Error::msg)?;
    if json_out {
        println!("{}", serde_json::to_string_pretty(&result)?);
        return Ok(());
    }
    let invited: Vec<&str> = result["access"]
        .as_array()
        .map(|list| list.iter().filter_map(|a| a["id"].as_str()).collect())
        .unwrap_or_default();
    println!(
        "`{plugin}` is {}. Invited: {}",
        result["visibility"].as_str().unwrap_or("public"),
        if invited.is_empty() { "nobody".to_owned() } else { invited.join(", ") }
    );
    if result["visibility"] != "private" {
        println!("It is public, so invites change nothing until you run: omni publish --private");
    }
    Ok(())
}
