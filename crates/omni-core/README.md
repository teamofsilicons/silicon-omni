# omni-core

Last updated: 2027-01-01

The engine of Omni. It keeps sessions, picks the provider and model for each turn, runs plugins and agent programs, and answers clients. `omni-cli` runs it as a daemon, and `omni-dashboard` shows it.

## How it works

One prompt, from start to end:

1. A client connects over the socket, over standard input and output, or through the dashboard. `src/acp_server.rs` reads the request.
2. `src/engine.rs` (`OmniEngine`) finds the session and its `SessionConductor` in `src/conductor.rs`. Each session runs one turn at a time. A new message during a turn stops that turn and is sent right away.
3. Before the turn, `follow_route` asks `src/routing.rs` where the session's route leads now. It weighs live models, limits, plan ranking, replacement rules and categories. Known usage and models are used at once, even when they are old, and refreshed in the background. Omni waits only for an account it has never asked, or when a new session would find no usable account.
4. The message is saved first. Then `attach` brings that provider's conversation up to date with what it missed (`src/transform.rs`) and starts the agent program if needed (`src/acp_client.rs`, using the start command from the plugin through `src/plugin_client.rs`).
5. The answer streams to every connected client and is saved as events when the turn ends (`src/store.rs`). Until then, `src/turn_file.rs` saves what there is every three seconds. The next start puts that into the session if Omni was cut off.
6. If the provider fails, the turn goes on with the next target on the route. If none is left, the client gets one clear error. One message is tried at most 8 times.
7. A conversation that is too long is nobody's fault, so nothing else is tried. The same target gets it once more, shortened to about 200 KB (`shorten` in `src/transform.rs`): long tool results are cut first, then the oldest part goes, but the first and the latest request stay. If that does not fit either, the turn ends with one plain sentence. A history of more than 5 MB fits no model and is shortened before the first try. The session remembers it (`historyLimit` in its metadata), so other providers get the short form too.

The clean-up runs next to all this, 30 seconds after the start and then every hour (`src/storage/`). `janitor.rs` runs one round. `policy.rs` has the profiles and reads `storage.toml`. `shrink.rs` cuts one session to a level from `levels.rs` and writes the older part compressed (`packed.rs`). `copies.rs` lists and deletes the conversations providers keep, `layout.rs` knows where their files are, and `logs.rs` limits logs. What it does for a user is in [storage](../../docs/storage.md).

Other files: `registry.rs` (installed plugins and accounts), `plugin_store.rs` (calls the plugin store), `trace.rs` (request history for the dashboard), `env.rs` (reads your login shell so agent programs are found), `paths.rs` (where files live).

## Run and test

```bash
cargo build --locked --bin omni-plugin-mock
cargo test --locked -p omni-core
```

The first command is needed: `tests/` drives the real mock plugin. No account or network is used.

## Settings and addresses

| Setting | What it does |
| --- | --- |
| `OMNI_HOME` | Where everything is kept. Default `~/.omni` |
| `OMNI_PLUGINS_DIR` | An extra folder with shared plugins. A person's own plugins win |
| `OMNI_WARM_IDLE_SECS` | How long an idle agent program stays running. Default 60 |
| `OMNI_SKIP_SHELL_ENV` | Do not read the login shell |
| `OMNI_BASE_URL` | Another plugin store. The default is in `src/plugin_store.rs` |
| `OMNI_CATEGORIES_URL` | Another categories feed, used when `routing.json` does not exist yet |

## Where data is kept

All in `OMNI_HOME`, readable only by its owner:

- `sessions/<id>.jsonl` (the newest events) and `<id>.meta.json`, with large content in `blobs/`. Older events are in `<id>.jsonl.zst`, compressed and perhaps cut
- `storage.toml` (the settings, if somebody made any), `storage-state.json` (the last clean-up) and `provider-copies.json` (every conversation opened with a provider and not deleted yet)
- `accounts.json`, and `accounts/<id>/` with each account's own sign-in
- `turns/<id>.jsonl`, only while a turn runs longer than three seconds
- `plugins/<id>/`, `routing.json`, `traces.db`, `limits-cache.json`, `models-cache.json`

`traces.db` is the history of the last 5,000 requests and turns, not older than the logs may be (3 days with the profile `agent`): when, which method, session, account and model, how it ended, tokens, and for a turn the beginning of the message, with known kinds of keys left out. Of a request's parameters it keeps only a fixed list of harmless fields (`KEPT` in `src/trace.rs`). Keys, sign-in codes, pictures, system prompts and the settings of MCP servers are not in it. A new parameter is left out until somebody adds it to the list.

## Things that surprise people

- Omni's saved session is the real one. Provider conversations are copies that can be rebuilt, so a session can move between providers. A copy that no session uses any more is deleted (`session/discard`, or its files if the plugin cannot).
- Read a session only through `SessionStore`. Its history can be in two files, and the older one can have gaps in the event numbers. Whoever writes or replaces one of these files holds the lock on the `.jsonl`.
- A running session follows its route. Changing a category moves open sessions on their next turn, unless they were set to one exact `account/model`.
- Plugins and agents get every variable of the daemon and of your login shell, API keys included. Some agents use such a key before your subscription, for example Claude Code with `ANTHROPIC_API_KEY`.
- Private reasoning is never passed from one provider to another.
- After 10 minutes without clients or work the daemon stops all child processes. The next request wakes it.
- The built-in categories in `src/routing.rs` and the website's in `apps/web/lib/omni-data.ts` are two copies. Change both, with the same revision.
