# Silicon Omni

**Silicon Omni** is a single-binary Rust **ACP-native agent orchestrator** that connects consumer applications over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com) to multiple out-of-process coding-agent harness plugins—giving applications **predictable 4-key model addressing**, automatic subscription plan-tier ranking, per-session round-robin, work-based categories with 3-way upstream merge, replacement rules, canonical superset sessions, normalized usage limits, and an embedded local web dashboard.

Website & live documentation: **[omni.teamofsilicons.com](https://omni.teamofsilicons.com)** · Live categories feed: **[omni.teamofsilicons.com/categories.json](https://omni.teamofsilicons.com/categories.json)** · Silicon Apps: **`omni`**

## Install

```bash
# GitHub Releases for macOS and Linux
curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash
```

Omni installs with no plugins. Browse the [plugin store](https://omni.teamofsilicons.com/plugins) or search from your terminal.

```bash
omni search
omni search codex --json
omni add codex
omni plugin list
```

Public downloads need no account. People and Silicons can sign in to publish their own plugins with `omni publish ./my-plugin`. See the [publishing and access guide](docs/plugin-store.md).

## Create a plugin in five minutes

With Omni 2.3+ and Python 3.9+ on your PATH, choose an unused ID and try the starter.

```bash
omni init my-plugin
./my-plugin/omni-plugin --test "Hello"
```

You’ll get an offline reply. Replace `respond(prompt, history, api_key)` in `my-plugin/integration.py` and edit the name, description and version in `plugin.toml`. The executable handles protocol, text sessions and optional per-account API keys. The command never publishes or installs automatically.

```bash
silicon-accounts login --app omni -q | omni login --slt-stdin
omni login status --json
omni publish ./my-plugin
```

For an organization, use `omni publish ./my-plugin --org my-team` as an owner or admin. Read the [starter walkthrough](https://omni.teamofsilicons.com/docs/plugins), [publishing instructions](https://omni.teamofsilicons.com/docs/plugins#publish) and [access rules](docs/plugin-store.md).

## Codex runtime

The Codex plugin includes the latest stable [Codex CLI](https://github.com/openai/codex/releases/latest) available at build time. The package includes the matching `codex-code-mode-host`, exec server, ripgrep and Linux sandbox helper. Omni verifies the package checksum, platform, version and helpers before activating the whole directory under `~/.cache/silicon-omni/codex/`. The bundled copy installs offline. While active, the plugin checks for stable updates daily and retries failed checks after an hour. Updates apply to new Codex processes and leave active sessions and global CLI installations alone. An old version is deleted a day after a newer one came, once nothing runs from it, and the packed copy that came with the plugin once it is unpacked.

When upgrading, restart the daemon and use `omni add codex` to update the installed plugin. Check the active plugin version with `omni plugin list`. On Linux, sandboxed sessions also need the host to permit bubblewrap user namespaces. Omni keeps the requested permission policy if the sandbox cannot start.

Set `OMNI_CODEX_AUTO_UPDATE=0` in the daemon environment to disable update checks. Set `OMNI_CODEX_BIN` to an absolute executable path to bypass runtime management. Unbundled development builds use `codex` from `PATH`.

## Key Capabilities

- **Canonical 4-Key + Fast Addressing:** Every model from every plugin is normalized into `family / name / version / effort` + `fast` toggle—usable in slash (`claude/opus/>4.5/high/fast`, `claude/opus/latest/default/no`) or space (`claude opus 5.5 high fast`, `gemini neon 4 medium`) form, with sensible defaults (`latest`, `medium`, `fast=off`) and full backward compatibility for explicit `<account_id>/<model_id>` targets.
- **Family Routing, Plan Tiers & Per-Session Round-Robin:** A family spans every plugin that can currently run it (`claude-code`, `antigravity`, `opencode`, `pi`, OpenRouter) with no silent fallback to other models by default. Accounts rank **`20x > 10x > team > 1x > local > api`** by default, equal-tier accounts round-robin per new session, and local Ollama/MLX models are **only used when already installed** (never auto-pulled).
- **Ordered Fallback Chains with Restart-from-Start:** Pass an ordered list (`models: ["claude/opus", "claude/sonnet", "gemini/neon", "gpt/astra"]`). Omni picks the first healthy match, errors clearly if nothing can run, and on failure re-evaluates the list **from the beginning** (excluding targets already attempted in the current turn).
- **Running Sessions Follow Their Route:** Before every turn Omni resolves the session's route again, so an edited category, a new model, an added provider or a recovered account applies to the next prompt without a new session. A session stays on its account while that account is among the best matches. A target that failed is tried again after a few minutes, or right away once you sign in or set the route again.
- **Work-Based Categories & 3-Way Upstream Merge:** Curated categories (`code`, `design`, `research`, `writing`, `general`, `fast`, `economy`, `open-weight`) sync from `https://omni.teamofsilicons.com/categories.json` via 3-way merge—cleanly applying upstream improvements while leaving user-edited categories untouched on conflict.
- **Replacement Rules Power Tool:** Redirect patterns globally inside the dashboard or CLI with capture variables, e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`.
- **Storage That Stays Small:** Omni deletes provider copies that no session uses, limits logs, and shrinks old history. Choose `agent` (default), `editor`, `ephemeral` or `complete`, archive a session, or delete it everywhere. See [what Omni keeps](docs/storage.md).
- **Pure ACP-in, ACP-out & Multi-Account Isolation:** Plugins are added from the plugin store into `~/.omni/plugins/<id>/`, accounts run in isolated directories under `~/.omni/accounts/<account_id>/`, and canonical sessions persist in `~/.omni/sessions/` with mid-conversation provider switching and delta seeding.

## Quick Start

```bash
# 1. Choose your plugins before starting the daemon
omni search
omni add claude-code
omni add codex
omni add opencode

# Start the persistent daemon + embedded local web dashboard (http://127.0.0.1:4242)
omni daemon
# Or install as a persistent background LaunchAgent / systemd user service
omni service install
# After an update of Omni: run the new version, as soon as no turn is running (`--now` doesn't wait)
omni service restart

# 2. Manage plugins, accounts, auth (local or remote SSH/SSM), canonical catalog, and routing via CLI
omni plugin list
omni account create claude-work --plugin claude-code
omni account create codex-work --plugin codex
omni account create opencode-main --plugin opencode
omni auth login claude-work   # auto-detects localhost redirect OR accepts pasted redirect URL / code
omni models
omni route show
omni route resolve "claude/opus/>4.5/high/fast" "gemini/neon/4/high"
omni route sync
omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"

# 3. Connect any ACP client via stdio (auto-connects to the local daemon)
omni acp
```

### Several people on one server

Give each person their own OS user and run `omni service install --no-dashboard` as that user. Each daemon keeps its own accounts, sessions and private socket. Do not share one daemon: it does not separate users. Leave the dashboard off on such a server, because every user of the machine can reach its local port.

Install the agent CLIs and plugins once for the whole machine. The system then keeps one copy of their program code in memory for everyone. Point each daemon at the shared plugins with `OMNI_PLUGINS_DIR=/opt/omni/plugins`; plugins in a person's own `~/.omni/plugins` win.

Agent processes run only while they are working and are released a minute later. Set `OMNI_WARM_IDLE_SECS` to change that.

### Building from source

```bash
cargo build --locked -p silicon-omni-cli
./target/debug/omni search
./target/debug/omni add codex
./target/debug/omni daemon
```

To test a plugin built from this checkout, use an isolated `OMNI_HOME` and run `./scripts/install-local-plugins.sh pi` with the desired id. The helper leaves existing plugins alone. Running it without ids builds only Omni.

## Workspace Layout

Each folder below has its own `README.md` with how it works, how to run it and what to watch out for. When you change code in a folder, update its README and its Last updated date.

- `crates/omni-protocol` — Canonical `Event`/`Block` vocabulary, 4-key routing & replacement types, ACP v1 + `_omni/*` wire schemas, Plugin Control Protocol, `AuthStep`, and `QuotaMeter` types.
- `crates/omni-plugin-sdk` — Lightweight Rust SDK (`PluginHandler` + `serve_stdio`) for writing out-of-process plugins.
- `crates/omni-core` — Session store, canonical routing & 3-way merge engine, Omni-owned block transform pipeline, plugin host, southbound ACP client, per-session conductor with restart-from-start failover, SQLite trace store, and northbound ACP server.
- `crates/omni-dashboard` — Embedded Axum HTTP + WebSocket dashboard server (`/acp`), open only to its own page and to clients with the key of this run.
- `crates/omni-cli` (`silicon-omni-cli`) — Unified `omni` binary (`daemon`, `service`, `acp`, `search`, `init`, `add`, `publish`, `invite`, `plugin`, `account`, `auth`, `limits`, `models`, `route`, `session`, `dashboard`, `accounts`, `login`).
- `plugins/` — Out-of-process plugins available from the marketplace: `claude-code`, `codex`, `antigravity`, `opencode`, `pi`. `mock` is a test fixture and is never published.
- `sdk/ts/` — Zero-dependency TypeScript SDK (`@teamofsilicons/omni-acp`).
- `ui/` — React web dashboard (including the Routing workbench) compiled into `crates/omni-dashboard/ui-dist/` and embedded into `omni` at compile time.
- `apps/web/` — Next.js marketing site, interactive routing workbench, full v2 documentation, the plugin store (`/plugins`, `/api/plugins`), and live `/categories.json` & `/registry.json` endpoints deployed to `https://omni.teamofsilicons.com`.
- `docs/plugin-store.md` — Adding, publishing and private plugins; the store's HTTP API; how to run it (`infra/store.yml`).
- `docs/release.md` — All steps of a release, in order.
- `docs/remote-auth.md` — Developer guide for local & remote OAuth across all plugins (CLI paste-back, two-step daemon commands, and embedding a local `localhost` callback proxy in consumer applications).
