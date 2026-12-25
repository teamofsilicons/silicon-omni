//! Unified `omni` binary: daemon + ACP bridge + plugin/account/auth/limits CLI + local dashboard.

use std::io::{self, Write};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use omni_core::acp_server::{serve_acp_stdio, serve_acp_stream};
use omni_core::{OmniEngine, OmniPaths};
use omni_protocol::{AuthStep, OAuthCallback};
use serde_json::{Map, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{UnixListener, UnixStream};

mod init;
mod silicon_accounts;

#[derive(Parser)]
#[command(
    name = "omni",
    version,
    about = "ACP-native multi-harness agent orchestrator"
)]
struct Cli {
    /// Override OMNI_HOME state directory
    #[arg(long, global = true)]
    home: Option<PathBuf>,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Run the persistent Omni daemon (Unix socket ACP + embedded local dashboard)
    Daemon {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 4242)]
        port: u16,
        #[arg(long)]
        no_dashboard: bool,
        /// Idle seconds with zero connected clients & zero active turns before entering Sleep mode (0 = never sleep)
        #[arg(long, default_value_t = omni_core::engine::DEFAULT_SLEEP_AFTER_SECS)]
        sleep_after_secs: u64,
    },
    /// Install and manage Omni as an independent always-alive background OS service
    Service {
        #[command(subcommand)]
        action: ServiceCmd,
    },
    /// Speak ACP v1 over stdio (bridges to the local daemon, or runs standalone)
    Acp {
        /// Run in-process without connecting to the persistent daemon
        #[arg(long)]
        standalone: bool,
    },
    /// Manage out-of-process harness plugins
    Plugin {
        #[command(subcommand)]
        action: PluginCmd,
    },
    /// Create a working Python 3.9+ plugin with an offline example
    #[command(long_about = "Create a working Python 3.9+ plugin. With a name, create a new subfolder. With no name, use the current empty folder if its name is a valid plugin id, otherwise create ./my-plugin. Existing files are never replaced. Nothing is installed or published.")]
    Init {
        /// New folder and store id, for example my-plugin
        name: Option<String>,
        /// Print the generated id, path, files and runtime as JSON
        #[arg(long)]
        json: bool,
    },
    /// Browse plugins available to install. Filter by id, name, description or publisher.
    Search {
        query: Option<String>,
        /// Return an array of plugin summaries
        #[arg(long)]
        json: bool,
    },
    /// Add a plugin from the Omni plugin store (`omni add claude-code`, `omni add name@1.2.3`)
    Add { plugin: String },
    /// Publish a plugin folder (plugin.toml + its executable) to the Omni plugin store; needs `omni login`
    Publish {
        #[arg(default_value = ".")]
        dir: PathBuf,
        /// Platform this build is for: linux-x86_64, linux-aarch64, macos-x86_64 or macos-aarch64 (default: this machine)
        #[arg(long)]
        target: Option<String>,
        /// Publish for an organization you own or administer
        #[arg(long)]
        org: Option<String>,
        /// Only the owning team and invited accounts can see and add the plugin
        #[arg(long, conflicts_with = "public")]
        private: bool,
        /// Make a private plugin public
        #[arg(long)]
        public: bool,
        #[arg(long)]
        json: bool,
    },
    /// Invite accounts (`c:name`, `si:name`) to a private plugin you own; with none, show who has access
    Invite {
        plugin: String,
        accounts: Vec<String>,
        #[arg(long)]
        json: bool,
    },
    /// Remove accounts from a private plugin you own
    Uninvite {
        plugin: String,
        #[arg(required = true)]
        accounts: Vec<String>,
        #[arg(long)]
        json: bool,
    },
    /// Manage multi-account isolated profiles per plugin
    Account {
        #[command(subcommand)]
        action: AccountCmd,
    },
    /// Authenticate accounts using each plugin's schema-driven auth steps
    Auth {
        #[command(subcommand)]
        action: AuthCmd,
    },
    /// Show normalized usage limits across all accounts
    Limits {
        /// Optional specific account ID
        account_id: Option<String>,
        #[arg(long)]
        force: bool,
        #[arg(long)]
        json: bool,
    },
    /// Diagnose Omni daemon, plugins, harnesses, and accounts
    Doctor {
        #[arg(long)]
        json: bool,
    },
    /// List available `<account>/<model>` targets across all accounts (with canonical 4-key IDs & tiers)
    Models {
        account_id: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Inspect and manage canonical routing, plan tiers, replacement rules, and work categories
    Route {
        #[command(subcommand)]
        action: RouteCmd,
    },
    /// Inspect persisted canonical sessions
    Session {
        #[command(subcommand)]
        action: SessionCmd,
    },
    /// Run the standalone local web dashboard (talks to Omni purely over ACP)
    Dashboard {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 4242)]
        port: u16,
        /// Optional path to Omni's ACP Unix socket (defaults to $OMNI_HOME/omni.sock)
        #[arg(long)]
        socket: Option<PathBuf>,
    },
    /// Show Silicon Accounts integration metadata
    Accounts {
        #[arg(long)]
        json: bool,
    },
    /// Sign in with Silicon Accounts or inspect login status
    Login {
        #[command(subcommand)]
        action: Option<LoginCmd>,
        /// Silicon Login Token (SLT)
        #[arg(long)]
        slt: Option<String>,
        /// Read Silicon Login Token (SLT) from stdin
        #[arg(long)]
        slt_stdin: bool,
        #[arg(long)]
        json: bool,
    },
    /// Sign out of Silicon Accounts
    Logout {
        #[arg(long)]
        json: bool,
    },
}

#[derive(Subcommand)]
enum LoginCmd {
    /// Show Silicon Accounts authentication status
    Status {
        #[arg(long)]
        json: bool,
    },
}

#[derive(Subcommand)]
enum PluginCmd {
    List {
        #[arg(long)]
        json: bool,
    },
    /// Install a plugin from a local directory or git URL
    Install { source: String },
    /// Remove an installed plugin
    Remove { plugin_id: String },
}

#[derive(Subcommand)]
enum AccountCmd {
    List {
        #[arg(long)]
        json: bool,
    },
    Create {
        id: String,
        #[arg(long)]
        plugin: String,
        #[arg(long)]
        label: Option<String>,
    },
    Delete { id: String },
}

#[derive(Subcommand)]
enum AuthCmd {
    /// List available auth methods for an installed plugin
    Methods {
        plugin_id: String,
        #[arg(long)]
        json: bool,
    },
    Status {
        account_id: String,
        #[arg(long)]
        json: bool,
    },
    /// Interactive login wizard (auto-detects local redirects AND accepts pasted redirect URLs/codes for remote servers)
    Login {
        account_id: String,
        #[arg(long)]
        slot: Option<String>,
        #[arg(long)]
        method: Option<String>,
    },
    /// Start a non-interactive auth step on the running omni daemon (for remote apps / scripts)
    Start {
        account_id: String,
        #[arg(long)]
        slot: Option<String>,
        #[arg(long)]
        method: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Submit a redirect URL, auth code, form payload, poll, or cancel to an active daemon auth step
    Submit {
        account_id: String,
        #[arg(long)]
        step: String,
        /// Full redirect URL (e.g. `http://localhost:54321/callback?code=...&state=...`)
        #[arg(long)]
        url: Option<String>,
        /// Authorization code or redirect URL
        #[arg(long)]
        code: Option<String>,
        /// Poll an active OAuth or device-code step for completion
        #[arg(long)]
        poll: bool,
        /// Cancel an active OAuth or device-code step and free its local listener
        #[arg(long)]
        cancel: bool,
        /// Raw JSON object payload for form or custom steps
        #[arg(long)]
        payload: Option<String>,
        #[arg(long)]
        json: bool,
    },
    Logout {
        account_id: String,
        #[arg(long)]
        slot: Option<String>,
    },
}

#[derive(Subcommand)]
enum ServiceCmd {
    /// Install & start Omni as a persistent background LaunchAgent (macOS) or systemd user service (Linux)
    Install {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 4242)]
        port: u16,
        #[arg(long)]
        no_dashboard: bool,
        #[arg(long, default_value_t = omni_core::engine::DEFAULT_SLEEP_AFTER_SECS)]
        sleep_after_secs: u64,
    },
    /// Stop and remove the installed Omni background service
    Uninstall,
    /// Show background service status, live power state (active/sleeping), and warm process counts
    Status {
        #[arg(long)]
        json: bool,
    },
    /// Restart the installed Omni background service
    Restart,
    /// Put an idle running Omni daemon into Sleep mode immediately (shuts down warm harnesses & plugins)
    Sleep {
        #[arg(long)]
        force: bool,
    },
}

#[derive(Subcommand)]
enum RouteCmd {
    /// Print the current routing config (`~/.omni/routing.json`)
    Show {
        #[arg(long)]
        json: bool,
    },
    /// Resolve one or more canonical queries, work categories, or fallback selectors
    Resolve {
        /// Ordered selectors (e.g. `claude/opus/>4.5/high/fast` or `design` or `claude/opus` `gemini/neon`)
        #[arg(required = true)]
        selectors: Vec<String>,
        #[arg(long)]
        effort: Option<String>,
        #[arg(long)]
        fast: bool,
        #[arg(long)]
        json: bool,
    },
    /// List configured work-based categories (`design`, `code`, `research`, `fast`, `economy`, `open-weight`)
    Categories {
        #[arg(long)]
        json: bool,
    },
    /// Sync work-based categories from upstream (`omni.teamofsilicons.com/categories.json`) using 3-way merge
    Sync {
        #[arg(long)]
        url: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Manage replacement redirect rules (e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`)
    Replace {
        #[command(subcommand)]
        action: ReplaceCmd,
    },
    /// Choose how Omni switches between accounts, and add your own rules
    Switch {
        #[command(subcommand)]
        action: SwitchCmd,
    },
    /// Override an account's plan tier (`20x`, `10x`, `team`, `1x`, `local`, `api`, or `auto`)
    Tier {
        account_id: String,
        tier: String,
    },
}

#[derive(Subcommand)]
enum SwitchCmd {
    /// List the switching algorithms and their settings
    List {
        #[arg(long)]
        json: bool,
    },
    /// Use an algorithm for everything, or for one model family
    Use {
        /// Algorithm id. With --family, `default` follows the main choice again
        id: String,
        /// Model family, e.g. `claude` or `gpt`
        #[arg(long)]
        family: Option<String>,
    },
    /// Create your own algorithm on top of a built-in strategy
    Create {
        id: String,
        /// round_robin, most_left, drain_first, reset_soonest, weighted or least_busy
        #[arg(long, default_value = "round_robin")]
        strategy: String,
        #[arg(long)]
        label: Option<String>,
    },
    /// Change an algorithm's settings
    Set {
        id: String,
        /// Leave an account at this percentage used (100 = only when it runs out)
        #[arg(long, value_parser = clap::value_parser!(u8).range(1..=100))]
        at: Option<u8>,
        /// Which limit counts: `any` (the fullest), or a window such as `5h` or `7d`
        #[arg(long, value_parser = parse_window)]
        window: Option<LimitWindow>,
        /// Choose among all plan tiers together
        #[arg(long)]
        across_tiers: Option<bool>,
        /// drain_first: accounts to use up first, in order (comma-separated). Pass "" to clear it
        #[arg(long, value_delimiter = ',')]
        order: Option<Vec<String>>,
        /// weighted: `account=weight`, repeatable
        #[arg(long = "weight", value_parser = parse_weight)]
        weights: Vec<(String, u32)>,
    },
    /// Delete an algorithm you created
    Delete { id: String },
    /// Add a rule, e.g. `omni route switch rule round_robin --when claude-1 --at 20 --to codex-2`
    Rule {
        /// Algorithm to add the rule to
        id: String,
        /// Account to watch
        #[arg(long)]
        when: String,
        /// Percentage used that triggers the switch
        #[arg(long, value_parser = clap::value_parser!(u8).range(1..=100))]
        at: u8,
        /// Which limit counts: `any` (the fullest), or a window such as `5h` or `7d`
        #[arg(long, value_parser = parse_window, default_value = "any")]
        window: LimitWindow,
        /// Account, `<account>/<model>`, model query or work category to continue on
        #[arg(long)]
        to: String,
    },
    /// Remove a rule by the id shown in `list`
    Unrule { id: String, rule_id: String },
}

/// `None` = whichever limit is fullest.
#[derive(Debug, Clone, Copy, PartialEq)]
struct LimitWindow(Option<u64>);

fn parse_window(raw: &str) -> Result<LimitWindow, String> {
    let raw = raw.trim().to_lowercase();
    if raw == "any" {
        return Ok(LimitWindow(None));
    }
    let unit = match raw.chars().last() {
        Some('h') => 3_600,
        Some('d') => 86_400,
        _ => 0,
    };
    raw.get(..raw.len().saturating_sub(1))
        .and_then(|n| n.parse::<u64>().ok())
        .and_then(|n| n.checked_mul(unit))
        .filter(|secs| *secs > 0)
        .map(|secs| LimitWindow(Some(secs)))
        .ok_or_else(|| "expected `any`, or hours or days such as `5h` or `7d`".into())
}

fn parse_weight(raw: &str) -> Result<(String, u32), String> {
    let (account, weight) = raw.split_once('=').ok_or("expected `account=weight`")?;
    let weight = weight.trim().parse().map_err(|_| "the weight must be a whole number")?;
    Ok((account.trim().to_owned(), weight))
}

fn window_name(secs: Option<u64>) -> String {
    match secs {
        None => "fullest limit".into(),
        Some(s) if s % 86_400 == 0 => format!("{}d limit", s / 86_400),
        Some(s) => format!("{}h limit", s / 3_600),
    }
}

async fn run_switch(engine: &OmniEngine, action: SwitchCmd) -> Result<()> {
    use omni_protocol::{SwitchAlgorithm, SwitchRule, SwitchStrategy};

    let mut cfg = engine.get_routing_config();
    let find = |cfg: &omni_protocol::RoutingConfig, id: &str| -> Result<String> {
        let typed = [id.trim().to_owned(), id.trim().to_lowercase().replace('-', "_")];
        if let Some(id) = typed.into_iter().find(|id| cfg.switch_algorithms.contains_key(id)) {
            return Ok(id);
        }
        let known: Vec<_> = cfg.switch_algorithms.keys().map(String::as_str).collect();
        anyhow::bail!("unknown algorithm `{id}`; available: {}", known.join(", "))
    };
    // A typo would otherwise save a rule that can never match.
    let check_account = |id: &str| -> Result<()> {
        let accounts = engine.list_accounts().map_err(anyhow::Error::msg)?;
        if accounts.iter().any(|a| a.id == id) {
            return Ok(());
        }
        let known: Vec<_> = accounts.iter().map(|a| a.id.as_str()).collect();
        anyhow::bail!("unknown account `{id}`; available: {}", known.join(", "))
    };

    let done = match action {
        SwitchCmd::List { json } => {
            if json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&serde_json::json!({
                        "switchAlgorithm": cfg.switch_algorithm,
                        "families": cfg.families.values()
                            .filter_map(|p| Some((p.family.clone(), p.switch_algorithm.clone()?)))
                            .collect::<std::collections::BTreeMap<_, _>>(),
                        "switchAlgorithms": cfg.switch_algorithms,
                    }))?
                );
                return Ok(());
            }
            for a in cfg.switch_algorithms.values() {
                let mark = if a.id == cfg.switch_algorithm { "*" } else { " " };
                let mut about = match a.switch_at_percent {
                    100 => "switches when an account runs out".into(),
                    n => format!("switches at {n}%"),
                };
                if a.switch_at_percent < 100 || a.window_secs.is_some() {
                    about.push_str(&format!(", counts the {}", window_name(a.window_secs)));
                }
                if a.across_tiers {
                    about.push_str(", all plan tiers together");
                }
                if a.strategy.as_str() != a.id {
                    about.push_str(&format!(", based on {}", a.strategy.as_str()));
                }
                println!("{mark} {:<16} {:<18} {about}", a.id, a.label);
                if !a.weights.is_empty() {
                    let shares: Vec<_> = a.weights.iter().map(|(id, w)| format!("{id}={w}")).collect();
                    println!("    weights: {}", shares.join(", "));
                }
                if !a.account_order.is_empty() {
                    println!("    order: {}", a.account_order.join(", "));
                }
                for rule in &a.rules {
                    println!(
                        "    {} {}: {} at {}% of the {} -> {}",
                        if rule.enabled { "on " } else { "off" },
                        rule.id,
                        rule.account,
                        rule.used_percent,
                        window_name(rule.window_secs),
                        rule.to
                    );
                }
            }
            for policy in cfg.families.values() {
                if let Some(id) = &policy.switch_algorithm {
                    println!("  {} models use {id}", policy.family);
                }
            }
            return Ok(());
        }
        SwitchCmd::Use { id, family: None } => {
            let id = find(&cfg, &id)?;
            cfg.switch_algorithm = id.clone();
            format!("Switching with `{id}`")
        }
        SwitchCmd::Use { id, family: Some(family) } => {
            let family = omni_protocol::normalize_family(&family);
            let choice = if id == "default" { None } else { Some(find(&cfg, &id)?) };
            let tier_order = cfg.default_tier_order.clone();
            let policy = cfg.families.entry(family.clone()).or_insert_with(|| {
                let mut policy = omni_protocol::FamilyRoutingPolicy::default_for(&family);
                policy.tier_order = tier_order;
                policy
            });
            policy.switch_algorithm = choice.clone();
            match choice {
                Some(id) => format!("{family} models switch with `{id}`"),
                None => format!("{family} models follow the main choice, `{}`", cfg.switch_algorithm),
            }
        }
        SwitchCmd::Create { id, strategy, label } => {
            let id = id.trim().to_lowercase().replace('-', "_");
            if id.is_empty() || id == "default" || cfg.switch_algorithms.contains_key(&id) {
                anyhow::bail!("`{id}` is taken; choose another id");
            }
            let base = SwitchStrategy::parse(&strategy).ok_or_else(|| {
                let known = SwitchStrategy::ALL.map(|s| s.as_str()).join(", ");
                anyhow::anyhow!("unknown strategy `{strategy}`; expected {known}")
            })?;
            let mut algorithm = SwitchAlgorithm::builtin(base);
            algorithm.label = label.unwrap_or_else(|| id.clone());
            cfg.switch_algorithms.insert(id.clone(), algorithm);
            format!("Created `{id}`. Start using it with: omni route switch use {id}")
        }
        SwitchCmd::Set { id, at, window, across_tiers, order, weights } => {
            let order = order.map(|ids| ids.into_iter().filter(|id| !id.is_empty()).collect::<Vec<_>>());
            for account in order.iter().flatten().chain(weights.iter().map(|(a, _)| a)) {
                check_account(account)?;
            }
            let id = find(&cfg, &id)?;
            let algorithm = cfg.switch_algorithms.get_mut(&id).expect("found above");
            if let Some(at) = at {
                algorithm.switch_at_percent = at;
            }
            if let Some(LimitWindow(secs)) = window {
                algorithm.window_secs = secs;
            }
            if let Some(across) = across_tiers {
                algorithm.across_tiers = across;
            }
            if let Some(order) = order {
                algorithm.account_order = order;
            }
            algorithm.weights.extend(weights);
            format!("Saved `{id}`")
        }
        SwitchCmd::Delete { id } => {
            let id = find(&cfg, &id)?;
            if SwitchStrategy::parse(&id).is_some() {
                anyhow::bail!("`{id}` is built in and cannot be deleted");
            }
            if cfg.switch_algorithm == id {
                anyhow::bail!("`{id}` is in use; pick another with: omni route switch use round_robin");
            }
            cfg.switch_algorithms.remove(&id);
            for policy in cfg.families.values_mut() {
                if policy.switch_algorithm.as_ref() == Some(&id) {
                    policy.switch_algorithm = None;
                }
            }
            format!("Deleted `{id}`")
        }
        SwitchCmd::Rule { id, when, at, window: LimitWindow(window_secs), to } => {
            check_account(&when)?;
            let id = find(&cfg, &id)?;
            let rules = &cfg.switch_algorithms[&id].rules;
            let rule_id = (1..)
                .map(|n| format!("rule-{n}"))
                .find(|candidate| rules.iter().all(|r| r.id != *candidate))
                .expect("an unused number exists");
            let mut done = format!("Added `{rule_id}` to `{id}`: {when} at {at}% -> {to}");
            if check_account(&to).is_err()
                && let Ok(route) = engine.resolve_route(std::slice::from_ref(&to), None, None, false).await
                && !route.matched
            {
                done.push_str(&format!("\nNote: no signed-in account offers `{to}` right now, so check the spelling."));
            }
            if id == cfg.switch_algorithm {
                for policy in cfg.families.values() {
                    if let Some(own) = policy.switch_algorithm.as_ref().filter(|own| **own != id) {
                        done.push_str(&format!("\nNote: {} models use `{own}`, so this rule does not apply to them.", policy.family));
                    }
                }
            }
            let rules = &mut cfg.switch_algorithms.get_mut(&id).expect("found above").rules;
            rules.push(SwitchRule {
                id: rule_id,
                enabled: true,
                account: when,
                used_percent: at,
                window_secs,
                to,
            });
            done
        }
        SwitchCmd::Unrule { id, rule_id } => {
            let id = find(&cfg, &id)?;
            let rules = &mut cfg.switch_algorithms.get_mut(&id).expect("found above").rules;
            let before = rules.len();
            rules.retain(|r| r.id != rule_id);
            if rules.len() == before {
                anyhow::bail!("`{id}` has no rule `{rule_id}`");
            }
            format!("Removed `{rule_id}` from `{id}`")
        }
    };
    engine.update_routing_config(cfg).map_err(anyhow::Error::msg)?;
    println!("{done}");
    Ok(())
}

#[derive(Subcommand)]
enum ReplaceCmd {
    List {
        #[arg(long)]
        json: bool,
    },
    Add {
        from: String,
        to: String,
        #[arg(long)]
        id: Option<String>,
        #[arg(long)]
        note: Option<String>,
    },
    Remove {
        id: String,
    },
}

#[derive(Subcommand)]
enum SessionCmd {
    List {
        #[arg(long)]
        json: bool,
    },
    Inspect { session_id: String },
    Rename {
        session_id: String,
        new_session_id: String,
        #[arg(long)]
        title: Option<String>,
    },
    Delete { session_id: String },
    Fork {
        session_id: String,
        #[arg(long)]
        new_id: Option<String>,
        #[arg(long)]
        at_seq: Option<u64>,
        #[arg(long)]
        cwd: Option<String>,
        #[arg(long)]
        model: Option<String>,
        #[arg(long)]
        title: Option<String>,
    },
}

#[tokio::main]
async fn main() -> Result<()> {
    let cli = Cli::parse();
    let is_acp = matches!(cli.command, Commands::Acp { .. });

    // Never emit logs onto stdout when speaking ACP over stdio.
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new(if is_acp { "warn" } else { "info" }));
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(io::stderr)
        .init();

    let paths = match cli.home {
        Some(dir) => OmniPaths::new(dir),
        None => OmniPaths::from_env(),
    };

    match cli.command {
        Commands::Daemon {
            host,
            port,
            no_dashboard,
            sleep_after_secs,
        } => run_daemon(paths, &host, port, !no_dashboard, sleep_after_secs).await,

        Commands::Service { action } => run_service_cmd(paths, action).await,

        Commands::Acp { standalone } => {
            if standalone {
                let engine = OmniEngine::open(paths)?;
                serve_acp_stdio(engine).await?;
                Ok(())
            } else {
                bridge_stdio_to_daemon(paths).await
            }
        }

        Commands::Plugin { action } => {
            let engine = OmniEngine::open(paths)?;
            match action {
                PluginCmd::List { json } => {
                    let plugins = engine.list_plugins_detailed().await.map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&plugins)?);
                    } else if plugins.is_empty() {
                        println!("No plugins installed. Run `omni search`, then `omni add <plugin>`.");
                    } else {
                        for p in plugins {
                            let status = if p.health.ready { "ready" } else { "not-ready" };
                            println!(
                                "{:<16} v{:<8} [{:<9}] {} ({})",
                                p.manifest.id,
                                p.manifest.version,
                                status,
                                p.manifest.name,
                                p.health.harness_version.unwrap_or_else(|| "missing harness".into())
                            );
                        }
                    }
                }
                PluginCmd::Install { source } => {
                    let p = engine.install_plugin(&source).await.map_err(anyhow::Error::msg)?;
                    println!("Installed plugin `{}` v{} -> {}", p.manifest.id, p.manifest.version, p.path);
                }
                PluginCmd::Remove { plugin_id } => {
                    engine.remove_plugin(&plugin_id).await.map_err(anyhow::Error::msg)?;
                    println!("Removed plugin `{plugin_id}`");
                }
            }
            Ok(())
        }

        Commands::Init { name, json } => init::init(name, json),

        Commands::Search { query, json } => {
            let session = silicon_accounts::session_token(&paths);
            let page = omni_core::plugin_store::search(query.as_deref(), session.as_deref())
                .await
                .map_err(anyhow::Error::msg)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&page.plugins)?);
                return Ok(());
            }
            if page.degraded {
                eprintln!("Some listings are temporarily unavailable. Please try again later.");
            }
            if page.plugins.is_empty() {
                println!("No matching plugins.");
            } else if page.weak {
                println!("Only loosely related plugins found.");
            }
            for p in page.plugins {
                let private = if p.visibility == "private" { " [private]" } else { "" };
                let publisher = match &p.owner {
                    Some(o) => {
                        let kind = match o.kind.as_str() {
                            "organization" => "Organization",
                            "carbon" => "Carbon",
                            "silicon" => "Silicon",
                            "repository" => "Repository release",
                            _ => "Publisher",
                        };
                        if o.id == o.name { format!("{kind} {}", o.id) }
                        else { format!("{} ({kind} {})", o.name, o.id) }
                    }
                    None => p.publisher,
                };
                println!("{}  v{}  {}  by {}{}\n  {}", p.id, p.version, p.name, publisher, private, p.description);
                if let Some(org) = p.organization_id {
                    println!("  {}/plugins/org/{org}", omni_core::plugin_store::store_url());
                }
                println!("  omni add {}", p.id);
            }
            let store = omni_core::plugin_store::store_url();
            println!("\nDidn't find what you were looking for? Create your own plugin.");
            println!("  omni init my-plugin");
            println!("  Authoring guide  {store}/docs/plugins");
            println!("  Publish          {store}/docs/plugins#publish");
            println!("  omni publish ./my-plugin");
            Ok(())
        }

        Commands::Add { plugin } => {
            let session = silicon_accounts::session_token(&paths);
            let engine = OmniEngine::open(paths)?;
            let p = engine
                .add_plugin(&plugin, session.as_deref())
                .await
                .map_err(anyhow::Error::msg)?;
            println!("Added plugin `{}` v{} -> {}", p.manifest.id, p.manifest.version, p.path);
            println!("Next: omni account create <name> --plugin {}", p.manifest.id);
            Ok(())
        }

        Commands::Publish { dir, target, org, private, public, json } => {
            let visibility = if private { Some("private") } else if public { Some("public") } else { None };
            silicon_accounts::publish(&paths, &dir, target.as_deref(), org.as_deref(), visibility, json).await
        }

        Commands::Invite { plugin, accounts, json } => {
            silicon_accounts::access(&paths, &plugin, &accounts, &[], json).await
        }

        Commands::Uninvite { plugin, accounts, json } => {
            silicon_accounts::access(&paths, &plugin, &[], &accounts, json).await
        }

        Commands::Account { action } => {
            let engine = OmniEngine::open(paths)?;
            match action {
                AccountCmd::List { json } => {
                    let accounts = engine.list_accounts().map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&accounts)?);
                    } else if accounts.is_empty() {
                        println!("No accounts configured. Create one with: omni account create <id> --plugin <plugin>");
                    } else {
                        for a in accounts {
                            println!("{:<20} plugin={:<14} label={}", a.id, a.plugin_id, a.label);
                        }
                    }
                }
                AccountCmd::Create { id, plugin, label } => {
                    let rec = engine
                        .create_account(id, plugin, label)
                        .map_err(anyhow::Error::msg)?;
                    println!("Created account `{}` (plugin: {})", rec.id, rec.plugin_id);
                }
                AccountCmd::Delete { id } => {
                    engine.delete_account(&id).map_err(anyhow::Error::msg)?;
                    println!("Deleted account `{id}`");
                }
            }
            Ok(())
        }

        Commands::Auth { action } => {
            match action {
                AuthCmd::Start {
                    account_id,
                    slot,
                    method,
                    json,
                } => {
                    run_daemon_auth_start(&paths, &account_id, slot, method, json).await?;
                }
                AuthCmd::Submit {
                    account_id,
                    step,
                    url,
                    code,
                    poll,
                    cancel,
                    payload,
                    json,
                } => {
                    run_daemon_auth_submit(
                        &paths,
                        &account_id,
                        &step,
                        url,
                        code,
                        poll,
                        cancel,
                        payload,
                        json,
                    )
                    .await?;
                }
                AuthCmd::Methods { plugin_id, json } => {
                    let engine = OmniEngine::open(paths)?;
                    let methods = engine
                        .auth_methods_for_plugin(&plugin_id)
                        .await
                        .map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&methods)?);
                    } else if methods.is_empty() {
                        println!("Plugin `{plugin_id}` exposes no auth methods.");
                    } else {
                        for m in methods {
                            println!(
                                "{:<14} {:<14} [{}] {}",
                                m.slot,
                                m.method_id,
                                serde_json::to_value(&m.kind)
                                    .ok()
                                    .and_then(|v| v.as_str().map(ToOwned::to_owned))
                                    .unwrap_or_else(|| "custom".into()),
                                m.label
                            );
                        }
                    }
                }
                AuthCmd::Status { account_id, json } => {
                    let engine = OmniEngine::open(paths)?;
                    let report = engine.auth_status(&account_id).await.map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&report)?);
                    } else {
                        println!("Account `{account_id}`: {:?}", report.status);
                        for s in report.slots {
                            println!(
                                "  slot={:<14} status={:?} identity={}",
                                s.slot,
                                s.status,
                                s.identity.unwrap_or_else(|| "-".into())
                            );
                        }
                    }
                }
                AuthCmd::Login {
                    account_id,
                    slot,
                    method,
                } => {
                    let engine = OmniEngine::open(paths)?;
                    run_cli_auth_wizard(&engine, &account_id, slot, method).await?;
                }
                AuthCmd::Logout { account_id, slot } => {
                    let engine = OmniEngine::open(paths)?;
                    engine
                        .auth_logout(&account_id, slot)
                        .await
                        .map_err(anyhow::Error::msg)?;
                    println!("Logged out `{account_id}`");
                }
            }
            Ok(())
        }

        Commands::Limits {
            account_id,
            force,
            json,
        } => {
            let engine = OmniEngine::open(paths)?;
            let reports = engine
                .limits_cached(account_id.as_deref(), force)
                .await
                .map_err(anyhow::Error::msg)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&reports)?);
            } else if reports.is_empty() {
                println!("No accounts configured.");
            } else {
                for r in reports {
                    let plan_tag = r
                        .plan
                        .as_ref()
                        .and_then(|p| p.display_name.as_deref())
                        .map(|n| format!(" [{n}]"))
                        .unwrap_or_default();
                    println!(
                        "{} ({}){} — {}",
                        r.account_id,
                        r.plugin_id,
                        plan_tag,
                        if r.authenticated {
                            "authenticated"
                        } else {
                            "unauthenticated"
                        }
                    );
                    if let Some(err) = r.error {
                        println!("  error: {err}");
                    }
                    for m in r.meters {
                        let pct = m
                            .used_ratio
                            .map(|v| format!("{:.1}%", v * 100.0))
                            .or_else(|| m.remaining.map(|v| format!("{v:.2} {} left", m.unit)))
                            .unwrap_or_else(|| format!("{:?}", m.kind));
                        let state = if m.state != omni_protocol::MeterState::Active {
                            format!(" ({:?})", m.state)
                        } else {
                            String::new()
                        };
                        let reset = m
                            .reset_at
                            .map(|r| format!(" (resets {r})"))
                            .unwrap_or_default();
                        println!("  - {:<28} {pct}{state}{reset}", m.label);
                    }
                }
            }
            Ok(())
        }

        Commands::Doctor { json } => run_doctor(paths, json).await,

        Commands::Models { account_id, json } => {
            let engine = OmniEngine::open(paths)?;
            let models = engine
                .list_models(account_id.as_deref())
                .await
                .map_err(anyhow::Error::msg)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&models)?);
            } else if models.is_empty() {
                println!("No models available.");
            } else {
                for m in models {
                    let canon = m
                        .canonical
                        .as_ref()
                        .map(|c| c.canonical_id.as_str())
                        .unwrap_or("-");
                    let tier = m.plan_tier.map(|t| t.as_str()).unwrap_or("-");
                    use std::io::Write as _;
                    if let Err(err) = writeln!(
                        std::io::stdout(),
                        "{:<44} {:<24} tier={:<5} [{}] {}",
                        m.spec, canon, tier, m.plugin_id, m.model.name
                    ) {
                        if err.kind() == std::io::ErrorKind::BrokenPipe {
                            break;
                        }
                        return Err(err.into());
                    }
                }
            }
            Ok(())
        }

        Commands::Route { action } => {
            let engine = OmniEngine::open(paths)?;
            match action {
                RouteCmd::Show { json } => {
                    let cfg = engine.get_routing_config();
                    if json {
                        println!("{}", serde_json::to_string_pretty(&cfg)?);
                    } else {
                        println!("Omni Routing Config (schema v{})", cfg.schema_version);
                        println!("  Upstream:     {}", cfg.upstream_url);
                        println!(
                            "  Last synced:  {}",
                            cfg.last_synced_at.as_deref().unwrap_or("never (built-in defaults)")
                        );
                        println!(
                            "  Tier ladder:  {}",
                            cfg.default_tier_order
                                .iter()
                                .map(|t| t.as_str())
                                .collect::<Vec<_>>()
                                .join(" > ")
                        );
                        println!("  Switching:    {}", cfg.switch_algorithm);
                        println!("  Categories:   {}", cfg.categories.len());
                        println!("  Replacements: {}", cfg.replacements.len());
                        if !cfg.account_tier_overrides.is_empty() {
                            println!("  Tier overrides:");
                            for (acct, tier) in &cfg.account_tier_overrides {
                                println!("    {acct:<24} -> {}", tier.as_str());
                            }
                        }
                    }
                }
                RouteCmd::Resolve {
                    selectors,
                    effort,
                    fast,
                    json,
                } => {
                    let res = engine
                        .resolve_route(
                            &selectors,
                            effort.as_deref(),
                            fast.then_some(true),
                            false,
                        )
                        .await
                        .map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&res)?);
                    } else if !res.matched {
                        eprintln!(
                            "No match: {}",
                            res.error.unwrap_or_else(|| "no available model matched".into())
                        );
                        std::process::exit(1);
                    } else {
                        if let Some(sel) = &res.selected {
                            println!(
                                "Selected: {}  (tier={}, effort={}, fast={})",
                                sel.spec,
                                sel.tier.as_str(),
                                sel.effort.as_deref().unwrap_or("medium"),
                                if sel.fast_mode { "on" } else { "off" }
                            );
                            if let Some(ref rule) = sel.rewritten_by {
                                println!("  Rewritten by rule: {rule}");
                            }
                            if let Some(ref reason) = sel.switch_reason {
                                println!("  Switched: {reason}");
                            }
                        }
                        if res.candidates.len() > 1 {
                            println!("
Fallback order ({}):", res.candidates.len());
                            for (i, c) in res.candidates.iter().enumerate() {
                                println!(
                                    "  {}. {:<40} tier={:<5} effort={:<6} fast={} healthy={}{}",
                                    i + 1,
                                    c.spec,
                                    c.tier.as_str(),
                                    c.effort.as_deref().unwrap_or("medium"),
                                    if c.fast_mode { "on" } else { "off" },
                                    c.healthy,
                                    c.used_percent.map(|u| format!(" used={u}%")).unwrap_or_default()
                                );
                            }
                        }
                    }
                }
                RouteCmd::Categories { json } => {
                    let cfg = engine.get_routing_config();
                    if json {
                        println!("{}", serde_json::to_string_pretty(&cfg.categories)?);
                    } else {
                        for cat in cfg.categories.values() {
                            let conflict = if cfg.upstream_conflicts.contains_key(&cat.id) {
                                " [upstream update pending]"
                            } else {
                                ""
                            };
                            println!("{:<14} {}{}", cat.id, cat.label, conflict);
                            println!("  {}", cat.models.join(" -> "));
                        }
                    }
                }
                RouteCmd::Sync { url, json } => {
                    let report = engine
                        .sync_routing_categories(url.as_deref())
                        .await
                        .map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&report)?);
                    } else {
                        println!(
                            "Synced categories from {} (revision={})",
                            report.source_url, report.revision
                        );
                        for entry in &report.results {
                            println!(
                                "  {:<14} {:?} — {}",
                                entry.id,
                                entry.outcome,
                                entry.detail
                            );
                        }
                    }
                }
                RouteCmd::Replace { action } => match action {
                    ReplaceCmd::List { json } => {
                        let cfg = engine.get_routing_config();
                        if json {
                            println!("{}", serde_json::to_string_pretty(&cfg.replacements)?);
                        } else if cfg.replacements.is_empty() {
                            println!("No replacement rules configured.");
                        } else {
                            for r in &cfg.replacements {
                                println!(
                                    "{:<16} [{}] {} -> {}",
                                    r.id,
                                    if r.enabled { "on" } else { "off" },
                                    r.from,
                                    r.to
                                );
                            }
                        }
                    }
                    ReplaceCmd::Add { from, to, id, note } => {
                        let mut cfg = engine.get_routing_config();
                        let rule_id = id.unwrap_or_else(|| {
                            format!("rule-{}", cfg.replacements.len() + 1)
                        });
                        cfg.replacements.push(omni_protocol::ReplacementRule {
                            id: rule_id.clone(),
                            from: from.clone(),
                            to: to.clone(),
                            enabled: true,
                            note,
                        });
                        engine
                            .update_routing_config(cfg)
                            .map_err(anyhow::Error::msg)?;
                        println!("Added replacement rule `{rule_id}`: {from} -> {to}");
                    }
                    ReplaceCmd::Remove { id } => {
                        let mut cfg = engine.get_routing_config();
                        let before = cfg.replacements.len();
                        cfg.replacements.retain(|r| r.id != id);
                        if cfg.replacements.len() == before {
                            anyhow::bail!("replacement rule `{id}` not found");
                        }
                        engine
                            .update_routing_config(cfg)
                            .map_err(anyhow::Error::msg)?;
                        println!("Removed replacement rule `{id}`");
                    }
                },
                RouteCmd::Switch { action } => run_switch(&engine, action).await?,
                RouteCmd::Tier { account_id, tier } => {
                    let mut cfg = engine.get_routing_config();
                    if tier.eq_ignore_ascii_case("auto") || tier.eq_ignore_ascii_case("clear") {
                        cfg.account_tier_overrides.remove(&account_id);
                        engine
                            .update_routing_config(cfg)
                            .map_err(anyhow::Error::msg)?;
                        println!("Cleared plan tier override for `{account_id}` (auto-detect)");
                    } else {
                        let parsed = omni_protocol::PlanTier::parse(&tier).ok_or_else(|| {
                            anyhow::anyhow!(
                                "unknown tier `{tier}`; expected 20x, 10x, team, 1x, local, api, or auto"
                            )
                        })?;
                        cfg.account_tier_overrides.insert(account_id.clone(), parsed);
                        engine
                            .update_routing_config(cfg)
                            .map_err(anyhow::Error::msg)?;
                        println!("Set plan tier override for `{account_id}` -> {}", parsed.as_str());
                    }
                }
            }
            Ok(())
        }

        Commands::Session { action } => {
            let engine = OmniEngine::open(paths)?;
            match action {
                SessionCmd::List { json } => {
                    let list = engine.list_sessions().await.map_err(anyhow::Error::msg)?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&list)?);
                    } else if list.is_empty() {
                        println!("No sessions yet.");
                    } else {
                        for s in list {
                            let target = s
                                .active_target
                                .map(|t| t.to_spec())
                                .unwrap_or_else(|| "-".into());
                            println!(
                                "{}  turns={:<3} events={:<4} target={}  cwd={}",
                                s.session_id, s.turn_count, s.event_count, target, s.cwd
                            );
                        }
                    }
                }
                SessionCmd::Inspect { session_id } => {
                    let c = engine
                        .load_session(&session_id)
                        .await
                        .map_err(anyhow::Error::msg)?;
                    let meta = c.meta_snapshot().await;
                    let events = engine
                        .read_session_events(&session_id, None)
                        .map_err(anyhow::Error::msg)?;
                    println!(
                        "{}",
                        serde_json::to_string_pretty(&serde_json::json!({
                            "meta": meta,
                            "events": events,
                        }))?
                    );
                }
                SessionCmd::Rename {
                    session_id,
                    new_session_id,
                    title,
                } => {
                    let meta = engine
                        .rename_session_id(&session_id, &new_session_id)
                        .await
                        .map_err(anyhow::Error::msg)?;
                    if let Some(t) = title {
                        let c = engine
                            .load_session(&meta.session_id)
                            .await
                            .map_err(anyhow::Error::msg)?;
                        let _ = c.set_title(Some(t)).await.map_err(anyhow::Error::msg)?;
                    }
                    println!(
                        "Renamed session `{session_id}` -> `{}` (preserved {} native binding(s))",
                        meta.session_id,
                        meta.bindings.len()
                    );
                }
                SessionCmd::Delete { session_id } => {
                    engine
                        .delete_session(&session_id)
                        .await
                        .map_err(anyhow::Error::msg)?;
                    println!("Deleted session `{session_id}`");
                }
                SessionCmd::Fork {
                    session_id,
                    new_id,
                    at_seq,
                    cwd,
                    model,
                    title,
                } => {
                    let target = match model {
                        Some(spec) => Some(
                            omni_protocol::ModelTarget::parse_spec(&spec)
                                .map_err(anyhow::Error::msg)?,
                        ),
                        None => None,
                    };
                    let forked = engine
                        .fork_session(&session_id, new_id, at_seq, cwd, target, title)
                        .await
                        .map_err(anyhow::Error::msg)?;
                    println!("Forked `{session_id}` -> `{}`", forked.session_id());
                }
            }
            Ok(())
        }

        Commands::Dashboard { host, port, socket } => {
            let sock = socket.unwrap_or_else(|| paths.socket_path());
            let addr: SocketAddr = format!("{host}:{port}").parse()?;
            println!(
                "Starting standalone Omni ACP dashboard at http://{addr} -> ACP socket {}",
                sock.display()
            );
            omni_dashboard::serve(omni_dashboard::AcpUpstream::UnixSocket(sock), addr).await
        }

        Commands::Accounts { json } => silicon_accounts::print_accounts(json),

        Commands::Login {
            action,
            slt,
            slt_stdin,
            json,
        } => match action {
            Some(LoginCmd::Status { json: sub_json }) => {
                silicon_accounts::print_login_status(&paths, json || sub_json)
            }
            None => silicon_accounts::login(&paths, slt, slt_stdin, json).await,
        },

        Commands::Logout { json } => silicon_accounts::logout(&paths, json),
    }
}

async fn run_doctor(paths: OmniPaths, as_json: bool) -> Result<()> {
    let sock = paths.socket_path();
    let daemon_running = UnixStream::connect(&sock).await.is_ok();
    let engine = OmniEngine::open(paths.clone())?;
    let plugins = engine.list_plugins_detailed().await.unwrap_or_default();
    let accounts = engine.list_accounts().unwrap_or_default();
    let mut auth_reports = Vec::new();
    for acct in &accounts {
        let report = engine.auth_status(&acct.id).await.ok();
        auth_reports.push(serde_json::json!({
            "id": acct.id,
            "pluginId": acct.plugin_id,
            "label": acct.label,
            "enabled": acct.enabled,
            "status": report.as_ref().map(|r| &r.status),
        }));
    }
    let sessions = engine.list_sessions().await.unwrap_or_default();

    if as_json {
        println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({
                "version": env!("CARGO_PKG_VERSION"),
                "omniHome": paths.root.display().to_string(),
                "socketPath": sock.display().to_string(),
                "daemonRunning": daemon_running,
                "plugins": plugins,
                "accounts": auth_reports,
                "sessionCount": sessions.len(),
            }))?
        );
        return Ok(());
    }

    println!("Omni Doctor v{}", env!("CARGO_PKG_VERSION"));
    println!("  OMNI_HOME: {}", paths.root.display());
    println!(
        "  Daemon:    {} ({})",
        if daemon_running { "running" } else { "stopped" },
        sock.display()
    );
    println!("  Sessions:  {}", sessions.len());
    println!("\nPlugins ({}):", plugins.len());
    for p in &plugins {
        println!(
            "  {} {:<14} v{:<6} {}",
            if p.health.ready { "✓" } else { "✗" },
            p.manifest.id,
            p.manifest.version,
            p.health
                .harness_version
                .as_deref()
                .or(p.health.message.as_deref())
                .unwrap_or("-")
        );
    }
    println!("\nAccounts ({}):", auth_reports.len());
    for a in &auth_reports {
        let status = a
            .get("status")
            .and_then(|s| s.as_str())
            .unwrap_or("unknown");
        println!(
            "  {} {:<18} plugin={:<14} status={}",
            if status == "authenticated" { "✓" } else { "!" },
            a["id"].as_str().unwrap_or(""),
            a["pluginId"].as_str().unwrap_or(""),
            status,
        );
    }
    Ok(())
}

async fn run_daemon(
    paths: OmniPaths,
    host: &str,
    port: u16,
    with_dashboard: bool,
    sleep_after_secs: u64,
) -> Result<()> {
    paths.ensure_layout()?;
    let sock_path = paths.socket_path();
    if sock_path.exists() {
        // Refuse to clobber a live running daemon socket; only clean up stale sockets.
        if UnixStream::connect(&sock_path).await.is_ok() {
            anyhow::bail!(
                "an omni daemon is already listening on {}",
                sock_path.display()
            );
        }
        let _ = std::fs::remove_file(&sock_path);
    }
    let _ = std::fs::write(paths.pid_file(), std::process::id().to_string());

    let engine = OmniEngine::open_with_sleep_timeout(
        paths.clone(),
        Duration::from_secs(sleep_after_secs),
    )?;
    let listener = UnixListener::bind(&sock_path)
        .with_context(|| format!("failed to bind unix socket {}", sock_path.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&sock_path, std::fs::Permissions::from_mode(0o600));
    }
    tracing::info!(
        socket = %sock_path.display(),
        sleep_after_secs,
        "omni ACP unix socket listening"
    );

    let accept_engine = Arc::clone(&engine);
    let unix_task = tokio::spawn(async move {
        loop {
            match listener.accept().await {
                Ok((stream, _)) => {
                    let eng = Arc::clone(&accept_engine);
                    tokio::spawn(async move {
                        let (r, w) = stream.into_split();
                        let _ = serve_acp_stream(eng, BufReader::new(r), w).await;
                    });
                }
                Err(err) => {
                    tracing::error!("unix socket accept error: {err}");
                    break;
                }
            }
        }
    });

    let dash_task = if with_dashboard {
        let addr: SocketAddr = format!("{host}:{port}").parse()?;
        // Even when hosted inside `omni daemon`, the dashboard connects over the real ACP Unix socket
        // so there is only ONE protocol path shared by the GUI and external ACP clients.
        let upstream = omni_dashboard::AcpUpstream::UnixSocket(sock_path.clone());
        Some(tokio::spawn(async move {
            if let Err(err) = omni_dashboard::serve(upstream, addr).await {
                tracing::error!("dashboard server failed: {err}");
            }
        }))
    } else {
        None
    };

    wait_for_shutdown_signal().await;
    tracing::info!("shutting down omni daemon");
    unix_task.abort();
    if let Some(t) = dash_task {
        t.abort();
    }
    engine.shutdown().await;
    let _ = std::fs::remove_file(&sock_path);
    let _ = std::fs::remove_file(paths.pid_file());
    Ok(())
}

async fn wait_for_shutdown_signal() {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut sigterm = signal(SignalKind::terminate()).ok();
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {}
            _ = async {
                if let Some(ref mut s) = sigterm {
                    let _ = s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

/// Connect `omni acp` stdio to the persistent local daemon (auto-spawning it if absent).
async fn bridge_stdio_to_daemon(paths: OmniPaths) -> Result<()> {
    let sock_path = paths.socket_path();
    let stream = match UnixStream::connect(&sock_path).await {
        Ok(s) => s,
        Err(_) => {
            // Auto-spawn detached daemon in its own process group so it stays alive
            // independently even after the calling editor/application exits.
            let installed_bin = paths.bin_dir().join("omni");
            let exe = if installed_bin.exists() {
                installed_bin
            } else {
                std::env::current_exe()?
            };
            let mut cmd = std::process::Command::new(exe);
            cmd.args(["--home", &paths.root.display().to_string(), "daemon"])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());
            #[cfg(unix)]
            {
                use std::os::unix::process::CommandExt;
                cmd.process_group(0);
            }
            let _ = cmd.spawn();

            let mut connected = None;
            for _ in 0..40 {
                tokio::time::sleep(Duration::from_millis(100)).await;
                if let Ok(s) = UnixStream::connect(&sock_path).await {
                    connected = Some(s);
                    break;
                }
            }
            connected.context("failed to connect to auto-started omni daemon")?
        }
    };

    let (sock_r, mut sock_w) = stream.into_split();
    let mut stdin_lines = BufReader::new(tokio::io::stdin()).lines();
    let mut sock_lines = BufReader::new(sock_r).lines();
    let mut stdout = tokio::io::stdout();

    let to_daemon = tokio::spawn(async move {
        while let Ok(Some(mut line)) = stdin_lines.next_line().await {
            line.push('\n');
            if sock_w.write_all(line.as_bytes()).await.is_err() {
                break;
            }
            let _ = sock_w.flush().await;
        }
    });

    let from_daemon = tokio::spawn(async move {
        while let Ok(Some(mut line)) = sock_lines.next_line().await {
            line.push('\n');
            if stdout.write_all(line.as_bytes()).await.is_err() {
                break;
            }
            let _ = stdout.flush().await;
        }
    });

    tokio::select! {
        _ = to_daemon => {}
        _ = from_daemon => {}
    }
    Ok(())
}

async fn run_cli_auth_wizard(
    engine: &Arc<OmniEngine>,
    account_id: &str,
    slot_arg: Option<String>,
    method_arg: Option<String>,
) -> Result<()> {
    let acct = engine
        .registry
        .get_account(account_id)
        .map_err(anyhow::Error::msg)?;
    let methods = engine
        .auth_methods_for_plugin(&acct.plugin_id)
        .await
        .map_err(anyhow::Error::msg)?;
    if methods.is_empty() {
        anyhow::bail!("plugin `{}` exposes no auth methods", acct.plugin_id);
    }

    let chosen = if let (Some(slot), Some(method)) = (&slot_arg, &method_arg) {
        methods
            .iter()
            .find(|m| &m.slot == slot && &m.method_id == method)
            .cloned()
            .context("matching auth slot/method not found")?
    } else if methods.len() == 1 {
        methods[0].clone()
    } else {
        println!("Available auth methods for `{}`:", acct.plugin_id);
        for (i, m) in methods.iter().enumerate() {
            println!("  [{}] {} ({}/{})", i + 1, m.label, m.slot, m.method_id);
        }
        let idx: usize = prompt_line("Select number: ")?.parse().unwrap_or(1);
        methods
            .get(idx.saturating_sub(1))
            .cloned()
            .unwrap_or_else(|| methods[0].clone())
    };

    let mut step = engine
        .auth_start(account_id, chosen.slot, chosen.method_id)
        .await
        .map_err(anyhow::Error::msg)?;

    loop {
        match step {
            AuthStep::Form {
                step_id,
                title,
                description,
                fields,
            } => {
                println!("\n== {title} ==");
                if let Some(d) = description {
                    println!("{d}");
                }
                let mut payload = Map::new();
                for f in fields {
                    let def_hint = f
                        .default_value
                        .as_ref()
                        .map(|d| format!(" [{d}]"))
                        .unwrap_or_default();
                    let val = if f.kind == omni_protocol::FormFieldKind::Secret && std::io::IsTerminal::is_terminal(&io::stdin()) {
                        rpassword::prompt_password(format!("{}: ", f.label))?
                    } else {
                        prompt_line(&format!("{}{def_hint}: ", f.label))?
                    };
                    let final_val = if val.is_empty() {
                        f.default_value.unwrap_or_default()
                    } else {
                        val
                    };
                    payload.insert(f.name, Value::String(final_val));
                }
                step = engine
                    .auth_submit(account_id, step_id, Value::Object(payload))
                    .await
                    .map_err(anyhow::Error::msg)?;
            }
            AuthStep::OAuth {
                step_id,
                title,
                description,
                authorize_url,
                callback,
            } => {
                println!("\n== {title} ==");
                if let Some(d) = description {
                    println!("{d}");
                }
                println!("Open in browser:\n  {authorize_url}");
                match callback {
                    OAuthCallback::PasteCode {
                        prompt,
                        poll_interval_ms,
                        ..
                    } => {
                        if poll_interval_ms.is_some() {
                            println!("Waiting for automatic completion, or paste below:");
                        }
                        step = wait_oauth_interactive(
                            engine,
                            account_id,
                            &step_id,
                            poll_interval_ms,
                            &format!("{prompt}: "),
                        )
                        .await?;
                    }
                    OAuthCallback::LocalRedirect {
                        redirect_uri,
                        poll_interval_ms,
                        paste_prompt,
                    } => {
                        if let Some(uri) = &redirect_uri {
                            println!("Listening for automatic browser redirect on {uri}...");
                        } else {
                            println!("Waiting for automatic browser redirect...");
                        }
                        println!("\nSigning in from another device or remote server?");
                        let label = match paste_prompt.as_deref() {
                            Some(p) if !p.is_empty() => format!("{p}\n> "),
                            _ => "Paste redirect URL or authorization code and press Enter:\n> "
                                .into(),
                        };
                        step = wait_oauth_interactive(
                            engine,
                            account_id,
                            &step_id,
                            Some(poll_interval_ms),
                            &label,
                        )
                        .await?;
                    }
                }
            }
            AuthStep::DeviceCode {
                step_id,
                title,
                description,
                verification_uri,
                user_code,
                poll_interval_ms,
            } => {
                println!("\n== {title} ==");
                if let Some(d) = description {
                    println!("{d}");
                }
                println!("Open: {verification_uri}");
                println!("Code: {user_code}");
                println!("Waiting for authorization...");
                let interval = Duration::from_millis(poll_interval_ms.max(1000));
                loop {
                    tokio::select! {
                        _ = tokio::time::sleep(interval) => {
                            let next = engine
                                .auth_submit(
                                    account_id,
                                    step_id.clone(),
                                    serde_json::json!({ "poll": true }),
                                )
                                .await
                                .map_err(anyhow::Error::msg)?;
                            if !matches!(next, AuthStep::DeviceCode { .. }) {
                                step = next;
                                break;
                            }
                        }
                        _ = tokio::signal::ctrl_c() => {
                            let _ = engine
                                .auth_submit(
                                    account_id,
                                    step_id.clone(),
                                    serde_json::json!({ "cancel": true }),
                                )
                                .await;
                            anyhow::bail!("authentication cancelled");
                        }
                    }
                }
            }
            AuthStep::Terminal {
                step_id,
                title,
                command,
                args,
                instructions,
            } => {
                println!("\n== {title} ==");
                println!("{instructions}");
                println!("Command: {command} {}", args.join(" "));
                let _ = prompt_line("Press Enter after finishing login...");
                step = engine
                    .auth_submit(account_id, step_id, serde_json::json!({ "completed": true }))
                    .await
                    .map_err(anyhow::Error::msg)?;
            }
            AuthStep::Done {
                status,
                identity,
                message,
            } => {
                println!(
                    "Auth finished: {:?} (identity: {}) {}",
                    status,
                    identity.unwrap_or_else(|| "-".into()),
                    message.unwrap_or_default()
                );
                break;
            }
        }
    }
    Ok(())
}

/// Wait concurrently for either automatic local OAuth callback polling OR a pasted redirect URL /
/// authorization code on stdin. Uses a detached OS thread for stdin reads so process exit never
/// blocks on Tokio's blocking thread pool when automatic local redirect finishes first.
async fn wait_oauth_interactive(
    engine: &Arc<OmniEngine>,
    account_id: &str,
    step_id: &str,
    poll_interval_ms: Option<u64>,
    prompt_label: &str,
) -> Result<AuthStep> {
    print!("{prompt_label}");
    io::stdout().flush()?;

    let (line_tx, mut line_rx) = tokio::sync::mpsc::unbounded_channel::<String>();
    std::thread::spawn(move || {
        let stdin = io::stdin();
        let mut buf = String::new();
        loop {
            buf.clear();
            match stdin.read_line(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    if line_tx.send(buf.trim().to_owned()).is_err() {
                        break;
                    }
                }
            }
        }
    });

    let mut stdin_open = true;
    let poll_dur = poll_interval_ms.map(|ms| Duration::from_millis(ms.max(500)));

    loop {
        enum WaitEvent {
            Poll,
            Line(Option<String>),
            CtrlC,
        }

        let event = tokio::select! {
            _ = async {
                match poll_dur {
                    Some(d) => tokio::time::sleep(d).await,
                    None => std::future::pending::<()>().await,
                }
            } => WaitEvent::Poll,
            line = async {
                if stdin_open {
                    line_rx.recv().await
                } else {
                    std::future::pending::<Option<String>>().await
                }
            } => WaitEvent::Line(line),
            _ = tokio::signal::ctrl_c() => WaitEvent::CtrlC,
        };

        match event {
            WaitEvent::CtrlC => {
                println!();
                let _ = engine
                    .auth_submit(
                        account_id,
                        step_id.to_owned(),
                        serde_json::json!({ "cancel": true }),
                    )
                    .await;
                anyhow::bail!("authentication cancelled");
            }
            WaitEvent::Poll => {
                let next = engine
                    .auth_submit(
                        account_id,
                        step_id.to_owned(),
                        serde_json::json!({ "poll": true }),
                    )
                    .await
                    .map_err(anyhow::Error::msg)?;
                if !matches!(next, AuthStep::OAuth { .. }) {
                    println!();
                    return Ok(next);
                }
            }
            WaitEvent::Line(None) => {
                stdin_open = false;
                if poll_dur.is_none() {
                    anyhow::bail!("stdin closed before redirect URL or authorization code was provided");
                }
            }
            WaitEvent::Line(Some(raw)) => {
                let trimmed = raw.trim();
                if trimmed.is_empty() {
                    print!("> ");
                    io::stdout().flush()?;
                    continue;
                }
                match engine
                    .auth_submit(
                        account_id,
                        step_id.to_owned(),
                        serde_json::json!({
                            "code": trimmed,
                            "redirectUrl": trimmed
                        }),
                    )
                    .await
                {
                    Ok(next) => {
                        if !matches!(next, AuthStep::OAuth { .. }) {
                            return Ok(next);
                        }
                        println!("Callback submitted; waiting for sign-in to complete...");
                    }
                    Err(err) => {
                        let lower = err.to_lowercase();
                        if lower.contains("expired")
                            || lower.contains("failed (exit")
                            || lower.contains("closed before completion")
                        {
                            return Err(anyhow::Error::msg(err));
                        }
                        eprintln!("Submission failed: {err}");
                        print!("Paste redirect URL or authorization code to try again:\n> ");
                        io::stdout().flush()?;
                    }
                }
            }
        }
    }
}

async fn run_daemon_auth_start(
    paths: &OmniPaths,
    account_id: &str,
    slot_arg: Option<String>,
    method_arg: Option<String>,
    json_out: bool,
) -> Result<()> {
    let sock = paths.socket_path();
    let (slot, method_id) = if let (Some(s), Some(m)) = (slot_arg.clone(), method_arg.clone()) {
        (s, m)
    } else {
        let accounts = socket_rpc_with_timeout(
            &sock,
            "_omni/accounts/list",
            serde_json::json!({ "includeAuth": false }),
            Duration::from_secs(15),
        )
        .await?;
        let plugin_id = accounts
            .as_array()
            .and_then(|arr| {
                arr.iter()
                    .find(|a| a.get("id").and_then(Value::as_str) == Some(account_id))
                    .and_then(|a| a.get("pluginId").and_then(Value::as_str))
                    .map(ToOwned::to_owned)
            })
            .with_context(|| format!("account `{account_id}` not found on omni daemon"))?;
        let methods = socket_rpc_with_timeout(
            &sock,
            "_omni/auth/methods",
            serde_json::json!({ "pluginId": plugin_id }),
            Duration::from_secs(15),
        )
        .await?;
        let list = methods.as_array().cloned().unwrap_or_default();
        let matched: Vec<&Value> = list
            .iter()
            .filter(|m| {
                slot_arg
                    .as_deref()
                    .is_none_or(|s| m.get("slot").and_then(Value::as_str) == Some(s))
                    && method_arg
                        .as_deref()
                        .is_none_or(|mid| m.get("methodId").and_then(Value::as_str) == Some(mid))
            })
            .collect();
        let chosen = if matched.len() == 1 {
            matched[0]
        } else if matched.is_empty() {
            anyhow::bail!("no matching auth method found for account `{account_id}`");
        } else {
            let options: Vec<String> = matched
                .iter()
                .filter_map(|m| {
                    Some(format!(
                        "{}/{}",
                        m.get("slot")?.as_str()?,
                        m.get("methodId")?.as_str()?
                    ))
                })
                .collect();
            anyhow::bail!(
                "multiple auth methods available for `{account_id}` ({}); specify --slot and --method",
                options.join(", ")
            );
        };
        (
            chosen
                .get("slot")
                .and_then(Value::as_str)
                .context("missing slot")?
                .to_owned(),
            chosen
                .get("methodId")
                .and_then(Value::as_str)
                .context("missing methodId")?
                .to_owned(),
        )
    };

    let res = socket_rpc_with_timeout(
        &sock,
        "_omni/auth/start",
        serde_json::json!({
            "accountId": account_id,
            "slot": slot,
            "methodId": method_id,
        }),
        Duration::from_secs(30),
    )
    .await?;

    if json_out {
        println!("{}", serde_json::to_string_pretty(&res)?);
    } else {
        println!("{}", serde_json::to_string_pretty(&res)?);
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
async fn run_daemon_auth_submit(
    paths: &OmniPaths,
    account_id: &str,
    step_id: &str,
    url: Option<String>,
    code: Option<String>,
    poll: bool,
    cancel: bool,
    payload_json: Option<String>,
    _json_out: bool,
) -> Result<()> {
    let payload = if let Some(raw) = payload_json {
        serde_json::from_str::<Value>(&raw).context("invalid --payload JSON")?
    } else if cancel {
        serde_json::json!({ "cancel": true })
    } else if poll {
        serde_json::json!({ "poll": true })
    } else if let Some(u) = url {
        serde_json::json!({ "redirectUrl": u, "code": u })
    } else if let Some(c) = code {
        serde_json::json!({ "code": c })
    } else {
        anyhow::bail!("specify one of --url, --code, --poll, --cancel, or --payload");
    };

    let res = socket_rpc_with_timeout(
        &paths.socket_path(),
        "_omni/auth/submit",
        serde_json::json!({
            "accountId": account_id,
            "stepId": step_id,
            "payload": payload,
        }),
        Duration::from_secs(30),
    )
    .await?;

    println!("{}", serde_json::to_string_pretty(&res)?);
    Ok(())
}

fn prompt_line(label: &str) -> Result<String> {
    print!("{label}");
    io::stdout().flush()?;
    let mut line = String::new();
    io::stdin().read_line(&mut line)?;
    Ok(line.trim().to_owned())
}

// ---- Background OS service management (`omni service ...`) ----

const MACOS_SERVICE_LABEL: &str = "com.teamofsilicons.omni";

fn service_unit_path() -> PathBuf {
    let home = omni_core::paths::dirs_home();
    #[cfg(target_os = "macos")]
    {
        home.join("Library")
            .join("LaunchAgents")
            .join(format!("{MACOS_SERVICE_LABEL}.plist"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        home.join(".config")
            .join("systemd")
            .join("user")
            .join("omni.service")
    }
}

async fn socket_rpc(sock_path: &std::path::Path, method: &str, params: Value) -> Result<Value> {
    socket_rpc_with_timeout(sock_path, method, params, Duration::from_secs(15)).await
}

async fn socket_rpc_with_timeout(
    sock_path: &std::path::Path,
    method: &str,
    params: Value,
    timeout: Duration,
) -> Result<Value> {
    let stream = UnixStream::connect(sock_path)
        .await
        .with_context(|| format!("omni daemon is not running at {}", sock_path.display()))?;
    let (r, mut w) = stream.into_split();
    let mut lines = BufReader::new(r).lines();

    let init = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": 1,
            "clientCapabilities": {},
            "clientInfo": { "name": "omni-cli", "version": env!("CARGO_PKG_VERSION") }
        }
    });
    w.write_all(format!("{init}\n").as_bytes()).await?;
    w.flush().await?;
    let _ = tokio::time::timeout(Duration::from_secs(5), lines.next_line()).await??;

    let req = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": method,
        "params": params,
    });
    w.write_all(format!("{req}\n").as_bytes()).await?;
    w.flush().await?;

    while let Some(line) = tokio::time::timeout(timeout, lines.next_line())
        .await
        .context("timed out waiting for daemon RPC response")??
    {
        let parsed: Value = match serde_json::from_str(&line) {
            Ok(v) => v,
            Err(_) => continue,
        };
        if parsed.get("id").and_then(Value::as_i64) == Some(2) {
            if let Some(err) = parsed.get("error") {
                let msg = err
                    .get("message")
                    .and_then(Value::as_str)
                    .unwrap_or("daemon RPC failed");
                anyhow::bail!("{msg}");
            }
            return Ok(parsed.get("result").cloned().unwrap_or(Value::Null));
        }
    }
    anyhow::bail!("daemon closed connection before responding to `{method}`")
}

fn xml_escape(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn resolve_uid() -> String {
    std::process::Command::new("id")
        .arg("-u")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "501".into())
}

async fn run_service_cmd(paths: OmniPaths, action: ServiceCmd) -> Result<()> {
    paths.ensure_layout()?;
    let unit_path = service_unit_path();

    match action {
        ServiceCmd::Install {
            host,
            port,
            no_dashboard,
            sleep_after_secs,
        } => {
            let bin_dir = paths.bin_dir();
            let logs_dir = paths.logs_dir();
            omni_core::paths::ensure_private_dir(&bin_dir)?;
            omni_core::paths::ensure_private_dir(&logs_dir)?;

            // Stage binary to `~/.omni/bin/omni` (unlink first to avoid macOS AMFI vnode SIGKILL).
            let installed_bin = bin_dir.join("omni");
            let current_exe = std::env::current_exe()?;
            if current_exe != installed_bin {
                let _ = std::fs::remove_file(&installed_bin);
                std::fs::copy(&current_exe, &installed_bin).with_context(|| {
                    format!(
                        "failed to install omni binary to {}",
                        installed_bin.display()
                    )
                })?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    let _ = std::fs::set_permissions(
                        &installed_bin,
                        std::fs::Permissions::from_mode(0o755),
                    );
                }
            }

            let merged_path = omni_core::env::child_env()
                .get("PATH")
                .cloned()
                .or_else(|| std::env::var("PATH").ok())
                .unwrap_or_else(|| "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin".into());

            if let Some(parent) = unit_path.parent() {
                std::fs::create_dir_all(parent)?;
            }

            #[cfg(target_os = "macos")]
            {
                let mut args = vec![
                    installed_bin.display().to_string(),
                    "--home".into(),
                    paths.root.display().to_string(),
                    "daemon".into(),
                    "--host".into(),
                    host.clone(),
                    "--port".into(),
                    port.to_string(),
                    "--sleep-after-secs".into(),
                    sleep_after_secs.to_string(),
                ];
                if no_dashboard {
                    args.push("--no-dashboard".into());
                }
                let args_xml: String = args
                    .iter()
                    .map(|a| format!("    <string>{}</string>\n", xml_escape(a)))
                    .collect();
                let stdout_log = logs_dir.join("daemon.stdout.log");
                let stderr_log = logs_dir.join("daemon.stderr.log");
                let home = omni_core::paths::dirs_home();
                let plist = format!(
                    r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{MACOS_SERVICE_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
{args_xml}  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>{path}</string>
    <key>HOME</key>
    <string>{home}</string>
    <key>OMNI_HOME</key>
    <string>{omni_home}</string>
  </dict>
  <key>WorkingDirectory</key>
  <string>{home}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>{stdout}</string>
  <key>StandardErrorPath</key>
  <string>{stderr}</string>
</dict>
</plist>
"#,
                    path = xml_escape(&merged_path),
                    home = xml_escape(&home.display().to_string()),
                    omni_home = xml_escape(&paths.root.display().to_string()),
                    stdout = xml_escape(&stdout_log.display().to_string()),
                    stderr = xml_escape(&stderr_log.display().to_string()),
                );
                std::fs::write(&unit_path, plist)?;

                let uid = resolve_uid();
                let domain = format!("gui/{uid}");
                let service_target = format!("{domain}/{MACOS_SERVICE_LABEL}");
                let _ = std::process::Command::new("launchctl")
                    .args(["bootout", &service_target])
                    .output();
                // `launchctl bootout` tears down asynchronously; wait briefly for unload to settle.
                for _ in 0..15 {
                    let still_loaded = std::process::Command::new("launchctl")
                        .args(["print", &service_target])
                        .output()
                        .map(|o| o.status.success())
                        .unwrap_or(false);
                    if !still_loaded {
                        break;
                    }
                    tokio::time::sleep(Duration::from_millis(150)).await;
                }
                let mut bootstrapped = false;
                let mut last_status = None;
                for _ in 0..5 {
                    let status = std::process::Command::new("launchctl")
                        .args(["bootstrap", &domain, &unit_path.display().to_string()])
                        .status()
                        .context("failed to run launchctl bootstrap")?;
                    if status.success() {
                        bootstrapped = true;
                        break;
                    }
                    last_status = Some(status);
                    tokio::time::sleep(Duration::from_millis(250)).await;
                }
                if !bootstrapped {
                    anyhow::bail!(
                        "launchctl bootstrap failed with status {:?}",
                        last_status
                    );
                }
                let _ = std::process::Command::new("launchctl")
                    .args(["kickstart", "-k", &service_target])
                    .output();

                println!("Installed and started macOS LaunchAgent: {}", unit_path.display());
                println!("  Binary:     {}", installed_bin.display());
                println!("  Socket:     {}", paths.socket_path().display());
                if !no_dashboard {
                    println!("  Dashboard:  http://{host}:{port}");
                }
                println!("  Auto-sleep: {sleep_after_secs}s idle");
                println!("  Logs:       {}", stderr_log.display());
            }

            #[cfg(not(target_os = "macos"))]
            {
                let dash_flag = if no_dashboard { " --no-dashboard" } else { "" };
                let unit = format!(
                    "[Unit]\n\
                     Description=Omni ACP Multi-Harness Orchestrator\n\
                     After=network.target\n\n\
                     [Service]\n\
                     Type=simple\n\
                     WorkingDirectory=%h\n\
                     Environment=\"PATH={merged_path}\"\n\
                     Environment=\"OMNI_HOME={omni_home}\"\n\
                     ExecStart={bin} --home {omni_home} daemon --host {host} --port {port} --sleep-after-secs {sleep_after_secs}{dash_flag}\n\
                     Restart=always\n\
                     RestartSec=2\n\n\
                     [Install]\n\
                     WantedBy=default.target\n",
                    bin = installed_bin.display(),
                    omni_home = paths.root.display(),
                );
                std::fs::write(&unit_path, unit)?;
                let _ = std::process::Command::new("systemctl")
                    .args(["--user", "daemon-reload"])
                    .status();
                let status = std::process::Command::new("systemctl")
                    .args(["--user", "enable", "--now", "omni.service"])
                    .status()
                    .context("failed to enable systemd user service")?;
                if !status.success() {
                    anyhow::bail!("systemctl enable --now failed with status {status}");
                }
                println!("Installed and started systemd user service: {}", unit_path.display());
            }
            Ok(())
        }

        ServiceCmd::Uninstall => {
            #[cfg(target_os = "macos")]
            {
                let uid = resolve_uid();
                let service_target = format!("gui/{uid}/{MACOS_SERVICE_LABEL}");
                let _ = std::process::Command::new("launchctl")
                    .args(["bootout", &service_target])
                    .output();
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = std::process::Command::new("systemctl")
                    .args(["--user", "disable", "--now", "omni.service"])
                    .status();
            }
            if unit_path.exists() {
                std::fs::remove_file(&unit_path)?;
                println!("Removed Omni background service: {}", unit_path.display());
            } else {
                println!("Omni background service was not installed ({})", unit_path.display());
            }
            Ok(())
        }

        ServiceCmd::Restart => {
            #[cfg(target_os = "macos")]
            {
                let uid = resolve_uid();
                let service_target = format!("gui/{uid}/{MACOS_SERVICE_LABEL}");
                let status = std::process::Command::new("launchctl")
                    .args(["kickstart", "-k", &service_target])
                    .status()
                    .context("failed to restart launchd service")?;
                if !status.success() {
                    anyhow::bail!("launchctl kickstart failed; is the service installed (`omni service install`)?");
                }
            }
            #[cfg(not(target_os = "macos"))]
            {
                let status = std::process::Command::new("systemctl")
                    .args(["--user", "restart", "omni.service"])
                    .status()
                    .context("failed to restart systemd user service")?;
                if !status.success() {
                    anyhow::bail!("systemctl restart failed; is the service installed (`omni service install`)?");
                }
            }
            println!("Restarted Omni background service.");
            Ok(())
        }

        ServiceCmd::Status { json } => {
            let installed = unit_path.exists();
            let sock = paths.socket_path();
            let pid = std::fs::read_to_string(paths.pid_file())
                .ok()
                .map(|s| s.trim().to_owned())
                .filter(|s| !s.is_empty());
            let health = socket_rpc(&sock, "_omni/health", Value::Null).await.ok();
            let metrics = socket_rpc(&sock, "_omni/metrics", Value::Null).await.ok();
            let running = health.is_some();

            if json {
                println!(
                    "{}",
                    serde_json::to_string_pretty(&serde_json::json!({
                        "installed": installed,
                        "unitPath": unit_path.display().to_string(),
                        "running": running,
                        "pid": pid,
                        "socketPath": sock.display().to_string(),
                        "health": health,
                        "metrics": metrics,
                    }))?
                );
                return Ok(());
            }

            println!("Omni Background Service");
            println!(
                "  Service installed: {} ({})",
                if installed { "yes" } else { "no" },
                unit_path.display()
            );
            println!(
                "  Daemon running:    {}{}",
                if running { "yes" } else { "no" },
                pid.map(|p| format!(" (pid {p})")).unwrap_or_default()
            );
            println!("  ACP socket:        {}", sock.display());
            if let Some(h) = health {
                println!(
                    "  Power state:       {}",
                    h["powerState"].as_str().unwrap_or("unknown")
                );
                println!(
                    "  Connected clients: {}",
                    h["connectedClients"].as_u64().unwrap_or(0)
                );
                println!(
                    "  Warm processes:    {} harness(es), {} plugin helper(s)",
                    h["warmHarnesses"].as_u64().unwrap_or(0),
                    h["warmPlugins"].as_u64().unwrap_or(0)
                );
                println!(
                    "  Auto-sleep after:  {}s idle (idle {}s)",
                    h["sleepAfterSecs"].as_u64().unwrap_or(0),
                    h["idleSecs"].as_u64().unwrap_or(0)
                );
            }
            Ok(())
        }

        ServiceCmd::Sleep { force } => {
            let res = socket_rpc(
                &paths.socket_path(),
                "_omni/daemon/sleep",
                serde_json::json!({ "force": force }),
            )
            .await?;
            println!(
                "Omni entered sleep mode (shut down {} warm harness(es), {} plugin helper(s); ACP listener remains active).",
                res["shutdownHarnesses"].as_u64().unwrap_or(0),
                res["shutdownPlugins"].as_u64().unwrap_or(0)
            );
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn switch_windows_and_weights_parse() {
        assert_eq!(parse_window("any"), Ok(LimitWindow(None)));
        assert_eq!(parse_window("5h"), Ok(LimitWindow(Some(18_000))));
        assert_eq!(parse_window(" 7D "), Ok(LimitWindow(Some(604_800))));
        for bad in ["", "h", "0h", "5", "3x", "-1d", "99999999999999999999d", "5é"] {
            assert!(parse_window(bad).is_err(), "{bad}");
        }
        assert_eq!(parse_weight("claude-1=3"), Ok(("claude-1".into(), 3)));
        for bad in ["claude-1", "claude-1=", "claude-1=-2", "claude-1=1.5"] {
            assert!(parse_weight(bad).is_err(), "{bad}");
        }
    }
}
