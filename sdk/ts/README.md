# `@teamofsilicons/omni-acp`

Zero-dependency TypeScript / Node.js ACP v1 client SDK for **Omni** — the multi-harness agent orchestrator.

Designed for open-source coding agent frontends (such as `t3code`, web/Electron IDEs, CI runners, and desktop assistants) that want one rock-solid inference layer across **Claude Code, Codex, Antigravity, OpenCode, Pi, and local Ollama** with:

- **Sub-millisecond Unix Socket IPC** (`~/.omni/omni.sock`), plus stdio (`omni acp`) and WebSocket (`ws://127.0.0.1:4242/acp`).
- **Seamless mid-conversation account & harness switching** with canonical history persistence & delta seeding.
- **Bidirectional Supervised Permissions** (`permissionMode: "forward"` -> `onPermissionRequest(...)`).
- **Automatic Failover** (`fallbackTargets: [...]`) on quota exhaustion, 429 rate limits, auth expiry, or crashes.
- **Session Forking & Time-Travel** (`forkSession({ sessionId, atSeq, cwd })`) for Git worktree branching.
- **Pre-Warming** (`warmSession(sessionId)`) so southbound harnesses boot before the user finishes typing.
- **Quota-Aware Account Routing** (`recommendAccount()`).

## Quickstart

```ts
import { OmniClient } from "@teamofsilicons/omni-acp";

const omni = await OmniClient.connectSocket(); // connects to ~/.omni/omni.sock

// 1. Optional: pick the account with the most quota headroom
const rec = await omni.recommendAccount();
console.log("Recommended account:", rec.recommended?.accountId);

// 2. Register supervised permission approval handler
omni.onPermissionRequest(async (req) => {
  console.log("Approve tool:", req.toolCall.title);
  const allow = req.options.find((o) => o.kind === "allow_once") ?? req.options[0];
  return allow
    ? { outcome: { outcome: "selected", optionId: allow.optionId } }
    : { outcome: { outcome: "cancelled" } };
});

// 3. Create a session with automatic failover targets
const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  title: "Refactor auth middleware",
  model: "cc/claude-sonnet-4-6",
  fallbackTargets: ["claude-anil/claude-sonnet-4-6", "oc/opencode/big-pickle"],
  permissionMode: "forward",
});

// 4. Pre-warm the harness while the user types
await omni.warmSession(sessionId);

// 5. Stream tokens with AsyncGenerator ergonomics
const stream = omni.promptStream(sessionId, "Explain the session store in 2 sentences.");
for await (const notif of stream) {
  if (notif.update.sessionUpdate === "agent_message_chunk" && notif.update.content?.text) {
    process.stdout.write(notif.update.content.text);
  }
}

// 6. Fork into a separate Git worktree or switch model mid-session
const forked = await omni.forkSession({
  sessionId,
  cwd: "/path/to/git-worktree",
  model: "shubhastro-agy/gemini-3.8-flash-low",
});

await omni.deleteSession(forked.sessionId);
await omni.deleteSession(sessionId);
omni.close();
```
