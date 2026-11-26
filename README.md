# Omni

**Omni** is a single-binary Rust **ACP-native agent orchestrator** that connects consumer applications over the [Agent Client Protocol (ACP)](https://agentclientprotocol.com) to multiple out-of-process coding-agent harness plugins—maintaining one canonical superset session across providers, multi-account authentication, normalized usage limits, immediate mid-turn injection, and an embedded local web dashboard.

## Architecture

- **Pure ACP-in, ACP-out (no raw LLM calls):** Every backend is an ACP-speaking harness. OpenRouter, API keys, and Ollama/local models run through the **`opencode`** plugin (`opencode acp`); native coding agents run via **`claude-code`**, **`codex`**, **`antigravity`** (`agy acp`), or any custom third-party ACP harness plugin.
- **Plugin → Account → Auth Slot:**
  - **Plugins** live out-of-process under `~/.omni/plugins/<id>/` (`plugin.toml` + executable) and speak Omni's JSON-RPC Plugin Control Protocol.
  - **Accounts** are named, isolated profiles (`~/.omni/accounts/<account_id>/`) so you can run multiple accounts per plugin concurrently (e.g. `codex-1`, `codex-2`, `codex-3`, `claude-work`, `opencode-main`).
  - **Multi-slot auth** allows one account (like `opencode-main`) to hold OpenRouter, Anthropic, OpenAI/Codex, and local Ollama credentials simultaneously, driven by each plugin's schema-driven `AuthStep` wizard.
- **Canonical Superset Sessions & Omni-Owned Transformation:**
  - Every session is durably stored in `~/.omni/sessions/<id>.jsonl` + `<id>.meta.json` (plus content-addressed blobs under `~/.omni/blobs/`).
  - Switching models mid-conversation (`<account_id>/<model_id>`) slices only the unseen delta since the target account's `synced_seq`, optionally invokes the target plugin's `session/transform_blocks`, strips unsupported items (such as encrypted reasoning), and prefers **re-attaching to the account's existing native session** with delta seeding.
- **Defaults:**
  - System prompt defaults to **`overwrite`**.
  - Tool permissions default to **`allow_all`** (with opt-in `forward` to proxy `session/request_permission` northbound).
  - Mid-turn messages default to **`inject`** (immediate native steer when supported, or immediate `session/cancel` + commit partial progress + resend).

## Quick Start

```bash
# 1. Build omni + all first-party plugins and install them into ~/.omni/plugins
./scripts/install-local-plugins.sh

# 2. Start the persistent daemon + embedded local web dashboard (http://127.0.0.1:4242)
./target/debug/omni daemon

# 3. Or manage plugins, accounts, auth, and limits via CLI
./target/debug/omni plugin list
./target/debug/omni account create codex-work --plugin codex
./target/debug/omni account create opencode-main --plugin opencode
./target/debug/omni auth login opencode-main
./target/debug/omni limits
./target/debug/omni models

# 4. Connect any ACP client via stdio (auto-connects to the local daemon)
./target/debug/omni acp
```

## Workspace Layout

- `crates/omni-protocol` — Canonical `Event`/`Block` vocabulary, ACP v1 + `_omni/*` wire schemas, Plugin Control Protocol, `AuthStep`, and `QuotaMeter` types.
- `crates/omni-plugin-sdk` — Lightweight Rust SDK (`PluginHandler` + `serve_stdio`) for writing out-of-process plugins.
- `crates/omni-core` — Session store, Omni-owned block transform pipeline, plugin host, southbound ACP client, per-session conductor, SQLite trace store, and northbound ACP server.
- `crates/omni-dashboard` — Embedded Axum HTTP + WebSocket dashboard server (`/api/*`, `/ws/events`, `/acp`).
- `crates/omni-cli` — Unified `omni` binary (`daemon`, `acp`, `plugin`, `account`, `auth`, `limits`, `models`, `session`, `dashboard`).
- `plugins/` — First-party out-of-process plugins: `claude-code`, `codex`, `antigravity`, `opencode`, and `mock`.
- `ui/dist/` — Zero-dependency static web dashboard embedded into `omni` at compile time.
