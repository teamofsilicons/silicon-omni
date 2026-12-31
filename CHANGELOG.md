# Changelog

## v2.6.0 — 2027-01-01

**Omni now cleans up after itself, and old data gets smaller with the update.** On a server with 1,095 sessions, three quarters of everything were provider conversations that no session used any more.

1. **Want to keep every detail of your old sessions?** Write `profile = "complete"` into `~/.omni/storage.toml` before you update. With `apply_to_past = false` instead, only new history gets smaller.
2. Update Omni. It works with the plugins you have. Omni runs as a background service: `omni service restart` is enough. The clean-up starts 30 seconds later.
3. `omni storage` shows what it freed.
4. Update your plugins too when their new versions are out, for example `omni add codex`. They write fewer files in the first place.

What changes:

- **Four profiles say what stays.** Where `complete` needs 100 GB after a year, `agent` needs 4 GB, `editor` 12 GB and `ephemeral` 1 GB. `agent` is the default: today stays complete, and after 7 days every prompt and answer stays, with its pictures and one line for the tools of each turn. `editor` is for apps where people scroll back, `ephemeral` for short sessions nobody comes back to, `complete` for audits. `omni storage use <profile>` changes it, and `storage.toml` can change every single value.
- **Finished subagents and jobs are deleted**, after 7 days with `agent`. Only sessions that an app has marked as `subagent` or `job` count, so none of your old ones.
- **Provider conversations that no session uses are deleted**, also those from earlier versions. The one in use goes after a quiet day (`agent`), because Omni can give the provider the whole history again. The first answer after such a break takes a little longer.
- **Sessions can be archived**: `omni session archive <id>`, a button in the dashboard, `_omni/sessions/archive` for apps. An archived session is compressed right away and cut sooner. A new message brings it back.
- **Deleting a session deletes it everywhere**, at every provider it ever used, and says so if one could not be reached.
- Logs of Omni and the providers stay 3 days and 50 MB at most. Old versions of Codex go a day after a newer one came, once nothing runs from them.
- Apps can set `role`, `profile` and `pin` for each session in `_meta.omni.storage`. The TypeScript SDK has methods for all of it.
- A picture that a Codex tool returns together with text is saved in Omni's history too. This needs version 2.6.0 of the plugin `codex`.
- Two Omni processes can go on with the same session, such as the daemon and `omni acp --standalone`. Until now they gave the same numbers to different messages.
- Going back to an older Omni: it shows only the newest part of a compressed session. Run `omni storage unpack` with 2.6.0 first. What was cut stays cut.

Everything about it is in [docs/storage.md](docs/storage.md).

## v2.5.0 — 2026-12-30

- Pictures you send to Claude Code, Codex or Pi no longer disappear without a word. These three can't take pictures through Omni yet. Now the model is told that you sent one and that it doesn't see it, so it can tell you. The dashboard shows a notice too, and apps get the number in `_meta.omni.picturesNotSent`. OpenCode and Antigravity get pictures as before.
- **After an update, `omni service restart` is enough.** The background service then runs the version of the `omni` you call, with the options it had. Until now, it started its old copy again, and you needed `omni service install` with the same options first. If your service starts another program than Omni's own copy, `restart` leaves that file alone and tells you which one it is.
- `omni service restart` without an installed service says what to do, and changes nothing.
- Traces no longer store secrets, and old ones are cleaned.
- **New sessions and turns no longer wait for a usage check.** Omni starts with the usage and the models it knows and asks the providers again in the background. It waits only for an account it has never asked, or when what it knows leaves no account to use. A turn can so start on an account that has just run out; then the next one takes over, as before. The known models also survive a restart, and signing in to one account no longer makes Omni forget the others.
- **`omni service restart` waits until no turn is running**, so that an update cuts nobody off. `--now` doesn't wait. An agent that restarts Omni in its own turn doesn't wait for itself.
- **A crash or a power cut no longer takes the whole answer.** Omni saves what a running turn has every three seconds. At the next start this is in the session, with a note that the turn was cut off.
- The plugin store's error answers have a `hint` that says what to do next, next to `code` and `message`. `omni.teamofsilicons.com/health` answers just `ok`.
- The release build tries a failed download up to three times.

## v2.4.2 — 2026-12-27

**Update if you have long conversations.** Before this version, a conversation that was too long for its model could use up the limits of all your accounts.

1. Update Omni. It works with the plugins you have.
2. Omni runs as a background service: run `omni service install` with the same options as before, then `omni service restart`. `restart` alone starts the old version again. You started `omni daemon` yourself: stop it and start it again.
3. `omni service status --json` shows the version that is running.
4. New versions of the plugins `claude-code` and `codex` can come a little later than Omni. `omni add claude-code` and `omni add codex` get the newest ones, and `omni plugin list` shows which you have. 2.4.2 is the one that also cleans up after failed tries.

What changes:

- A conversation that is too long for its model no longer goes from account to account and from model to model, with the whole history sent again each time. Omni recognises the answer of Claude and Codex, shortens the history, and tries the same model once more. If that is still too long, it stops and says so in one sentence. A history of more than 5 MB is shortened before the first try.
- Shortening cuts long tool results first and then leaves out the oldest part. The first request, the latest one and the newest part stay, and the model is told that something is missing. It also no longer sees earlier pictures. Omni's own log keeps everything it had. The session stays short from then on, also on other accounts.
- One message is tried at most 8 times, whatever goes wrong.
- Claude's "You've hit your weekly limit" counts as a used-up account, not as a crash.
- A failed try no longer leaves a full copy of the history in Claude's or Codex's folder. This needs version 2.4.2 of the plugins `claude-code` and `codex`. Plugins can offer it with the new optional method `session/discard`.
- Signing in to the plugin store with `omni login` works again. It had stopped on 26 December. This is repaired on the website and needs no update.

## v2.4.1 — 2026-12-26

**This is a security fix for every 2.x version. Install 2.4.1 and restart Omni.** Until the restart, the old version keeps running.

- Omni runs as a background service: run `omni service install` with the same options as before, then `omni service restart`. `restart` alone starts the old version again, because the service has its own copy of the program.
- You started `omni daemon` yourself: stop it and start it again.
- `omni service status --json` shows the version that is running. Reload open dashboard tabs.

What changes:

- Security: the local dashboard accepts only its own page. Before this, a website open in a browser on the same computer could connect to it and control Omni.
- Clients of `ws://127.0.0.1:4242/acp` need a key that is new each time Omni starts. The TypeScript SDK gets it by itself. `omni acp` and `omni.sock` need none.
- To open the dashboard by a host name, list the name in `OMNI_DASHBOARD_HOSTS`.
- The dashboard has a new, more compact look, with smaller buttons and fields and softer badges.
- `serde` moves from the withdrawn 1.0.229 to 1.0.230.

## v2.4.0 — 2026-12-25

- Idle agent processes are released about a minute after their turn and start again on the next message. Before this, up to six stayed in memory for 15 minutes. One that still has something running, such as a dev server or an MCP server, stays for 15 minutes as before. Set `OMNI_WARM_IDLE_SECS` to change the minute.
- Plugin helpers are released after five idle minutes, even while a client stays connected.
- An open session takes about a tenth of the memory it took in the daemon.
- A turn starts sooner, and no longer takes longer as the conversation grows.
- Omni repairs a session log that a crash left half-written. Two requests can no longer open the same session twice.
- Signed-out marketplace pages and listings are served from Vercel's cache for up to a minute. Signed-in requests and downloads are never cached.

## v2.3.2 — 2026-12-25

Includes everything prepared for 2.3.1, which was tagged but not published.

- Running sessions follow their route. Omni resolves a session's categories and model selectors again before every turn, so an edited category, a new model, an added or removed provider and an exhausted or recovered account apply to the next prompt. Before this, a session kept the model it was created with, or its last fallback, until a new session was started.
- A session stays on its account while that account is among the best matches. Setting the same route again no longer moves it to another account of the same tier. A failed or slow usage or model check never moves it.
- After a failover the session returns to its first choice. A target that failed is tried last for 2 to 5 minutes, or until its account signs in again or the route is set again.
- A route or model changed during a turn is used if that turn then fails. The old backups no longer replace it.
- Effort and fast mode set during a session stay when it moves to another model. Setting a new route starts from what the route says.
- A session whose first prompt failed works again on the next prompt. Omni kept resuming a conversation that the provider had never saved, which failed with `No conversation found with session ID`. Sessions that are already stuck recover by themselves.
- When a provider no longer has a conversation, Omni rebuilds it from its own history in the same turn. Before this, some providers continued without any history and Claude Code failed. This needs the Claude Code plugin 2.3.2 or newer.
- A session that moves to a provider without its own system prompt setting (Antigravity) is told its system prompt there, and told again when it changes. Before this, only a session that started there was told.
- `session/set_config_option` accepts the thinking levels only the current model has, such as `ultra`, `persistent` or `minimal`. The effort option lists them. Before this, only `session/new` took them.

## v2.3.0 — 2026-12-15

- `omni init [name]` creates a no-build Python plugin with an offline response, text sessions and optional per-account API keys. No plugin is installed or published automatically.
- Marketplace results identify the publisher and link to organization catalogs. Existing releases keep their provenance and checksums.

## v2.2.2 — 2026-12-15

- Linux publishers can package executables containing sparse regions as portable regular files. The installer keeps its strict regular-file checks.
- Official plugin search stays available during community storage outages. Human-readable search indicates when listings are incomplete.

## v2.2.1 — 2026-12-15

- Human-readable plugin search results link directly to the authoring and publishing guides, including when there are no strong matches. The JSON array stays unchanged.

## v2.2.0 — 2026-12-15

- New installations start empty. Run `omni search`, `omni search <query> --json` and `omni add <id>[@version]`. Use `omni plugin list` for installed plugins.
- Claude Code, Codex, Antigravity, OpenCode and Pi have individual downloads on macOS and Linux for Intel/AMD and ARM64. Codex includes its verified runtime and matching tool host.
- People and Silicons can publish a plugin with `omni publish <folder>` after Silicon Accounts sign-in. Private plugins support invitations and organization membership.
- Upgrades preserve user-installed plugins, accounts and routing settings. If you relied on a plugin beside the old binary, add it by id and restart the daemon.

## v2.1.4 — 2026-12-14

- Fixed Codex shell and file tools failing to start in Test chat and agent sessions. Releases and automatic updates now install the complete official package, including the matching `codex-code-mode-host`. Existing 2.1.3 caches upgrade automatically when the new plugin starts.
- Release builds exercise shell execution, `SILICON_HOME`, file reads, patches and tool events through the packaged Codex app server using a local test provider.
- Codex now imports portable conversation history into native threads with the session instructions, restores the workspace and permission policy on resume, and forwards additional permission requests. Older custom CLIs can still use the conversation preamble.
- The tool stream includes shell output, file locations, MCP calls, search and image reads. Declined commands and nonzero exit codes report failure.

## v2.1.3 — 2026-12-14

- The maintained categories now start with Astra Latest High for Code and Astra Latest Max for Design and Research. Opus Max follows for Code and Design. Fable Max follows for Research. Run `omni route sync` to merge revision `2026-12-14.1` into an existing configuration.
- Equal-tier accounts with native support for the requested effort take precedence over accounts that require a lower effort.
- Release packages include the current stable Codex CLI. The Codex plugin verifies and applies background updates in a private cache. Set `OMNI_CODEX_AUTO_UPDATE=0` to disable checks or `OMNI_CODEX_BIN` to select your own executable.

## v2.1.2 — 2026-12-14

- Omni now discovers each account’s Codex models from the app server, including GPT-6.3 Astra where available and entries hidden from the Codex picker. It reads reasoning efforts, vision and fast mode from the catalog and preserves native `max` effort. A failed lookup falls back to the account’s cached catalog.
- Ordered routes now continue after provider failures during startup, reasoning, or a partial response. Omni passes saved progress to the next target and asks it to verify unfinished actions. A cancellation stops the turn. Updated and cleared fallback lists take effect on retry, and healthy targets take priority over exhausted accounts.
- Subscribers receive a classified `error` event for each failed attempt, a `meta` event with kind `failover` for each switch, and one `turn_end` per prompt. The TypeScript SDK README shows how to follow these events alongside `promptStream()`.

## v2.1.1 — 2026-12-06

Google sign-in for the Antigravity plugin that works on remote servers, one Google sign-in per Omni account, and a daemon that stays awake while a sign-in waits for a person.

### Fixes
- **Antigravity Google sign-in:** `auth/start` (`oauth`) now runs agy's own sign-in screen in a pseudo-terminal the plugin owns and returns its Google link as a `paste_code` OAuth step. Google sends the person to `https://antigravity.google/oauth-callback`, which shows the code, so no localhost is needed. `auth/submit` types the pasted code (or the `code` of a pasted callback address) into that screen, reports Google's refusal in plain words, and confirms success with `agy -p /usage`. A sign-in waits up to 15 minutes for its code and is cleaned up on cancel, timeout and plugin exit. If agy's login menu does not appear, it falls back to `agy -p /usage`, whose link lasts one minute.
- **One Google sign-in per Antigravity account:** every `agy` call runs with `HOME=<account_dir>/agy-home`, so each Omni account keeps its own sign-in (`isolation = "account_dir"`, `multi_account = true`). Accounts signed in before 2.1.1 must sign in again. Tools that agy sessions run see that `HOME` too.
- **No browser tabs or minute-long waits from signed-out checks:** status, model and usage checks of a signed-out Antigravity account opened the Google sign-in page in the local browser and then waited a minute. They now answer within a second and never open a browser.
- **Pending sign-ins keep the daemon awake (all plugins):** an open OAuth or device-code step counts as activity for up to 15 minutes, so idle sleep no longer shuts down the plugin holding a sign-in while the person finishes it.
- **Sign-in log:** what agy's screen showed after a code was typed is kept in `<account_dir>/agy-home/agy-sign-in.log` (owner-only; never the code or the link), for diagnosing failed sign-ins.

### Known limitation
- `omni auth logout` for Antigravity still removes only a saved Gemini API key, not the Google sign-in.

## v2.1.0 — 2026-12-02

Remote OAuth login across every Omni plugin, CLI, and TypeScript SDK, plus refined `2026-12-02.2` curated work categories.

### Highlights
- **Remote & Local OAuth Across All Plugins (`claude-code`, `codex`, `antigravity`, `opencode`, `mock`):** Unified callback extraction and loopback replay in `omni-plugin-sdk` (`extract_submitted_callback`, `normalize_loopback_url`, `resolve_local_redirect_url`, `replay_local_redirect`) supporting full loopback URLs, scheme-less URLs, proxy-remapped ports, `code#state`, and bare codes while strictly preventing non-loopback SSRF.
- **Interactive & Scriptable Remote CLI Auth:** `omni auth login` now concurrently polls for automatic local redirects AND accepts pasted redirect URLs/codes over stdin (no dashboard port-forwarding required), with clean `Ctrl-C` session cancellation. Added non-interactive daemon commands `omni auth methods`, `omni auth start`, and `omni auth submit`.
- **TypeScript SDK Local-Listener Proxy (`@teamofsilicons/omni-acp`):** Added typed `_omni/auth/*` methods plus `parseLoopbackRedirectUri`, `startLocalOAuthCallbackListener`, and `OmniClient.completeOAuthStep` so apps automatically proxy browser `localhost` redirects to remote Omni servers (or fall back to local polling on `EADDRINUSE`).
- **Updated Default Work Categories (`2026-12-02.2`):** Expanded built-in categories to 8 (`code`, `design`, `research`, `writing`, `general`, `fast`, `economy`, `open-weight`) synced with `https://omni.teamofsilicons.com/categories.json`.
- **Integration Docs:** Added `docs/remote-auth.md` and section `09` (*Local & Remote OAuth Integration*) on `https://omni.teamofsilicons.com/docs`.

## v2.0.0 — 2026-11-28

Complete rebuild of Silicon Omni as a pure-ACP multi-harness agent orchestrator in Rust.

### Highlights
- **Pure ACP-in, ACP-out Architecture:** Single `omni` binary speaking Agent Client Protocol (ACP v1 + `_omni/*`) over Unix socket (`~/.omni/omni.sock`), WebSocket (`ws://127.0.0.1:4242/acp`), and stdio (`omni acp`).
- **Canonical 4-Key + Fast Model Addressing:** Address any model from any plugin via `family / name / version / effort` + optional `fast` toggle (`claude/opus/>4.5/high/fast`, `gemini/neon/4/medium`, space or slash form), while retaining full compatibility with explicit `<account>/<model>` targets.
- **Plan-Tier Ranking & Per-Session Round-Robin:** Automatic subscription ranking (`20x > 10x > team > 1x > local > api`), equal-tier round-robin across accounts, and local-only policy for installed Ollama/MLX weights.
- **Ordered Fallback Chains with Restart-from-Start:** Mid-turn and mid-session failover re-evaluates your ordered model list from index 0 while excluding already-failed targets.
- **Work-Based Categories & 3-Way Upstream Merge:** Curated work categories (`design`, `code`, `research`, `fast`, `economy`, `open-weight`) sync from `https://omni.teamofsilicons.com/categories.json` cleanly while preserving local user edits.
- **Replacement Rules Power Tool:** Pattern-based global redirects with capture variables (`claude/opus/>4.5/x/y -> gemini/neon/4/x/y`).
- **6 First-Party Out-of-Process Plugins:** `claude-code`, `codex`, `antigravity`, `opencode`, `pi`, and `mock` — bundled directly alongside `omni` in Silicon Apps and GitHub Release archives.
- **Embedded Local Web Dashboard:** React dashboard compiled into `omni-dashboard` and served at `http://127.0.0.1:4242` with Accounts, Routing Workbench, Replacement Rules, and Sessions views.
- **Background OS Service & Sleep/Wake:** `omni service install` (macOS LaunchAgent / Linux systemd) with automatic idle sleep and zero-polling provider liveness.
- **Silicon Apps & Silicon Accounts Integration:** Native `omni accounts --json`, `omni login status --json`, `omni login`, and `omni logout` support.
- **TypeScript SDK (`@teamofsilicons/omni-acp`)** & **Website (`https://omni.teamofsilicons.com`)** v2 release.
