# Silicon Omni

**Silicon Omni** is a single-binary Rust **ACP-native agent orchestrator** that connects consumer applications over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com) to multiple out-of-process coding-agent harness plugins—giving applications **predictable 4-key model addressing**, automatic subscription plan-tier ranking, per-session round-robin, work-based categories with 3-way upstream merge, replacement rules, canonical superset sessions, normalized usage limits, and an embedded local web dashboard.

Website & live documentation: **[omni.teamofsilicons.com](https://omni.teamofsilicons.com)** · Live categories feed: **[omni.teamofsilicons.com/categories.json](https://omni.teamofsilicons.com/categories.json)** · Silicon Apps: **`omni`**

## Install

```bash
# Silicon Apps (recommended — includes omni + all 6 first-party plugins)
silicon-apps install omni

# macOS / Linux shell installer (GitHub Releases — includes omni + all 6 plugins)
curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash

# Cargo (crates.io — installs `omni` and `silicon-omni`)
cargo install silicon-omni-cli
```

## Codex runtime

GitHub and Silicon Apps releases include the latest stable [Codex CLI](https://github.com/openai/codex/releases/latest) available at build time. The package includes the matching `codex-code-mode-host`, exec server, ripgrep and Linux sandbox helper. Omni verifies the package checksum, platform, version and helpers before activating the whole directory under `~/.cache/silicon-omni/codex/`. The bundled copy installs offline. While active, the plugin checks for stable updates daily and retries failed checks after an hour. Updates apply to new Codex processes and leave active sessions and global CLI installations alone.

The Silicon Apps Linux package omits optional Codex voice resources to fit the registry’s 128 MiB validation limit. It includes every tool executable. Release maintainers need `zstd` to run `scripts/package-apps.py` for Linux. The script checks the upstream SHA-256 before repacking and records both checksums in `codex-release.json`. GitHub archives and plugin updates use the full upstream package.

When upgrading from 2.1.3, update the daemon and the Codex plugin together and restart the daemon. A plugin under `~/.omni/plugins/codex/` takes precedence over the one beside the binary. Check the active plugin version with `omni plugin list`. On Linux, sandboxed sessions also need the host to permit bubblewrap user namespaces. Omni keeps the requested permission policy if the sandbox cannot start.

Set `OMNI_CODEX_AUTO_UPDATE=0` in the daemon environment to disable update checks. Set `OMNI_CODEX_BIN` to an absolute executable path to bypass runtime management. Unbundled development builds use `codex` from `PATH`.

## Key Capabilities

- **Canonical 4-Key + Fast Addressing:** Every model from every plugin is normalized into `family / name / version / effort` + `fast` toggle—usable in slash (`claude/opus/>4.5/high/fast`, `claude/opus/latest/default/no`) or space (`claude opus 5.5 high fast`, `gemini neon 4 medium`) form, with sensible defaults (`latest`, `medium`, `fast=off`) and full backward compatibility for explicit `<account_id>/<model_id>` targets.
- **Family Routing, Plan Tiers & Per-Session Round-Robin:** A family spans every plugin that can currently run it (`claude-code`, `antigravity`, `opencode`, `pi`, OpenRouter) with no silent fallback to other models by default. Accounts rank **`20x > 10x > team > 1x > local > api`** by default, equal-tier accounts round-robin per new session, and local Ollama/MLX models are **only used when already installed** (never auto-pulled).
- **Ordered Fallback Chains with Restart-from-Start:** Pass an ordered list (`models: ["claude/opus", "claude/sonnet", "gemini/neon", "gpt/astra"]`). Omni picks the first healthy match, errors clearly if nothing can run, and on failure re-evaluates the list **from the beginning** (excluding targets already attempted in the current turn).
- **Work-Based Categories & 3-Way Upstream Merge:** Curated categories (`design`, `code`, `research`, `fast`, `economy`, `open-weight`) sync from `https://omni.teamofsilicons.com/categories.json` via 3-way merge—cleanly applying upstream improvements while leaving user-edited categories untouched on conflict.
- **Replacement Rules Power Tool:** Redirect patterns globally inside the dashboard or CLI with capture variables, e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`.
- **Pure ACP-in, ACP-out & Multi-Account Isolation:** Plugins live bundled alongside `omni` or under `~/.omni/plugins/<id>/`, accounts run in isolated directories under `~/.omni/accounts/<account_id>/`, and canonical sessions persist in `~/.omni/sessions/` with mid-conversation provider switching and delta seeding.

## Quick Start

```bash
# 1. Start the persistent daemon + embedded local web dashboard (http://127.0.0.1:4242)
omni daemon
# Or install as a persistent background LaunchAgent / systemd user service
omni service install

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

### Building from source

```bash
./scripts/install-local-plugins.sh
./target/debug/omni daemon
```

## Workspace Layout

- `crates/omni-protocol` — Canonical `Event`/`Block` vocabulary, 4-key routing & replacement types, ACP v1 + `_omni/*` wire schemas, Plugin Control Protocol, `AuthStep`, and `QuotaMeter` types.
- `crates/omni-plugin-sdk` — Lightweight Rust SDK (`PluginHandler` + `serve_stdio`) for writing out-of-process plugins.
- `crates/omni-core` — Session store, canonical routing & 3-way merge engine, Omni-owned block transform pipeline, plugin host, southbound ACP client, per-session conductor with restart-from-start failover, SQLite trace store, and northbound ACP server.
- `crates/omni-dashboard` — Embedded Axum HTTP + WebSocket dashboard server (`/api/*`, `/ws/events`, `/acp`).
- `crates/omni-cli` (`silicon-omni-cli`) — Unified `omni` binary (`daemon`, `service`, `acp`, `plugin`, `account`, `auth`, `limits`, `models`, `route`, `session`, `dashboard`, `accounts`, `login`).
- `plugins/` — First-party out-of-process plugins: `claude-code`, `codex`, `antigravity`, `opencode`, `pi`, and `mock`.
- `sdk/ts/` — Zero-dependency TypeScript SDK (`@teamofsilicons/omni-acp`).
- `ui/` — React web dashboard (including the Routing workbench) compiled into `crates/omni-dashboard/ui-dist/` and embedded into `omni` at compile time.
- `apps/web/` — Next.js marketing site, interactive routing workbench, full v2 documentation, and live `/categories.json` & `/registry.json` endpoints deployed to `https://omni.teamofsilicons.com`.
- `docs/remote-auth.md` — Developer guide for local & remote OAuth across all plugins (CLI paste-back, two-step daemon commands, and embedding a local `localhost` callback proxy in consumer applications).
