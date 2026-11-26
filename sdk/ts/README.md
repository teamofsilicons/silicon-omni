# `@teamofsilicons/omni-acp`

Zero-dependency TypeScript / Node.js ACP v1 client SDK for **Silicon Omni** — the multi-harness agent orchestrator with predictable 4-key model routing.

Full documentation: **[omni.teamofsilicons.com/docs](https://omni.teamofsilicons.com/docs)**

Designed for coding agent frontends, desktop/web IDEs, CI runners, and AI applications that want one rock-solid inference layer across **Claude Code, Codex, Antigravity, OpenCode, Pi, OpenRouter, and installed local weights** with:

- **Canonical 4-Key + Fast Addressing:** `family/name/version/effort/fast` (slash or space form, e.g. `claude/opus/>4.5/high/fast` or `gemini neon 4 medium`), with sensible defaults (`latest`, `medium`, `fast=off`) and 100% compatibility with explicit `<account_id>/<model_id>` targets.
- **Subscription Tier Ranking & Per-Session Round-Robin:** Ranks `20x > 10x > team > 1x > local > api` across every plugin offering that family, round-robins equal-tier accounts per new session, and never auto-installs local models.
- **Ordered Fallback Chains with Restart-from-Start:** Pass `models: [...]`; on provider failure, Omni re-evaluates from index 0 (excluding targets already attempted in the current turn) and returns an explicit error if nothing matches.
- **Work-Based Categories & 3-Way Upstream Merge:** Target `design`, `code`, `research`, `fast`, `economy`, or `open-weight`, customize in the local dashboard, and sync safely from `https://omni.teamofsilicons.com/categories.json`.
- **Replacement Rules Power Tool:** Redirect patterns globally with capture variables (e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`).
- **Sub-millisecond Unix Socket IPC** (`~/.omni/omni.sock`), plus stdio (`omni acp`) and WebSocket (`ws://127.0.0.1:4242/acp`).
- **Seamless mid-conversation switching, supervised permissions, session forking, and pre-warming.**

## Quickstart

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
