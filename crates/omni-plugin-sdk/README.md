# omni-plugin-sdk

Last updated: 2026-12-27

The kit for writing an Omni plugin in Rust. All plugins in `plugins/` use it. A plugin can also be written in another language: `omni init` creates one in Python.

## How it works

A plugin is a small program that Omni starts and talks to over standard input and output, one JSON-RPC 2.0 message per line.

1. You implement the `PluginHandler` trait in `src/lib.rs`. Required: health, sign-in, limits, models, and `prepare_spawn`, which tells Omni how to start the agent program (the "harness") for one account.
2. `main()` calls `serve_stdio(handler)`. It reads each request, calls the matching method (`dispatch_request`) and writes the answer.
3. Optional methods have defaults: converting history for the provider, preparing an earlier conversation, deleting one that was never used (`discard_session`), steering a running turn, and custom buttons for the dashboard.

`src/oauth.rs` runs a harness's own sign-in command for you. It catches the attempt to open a browser, hands the link to Omni, and accepts a pasted redirect address or code. That is how sign-in works on a remote server.

## Run and test

```bash
cargo test --locked -p omni-plugin-sdk
```

`plugins/mock` is the smallest complete example.

## Settings and data

It reads no settings. Each call gets the account's own folder (`account_dir`), and a plugin keeps everything for that account inside it.

## Things that surprise people

- If your plugin writes an earlier conversation to disk (`seed_session`), also write `discard_session`. Without it, every failed try leaves a full copy behind.
- Never print anything else to standard output: it breaks the conversation with Omni. Use standard error.
- Omni keeps one plugin process running and stops it when it has been idle, so keep nothing in memory that must last.
