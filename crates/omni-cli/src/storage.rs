//! `omni storage`, and archiving and deleting sessions. They ask the running Omni, because it knows
//! which sessions are in use. If none runs, they do the work themselves.

use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use clap::Subcommand;
use omni_core::acp_server::AcpConnection;
use omni_core::storage::policy::show_size;
use omni_core::{OmniEngine, OmniPaths};
use serde_json::{Value, json};
use tokio::net::UnixStream;
use tokio::sync::mpsc;

/// A first clean-up can have tens of gigabytes to go through.
const LONG: Duration = Duration::from_secs(3600);

#[derive(Subcommand)]
pub enum StorageCmd {
    /// What each profile keeps, whom it is for, and how much space it needs
    Profiles {
        #[arg(long)]
        json: bool,
    },
    /// Choose a profile: agent, editor, ephemeral or complete. Other settings stay as they are
    Use {
        profile: String,
        #[arg(long)]
        json: bool,
    },
    /// Clean up now instead of within the hour
    Apply {
        /// Only say what would be freed
        #[arg(long)]
        dry_run: bool,
        /// Also sessions from before Omni's first clean-up, if `apply_to_past = false` spares them
        #[arg(long)]
        past: bool,
        #[arg(long)]
        json: bool,
    },
    /// Write packed sessions as plain files again, for an Omni older than 2.6.0
    Unpack {
        /// Only this session
        session_id: Option<String>,
    },
}

pub async fn run(paths: &OmniPaths, action: Option<StorageCmd>, json: bool) -> Result<()> {
    match action {
        None => {
            let report = ask(paths, "_omni/storage/get", json!({})).await?;
            show(&report, json, print_report)
        }
        Some(StorageCmd::Profiles { json }) => {
            let report = ask(paths, "_omni/storage/get", json!({})).await?;
            show(&report["profiles"], json, |list| print_profiles(list, report["profile"].as_str()))
        }
        Some(StorageCmd::Use { profile, json }) => {
            let report = ask(paths, "_omni/storage/get", json!({})).await?;
            if let Some(problem) = report["problem"].as_str() {
                anyhow::bail!("{problem}");
            }
            let mut config = report["config"].clone();
            config["profile"] = json!(profile);
            let report = ask(paths, "_omni/storage/set", json!({ "config": config })).await?;
            show(&report, json, |_| {
                println!("Omni now uses `{profile}`. The next clean-up is within an hour, or now with `omni storage apply`.");
            })
        }
        Some(StorageCmd::Apply { dry_run, past, json }) => {
            let round = ask(paths, "_omni/storage/apply", json!({ "dryRun": dry_run, "past": past })).await?;
            show(&round, json, print_round)
        }
        Some(StorageCmd::Unpack { session_id }) => {
            let done = ask(paths, "_omni/storage/unpack", json!({ "sessionId": session_id })).await?;
            println!("Unpacked sessions: {}. What was cut from them earlier stays cut.", done["unpacked"]);
            if UnixStream::connect(paths.socket_path()).await.is_ok() {
                println!("The running Omni packs them again within an hour. Stop it first if you go back to an older version.");
            }
            Ok(())
        }
    }
}

pub async fn archive(paths: &OmniPaths, id: &str, level: Option<String>) -> Result<()> {
    let done = ask(paths, "_omni/sessions/archive", json!({ "sessionId": id, "level": level })).await?;
    let freed = show_size(number(&done["freedBytes"]));
    println!("Archived session `{id}` and freed {freed}. A new message takes it out again.");
    Ok(())
}

pub async fn unarchive(paths: &OmniPaths, id: &str) -> Result<()> {
    ask(paths, "_omni/sessions/unarchive", json!({ "sessionId": id })).await?;
    println!("Session `{id}` is no longer archived. What was cut from it stays cut.");
    Ok(())
}

pub async fn delete(paths: &OmniPaths, id: &str) -> Result<()> {
    let done = ask(paths, "_omni/sessions/delete", json!({ "sessionId": id, "everywhere": true })).await?;
    println!("Deleted session `{id}`");
    for left in done["notDeleted"].as_array().into_iter().flatten() {
        println!(
            "  {} still has conversation {} (account {}). Omni tries again tomorrow.",
            text(&left["pluginId"]),
            text(&left["nativeSessionId"]),
            text(&left["accountId"])
        );
    }
    Ok(())
}

async fn ask(paths: &OmniPaths, method: &str, params: Value) -> Result<Value> {
    let socket = paths.socket_path();
    if UnixStream::connect(&socket).await.is_ok() {
        return crate::socket_rpc_with_timeout(&socket, method, params, LONG).await.map_err(|err| {
            if err.to_string().ends_with(&format!("method not found: {method}")) {
                err.context("the Omni that is running is older than this command. Run `omni service restart`")
            } else {
                err
            }
        });
    }
    let engine = OmniEngine::open(paths.clone())?;
    let (to, mut from) = mpsc::unbounded_channel::<String>();
    let connection = AcpConnection::new(Arc::clone(&engine), to);
    connection.handle_line(json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string());
    let answer = loop {
        let line = from.recv().await.context("no answer")?;
        let message: Value = serde_json::from_str(&line)?;
        if message["id"] == 1 {
            break message;
        }
    };
    engine.shutdown().await;
    match answer.get("error") {
        Some(err) => anyhow::bail!("{}", text(&err["message"])),
        None => Ok(answer["result"].clone()),
    }
}

fn show(value: &Value, as_json: bool, print: impl FnOnce(&Value)) -> Result<()> {
    if as_json {
        println!("{}", serde_json::to_string_pretty(value)?);
    } else {
        print(value);
    }
    Ok(())
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or("?")
}

fn number(value: &Value) -> u64 {
    value.as_u64().unwrap_or(0)
}

fn print_report(report: &Value) {
    let usage = &report["usage"];
    println!("Omni uses {}", show_size(number(&usage["total"]["bytes"])));
    let line = |name: &str, part: &str, more: String| {
        let bytes = number(&usage[part]["bytes"]);
        if bytes > 0 {
            println!("  {name:<20}{:>8}  {more}", show_size(bytes));
        }
    };
    let (sessions, copies) = (&usage["sessions"], &usage["providerCopies"]);
    line("Sessions", "sessions", format!("{}, {} of it packed", sessions["count"], show_size(number(&sessions["packedBytes"]))));
    line("Pictures", "pictures", String::new());
    line("Provider copies", "providerCopies", format!("{} conversations, {} in use", copies["count"], copies["inUseCount"]));
    line("Logs, databases", "logs", String::new());
    line("Provider settings", "providerSettings", String::new());
    line("Programs", "programs", String::new());
    line("Omni 0.x sessions", "olderVersions", format!("{}. Omni 2 cannot open them and leaves them alone", usage["olderVersions"]["count"]));
    let known: u64 = usage.as_object().into_iter().flatten().filter(|(part, _)| *part != "total").map(|(_, part)| number(&part["bytes"])).sum();
    let other = number(&usage["total"]["bytes"]).saturating_sub(known);
    if other > 1_000_000 {
        println!("  {:<20}{:>8}  not from Omni 2. Omni leaves it alone", "Other files", show_size(other));
    }
    if let Some(problem) = report["problem"].as_str() {
        println!("\nProblem: {problem}");
    }
    println!("\nProfile: {}. `omni storage profiles` shows the others.", text(&report["profile"]));
    println!("Settings: {}", text(&report["configPath"]));
    if report["lastRound"].is_object() {
        let last = &report["lastRound"];
        println!(
            "Last clean-up: {}, freed {}. All together: {}. Last looked: {}.",
            text(&last["at"]),
            show_size(number(&last["freedBytes"])),
            show_size(number(&report["freedSoFar"])),
            text(&report["lastCheck"])
        );
        print_problems(last);
    }
}

fn print_profiles(list: &Value, current: Option<&str>) {
    for profile in list.as_array().into_iter().flatten() {
        let name = text(&profile["name"]);
        println!("{name}{}", if current == Some(name) { "  (in use)" } else { "" });
        println!("  For:   {}", text(&profile["madeFor"]));
        println!("  Does:  {}", text(&profile["whatItDoes"]));
        println!(
            "  Size:  {} GB where `complete` needs 100 GB, after a year of the same work ({} GB after a month)\n",
            profile["gbOf100"], profile["gbOf100AfterAMonth"]
        );
    }
    println!("Choose one with `omni storage use <profile>`. An app can choose another one for a session.");
}

fn print_round(round: &Value) {
    let verb = if round["dryRun"] == true { "Would free" } else { "Freed" };
    println!("{verb} {}", show_size(number(&round["freedBytes"])));
    for (name, part) in [
        ("Unused provider copies", "providerCopies"),
        ("Sessions made smaller", "sessions"),
        ("Sessions deleted", "deletedSessions"),
        ("Pictures", "pictures"),
        ("Logs", "logs"),
    ] {
        let (count, bytes) = (number(&round[part]["count"]), number(&round[part]["bytes"]));
        if bytes > 0 {
            let count = if part == "logs" { String::new() } else { count.to_string() };
            println!("  {name:<24}{:>8}  {count}", show_size(bytes));
        }
    }
    print_problems(round);
}

fn print_problems(round: &Value) {
    for problem in round["problems"].as_array().into_iter().flatten() {
        println!("  Problem: {}", text(problem));
    }
}
