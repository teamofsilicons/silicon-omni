# Plugins

Last updated: 2026-12-27

One folder per agent program that Omni can drive. Each is a small Rust program that Omni starts, built with `crates/omni-plugin-sdk`. People get them from the plugin store with `omni add <id>`: Omni itself comes without any.

| Folder | Runs | Keeps an account apart with |
| --- | --- | --- |
| `claude-code` | Claude Code (`claude`) | `CLAUDE_CONFIG_DIR` |
| `codex` | OpenAI Codex, included in the package | `CODEX_HOME` |
| `antigravity` | Google Antigravity (`agy`) | its own `HOME` |
| `opencode` | OpenCode (`opencode`), several providers in one account | `XDG_CONFIG_HOME` and `XDG_DATA_HOME` |
| `pi` | Pi (`pi`), several providers and local models | `PI_CODING_AGENT_DIR` |
| `mock` | A pretend agent for tests. Never published | the account folder |

## How it works

1. `plugin.toml` says what the plugin is, which program to start and what it can do.
2. Omni starts `omni-plugin-<id>` and asks for health, sign-in steps, models and limits (`src/main.rs`).
3. For a session, Omni calls `prepare_spawn`. The plugin writes the settings for that account and returns the command to start.
4. Omni starts it and speaks the Agent Client Protocol with it. Where a program does not speak it, the plugin translates in between.

Special parts: `codex/src/runtime.rs` unpacks and updates Codex, `codex/src/tools.rs` translates its tools, and `antigravity/src/login.rs` drives Google's sign-in screen in a hidden terminal.

## Run and test

```bash
cargo test --locked -p omni-plugin-codex
OMNI_HOME="$(mktemp -d)" ./scripts/install-local-plugins.sh codex
```

The tests need no account. Real sign-in and real answers have to be tried by hand.

## Settings

`OMNI_CODEX_BIN` uses your own Codex (an absolute path). `OMNI_CODEX_AUTO_UPDATE=0` stops the hourly Codex update.

## Where data is kept

Everything for an account is in `OMNI_HOME/accounts/<account>/`. The unpacked Codex is shared, in `~/.cache/silicon-omni/codex/`.

## Things that surprise people

- Agents start bare on purpose. As far as each program allows, your own MCP servers, skills, memory and project instructions are left out, and only what the app asked for is loaded.
- An agent gets pictures only if its answer to `initialize` has `promptCapabilities.image: true`. Otherwise Omni puts a note for the model in their place and tells the person.
- System prompts go through private files, because long ones do not fit on a command line.
- A new version needs the same number in `Cargo.toml` and in every `plugin.toml`. A published version can never be replaced.
