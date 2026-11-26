# Silicon Omni

**Silicon Omni** is a single-binary Rust **ACP-native agent orchestrator** that connects consumer applications over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com) to multiple out-of-process coding-agent harness plugins—giving applications **predictable 4-key model addressing**, automatic subscription plan-tier ranking, per-session round-robin, work-based categories with 3-way upstream merge, replacement rules, canonical superset sessions, normalized usage limits, and an embedded local web dashboard.

Website & live documentation: **[omni.teamofsilicons.com](https://omni.teamofsilicons.com)** · Live categories feed: **[omni.teamofsilicons.com/categories.json](https://omni.teamofsilicons.com/categories.json)**

## Key Capabilities

- **Canonical 4-Key + Fast Addressing:** Every model from every plugin is normalized into `family / name / version / effort` + `fast` toggle—usable in slash (`claude/opus/>4.5/high/fast`, `claude/opus/latest/default/no`) or space (`claude opus 5.5 high fast`, `gemini neon 4 medium`) form, with sensible defaults (`latest`, `medium`, `fast=off`) and full backward compatibility for explicit `<account_id>/<model_id>` targets.
- **Family Routing, Plan Tiers & Per-Session Round-Robin:** A family spans every plugin that can currently run it (`claude-code`, `antigravity`, `opencode`, `pi`, OpenRouter) with no silent fallback to other models by default. Accounts rank **`20x > 10x > team > 1x > local > api`** by default, equal-tier accounts round-robin per new session, and local Ollama/MLX models are **only used when already installed** (never auto-pulled).
- **Ordered Fallback Chains with Restart-from-Start:** Pass an ordered list (`models: ["claude/opus", "claude/sonnet", "gemini/neon", "gpt/astra"]`). Omni picks the first healthy match, errors clearly if nothing can run, and on failure re-evaluates the list **from the beginning** (excluding targets already attempted in the current turn).
- **Work-Based Categories & 3-Way Upstream Merge:** Curated categories (`design`, `code`, `research`, `fast`, `economy`, `open-weight`) sync from `https://omni.teamofsilicons.com/categories.json` via 3-way merge—cleanly applying upstream improvements while leaving user-edited categories untouched on conflict.
- **Replacement Rules Power Tool:** Redirect patterns globally inside the dashboard or CLI with capture variables, e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`.
- **Pure ACP-in, ACP-out & Multi-Account Isolation:** Plugins live out-of-process under `~/.omni/plugins/<id>/`, accounts run in isolated directories under `~/.omni/accounts/<account_id>/`, and canonical sessions persist in `~/.omni/sessions/` with mid-conversation provider switching and delta seeding.

## Quick Start

```bash
# 1. Build omni + all first-party plugins and install them into ~/.omni/plugins
./scripts/install-local-plugins.sh

# 2. Start the persistent daemon + embedded local web dashboard (http://127.0.0.1:4242)
./target/debug/omni daemon

# 3. Manage plugins, accounts, auth, canonical catalog, and routing via CLI
./target/debug/omni plugin list
./target/debug/omni account create codex-work --plugin codex
./target/debug/omni account create opencode-main --plugin opencode
./target/debug/omni auth login opencode-main
./target/debug/omni models
./target/debug/omni route show
./target/debug/omni route resolve "claude/opus/>4.5/high/fast" "gemini/neon/4/high"
./target/debug/omni route sync
./target/debug/omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"

# 4. Connect any ACP client via stdio (auto-connects to the local daemon)
./target/debug/omni acp
```

## Workspace Layout

- `crates/omni-protocol` — Canonical `Event`/`Block` vocabulary, 4-key routing & replacement types, ACP v1 + `_omni/*` wire schemas, Plugin Control Protocol, `AuthStep`, and `QuotaMeter` types.
- `crates/omni-plugin-sdk` — Lightweight Rust SDK (`PluginHandler` + `serve_stdio`) for writing out-of-process plugins.
- `crates/omni-core` — Session store, canonical routing & 3-way merge engine, Omni-owned block transform pipeline, plugin host, southbound ACP client, per-session conductor with restart-from-start failover, SQLite trace store, and northbound ACP server.
- `crates/omni-dashboard` — Embedded Axum HTTP + WebSocket dashboard server (`/api/*`, `/ws/events`, `/acp`).
- `crates/omni-cli` — Unified `omni` binary (`daemon`, `acp`, `plugin`, `account`, `auth`, `limits`, `models`, `route`, `session`, `dashboard`).
- `plugins/` — First-party out-of-process plugins: `claude-code`, `codex`, `antigravity`, `opencode`, `pi`, and `mock`.
- `sdk/ts/` — Zero-dependency TypeScript SDK (`@teamofsilicons/omni-acp`).
- `ui/` — React web dashboard (including the Routing workbench) compiled into `ui/dist/` and embedded into `omni` at compile time.
- `apps/web/` — Next.js marketing site, interactive routing workbench, full v2 documentation, and live `/categories.json` & `/registry.json` endpoints deployed to `https://omni.teamofsilicons.com`.
