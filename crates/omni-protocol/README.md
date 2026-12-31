# omni-protocol

Last updated: 2027-01-01

The shared vocabulary of Omni: every message and saved record as a Rust type. Only data, no network, files or async code, so plugins and other programs can use it too. Every other crate here depends on it.

## How it works

| File | What it describes |
| --- | --- |
| `src/acp.rs` | The Agent Client Protocol (ACP) messages that agents speak, plus Omni's own `_omni/*` methods |
| `src/plugin.rs` | A plugin's `plugin.toml`, and the methods Omni calls on a plugin (`pcp_method`) |
| `src/jsonrpc.rs` | The JSON-RPC 2.0 envelope both of those travel in |
| `src/event.rs` | The events and content blocks a session is saved as |
| `src/session.rs` | A session's settings, and which provider conversations belong to it |
| `src/routing.rs` | Model names (`family/name/version/effort`, optionally `/fast`), plan ranking, work categories, replacement rules, and `routing.json` |
| `src/auth.rs` | The steps of a provider sign-in: a form, a browser redirect, a device code |
| `src/storage.rs` | What an app can say about storing a session (role, profile, pin), and the levels old history is cut to |
| `src/limits.rs` | Usage limits and plans, in one form for all providers |

## Run and test

```bash
cargo test --locked -p omni-protocol
```

## Settings and data

It reads no settings and saves nothing. `src/routing.rs` holds the default address of the categories feed.

## Things that surprise people

- These types are also file formats. Saved sessions and `routing.json` are read back by later versions, so a new field needs `#[serde(default)]`, and renaming one loses people's data.
- The TypeScript SDK (`sdk/ts`) and the dashboard (`ui`) have their own hand-written copies of these types. Change all three together.
