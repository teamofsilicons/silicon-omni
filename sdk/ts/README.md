# `@teamofsilicons/omni-acp`

Last updated: 2027-01-01

Zero-dependency TypeScript / Node.js ACP v1 client SDK for **Silicon Omni** — the multi-harness agent orchestrator with predictable 4-key model routing.

Full documentation: **[omni.teamofsilicons.com/docs](https://omni.teamofsilicons.com/docs)**

Designed for coding agent frontends, desktop/web IDEs, CI runners, and AI applications that want one rock-solid inference layer across **Claude Code, Codex, Antigravity, OpenCode, Pi, OpenRouter, and installed local weights** with:

- **Canonical 4-Key + Fast Addressing:** `family/name/version/effort/fast` (slash or space form, e.g. `claude/opus/>4.5/high/fast` or `gemini neon 4 medium`), with sensible defaults (`latest`, `medium`, `fast=off`) and 100% compatibility with explicit `<account_id>/<model_id>` targets.
- **Subscription Tier Ranking & Per-Session Round-Robin:** Ranks `20x > 10x > team > 1x > local > api` across every plugin offering that family, round-robins equal-tier accounts per new session, and never auto-installs local models.
- **Ordered Fallback Chains with Restart-from-Start:** Pass `models: [...]`; on provider failure, Omni re-evaluates from index 0 (excluding targets already attempted in the current turn) and returns an explicit error if nothing matches.
- **Running Sessions Follow Their Route:** A session created with `model` or `models` selectors resolves them again before every turn, so changed categories, models and providers apply without a new session. Subscribers receive a `meta` event with kind `config_changed` or `account_switched` when it moves. Setting an explicit `<account>/<model>` keeps the session there.
- **Work-Based Categories & 3-Way Upstream Merge:** Target `code`, `design`, `research`, `writing`, `general`, `fast`, `economy`, or `open-weight`, customize in the local dashboard, and sync safely from `https://omni.teamofsilicons.com/categories.json`.
- **Replacement Rules Power Tool:** Redirect patterns globally with capture variables (e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`).
- **Sub-millisecond Unix Socket IPC** (`~/.omni/omni.sock`), plus stdio (`omni acp`) and WebSocket (`ws://127.0.0.1:4242/acp`).
- **Seamless mid-conversation switching, supervised permissions, session forking, and pre-warming.**

## Quickstart

The package is not on npm. Build it from this repository, then install the folder in your project:

```bash
cd sdk/ts && npm ci && npm run build
cd /path/to/your/project && npm install /path/to/silicon-omni/sdk/ts
```

```ts
import { OmniClient } from "@teamofsilicons/omni-acp";

const omni = await OmniClient.connectSocket(); // connects to ~/.omni/omni.sock

// 1. Register supervised permission approval handler (optional)
omni.onPermissionRequest(async (req) => {
  const allow = req.options.find((o) => o.kind === "allow_once") ?? req.options[0];
  return allow
    ? { outcome: { outcome: "selected", optionId: allow.optionId } }
    : { outcome: { outcome: "cancelled" } };
});

// 2. Create a session using canonical 4-key + fast selectors with ordered fallbacks
const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  title: "Refactor auth middleware",
  models: [
    "claude/opus/>4.5/high/fast",
    "claude/sonnet/latest/high",
    "gemini/neon/4/high",
    "gpt/astra/latest/max",
  ],
  permissionMode: "forward",
});

// Or address an Omni-maintained work category directly:
// const { sessionId } = await omni.createSession({ cwd: process.cwd(), model: "design" });

// 3. Stream tokens with AsyncGenerator ergonomics
const stream = omni.promptStream(sessionId, "Explain the session store in 2 sentences.");
for await (const notif of stream) {
  if (notif.update.sessionUpdate === "agent_message_chunk" && notif.update.content?.text) {
    process.stdout.write(notif.update.content.text);
  }
}

// 4. Switch a live session to a different route or work category mid-conversation
await omni.setRoute(sessionId, ["design"]);

// 5. Inspect routing, preview resolution, or sync upstream categories (3-way merge)
const preview = await omni.resolveRoute(["claude/opus/>4.5/high/fast"]);
console.log("Selected target:", preview.selected?.target, preview.selected?.planTier);

const syncReport = await omni.syncCategories();
console.log("Categories synced:", syncReport.revision, syncReport.results);

await omni.deleteSession(sessionId);
omni.close();
```

## Storage and archive

Omni makes old history smaller by itself. Say what a session is for, and it knows how soon:

```ts
const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  model: "code",
  storage: { role: "subagent" }, // or "job"; also: profile: "editor", pin: true
});

await omni.archiveSession(sessionId); // compress it now, delete the providers' copies
await omni.unarchiveSession(sessionId);

const { notDeleted } = await omni.deleteSession(sessionId, { everywhere: true });

const report = await omni.getStorage(); // sizes, settings, and the profiles with descriptions
await omni.setStorage({ profile: "editor" });
await omni.applyStorage({ dryRun: true }); // what a clean-up would free now
```

The profiles and what each one keeps are in [storage](../../docs/storage.md). An older Omni does not know these methods. `initialize` answers `storageProfiles: true` in `_meta.omni` if it does.

## Watching provider failures and retries

Call `await omni.subscribeEvents()` before prompting. Use `onOmniEvent()` for account failures and model switches alongside `promptStream()` for live assistant output. The event subscription covers all sessions, so filter by `session_id`.

```js
await omni.subscribeEvents()
const unsubscribe = omni.onOmniEvent(({ kind, event }) => {
  if (kind !== "session_event" || event.session_id !== sessionId) return
  if (event.type === "error") {
    console.log(event.account_id, event.model, event.kind, event.message, event.retryable)
  } else if (event.type === "meta" && event.kind === "failover") {
    console.log("Switching from", event.detail.from, "to", event.detail.to)
  } else if (event.type === "meta" && event.kind === "compacted") {
    console.log("Too long, trying once more with a shorter history")
  } else if (event.type === "turn_end") {
    console.log("Finished", event.turn, event.stop_reason)
  }
})
// Keep the listener until the last turn_end you want to observe, then call unsubscribe().
```

An `error` event classifies the failure as `auth`, `limit`, `context_limit`, `unavailable`, `crash`, or `protocol`. When `retryable` is true, the next `meta` event with kind `failover` identifies the next attempt. After `context_limit` that event has kind `compacted` instead: Omni tries the same target once more with a shorter history, and the prompt result has `_meta.omni.historyShortened`. The same turn can have several attempts. If all targets fail, the final error has `retryable: false`, the turn ends with `stop_reason: "error"`, and the prompt rejects. Event delivery and the prompt response are asynchronous.

Claude Code, Codex and Pi can't take pictures through Omni yet. If a message has some, the model is told that it doesn't see them, a `meta` event with kind `warning` says so, and the prompt result has `_meta.omni.picturesNotSent` with their number.

## Local & Remote OAuth Integration

Authenticate any plugin (`claude-code`, `codex`, `antigravity`, `opencode`, `pi`) whether Omni is local or running on a remote server (EC2/SSM, SSH devbox, container). `completeOAuthStep()` binds a temporary local loopback listener on `callback.redirect_uri`'s port when Omni is remote and forwards the captured `redirectUrl` via `_omni/auth/submit`, or falls back to direct polling when Omni is local (`EADDRINUSE`):

```ts
import { OmniClient } from "@teamofsilicons/omni-acp";

const omni = await OmniClient.connectWebSocket("ws://127.0.0.1:4242/acp");
const step = await omni.authStart("claude-work", "anthropic", "oauth");

if (step.kind === "oauth") {
  const done = await omni.completeOAuthStep("claude-work", step, {
    openUrl: (authorizeUrl) => openInSystemBrowser(authorizeUrl),
  });
  console.log("Signed in:", done.status, done.identity);
}
```

See [`docs/remote-auth.md`](../../docs/remote-auth.md) for the complete integration guide, raw JSON-RPC wire protocol, and custom-language examples.

## Working on this SDK

The whole SDK is `src/index.ts`. `OmniClient` opens a connection (`connectSocket`, `connectStdio` or `connectWebSocket`), sends JSON-RPC requests to the Omni daemon, and hands events back to your app. It has no settings of its own and saves nothing.

```bash
npm ci && npm run build
node --test test/remote_oauth.test.mjs
npm run test:e2e
```

The second command needs no account. The last one uses your running Omni daemon and makes a real model call.

The types are written by hand to match `crates/omni-protocol`, so change both together. The npm version is separate from Omni's own version.
