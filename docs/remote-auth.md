# Remote & Application-Integrated Authentication Guide

Silicon Omni supports schema-driven authentication for **every** first-party plugin (`claude-code`, `codex`, `antigravity`, `opencode`, `pi`) across both **local** machines and **remote/headless servers** (EC2 over AWS SSM, SSH devboxes, containers, or cloud VMs).

This guide explains:
1. How local vs. remote OAuth works uniformly across all Omni plugins.
2. How your desktop, CLI, or web application can **listen for `localhost` redirects locally** and forward the callback URL to an Omni daemon running on a **remote server**.
3. How to authenticate directly from a remote terminal via `omni auth login`, or programmatically via `omni auth start` / `omni auth submit`.

---

## 1. How Local vs. Remote OAuth Works

When a plugin starts an OAuth sign-in (`_omni/auth/start`), the underlying harness CLI binds a loopback HTTP listener on the host where Omni is running (for example `http://localhost:<ephemeral-port>/callback` for Claude Code or `http://localhost:1455/auth/callback` for Codex/OpenCode) and returns an `AuthStep` of `kind: "oauth"`:

```json
{
  "kind": "oauth",
  "step_id": "claude:oauth:9e2d1a0c-...",
  "title": "Sign in with Claude",
  "description": "Open the link below to sign in. Omni detects completion automatically once your browser redirects.",
  "authorize_url": "https://claude.com/cai/oauth/authorize?...&redirect_uri=http%3A%2F%2Flocalhost%3A52952%2Fcallback&state=...",
  "callback": {
    "mode": "local_redirect",
    "redirect_uri": "http://localhost:52952/callback",
    "poll_interval_ms": 1500,
    "paste_prompt": "Paste redirect URL or authorization code (only needed if signing in from another device or remote server)"
  }
}
```

### When Omni is Local (same machine as the user's browser)
1. The user opens `authorize_url` in their browser.
2. After approval, the OAuth provider redirects the browser directly to `http://localhost:<port>/...` on that machine.
3. The plugin's CLI receives the callback directly and finishes sign-in.
4. Any client polling `_omni/auth/submit` with `{ "poll": true }` receives `{ "kind": "done", "status": "authenticated", ... }`.

### When Omni is Remote (browser is on the user's laptop, Omni is on a server)
The user's laptop browser cannot reach the remote server's `127.0.0.1:<port>` directly. Omni solves this across **all** plugins without requiring dashboard port forwarding:

- **Automatic (App Local Callback Proxy — Best UX):** Your local application reads `callback.redirect_uri` (e.g. `http://localhost:52952/callback`), binds a temporary local HTTP server on `127.0.0.1:52952` on the user's laptop, catches the browser's redirect `GET /callback?code=...&state=...`, shows a "Signed in — you can close this tab" page, and sends the captured redirect URL to the remote Omni server via `_omni/auth/submit`.
- **Manual Paste (CLI / Dashboard / Browser-Only Apps):** If no local listener is bound, the browser lands on `http://localhost:<port>/callback?code=...&state=...` (connection refused). The user copies that URL (or authorization code) and pastes it into `omni auth login`, the web dashboard, or your app's input field, which submits it to `_omni/auth/submit`.

On the remote server, the Omni plugin validates that the submitted URL targets loopback only (`localhost`, `127.0.0.1`, or `[::1]`) and replays `GET <path>?<query>` over loopback to the harness CLI's listening port, completing the PKCE token exchange on the remote server.

```
Local Machine (User + Your App)                          Remote Server (Omni Daemon)
┌─────────────────────────────────────────┐              ┌─────────────────────────────────────────┐
│ 1. Your App calls _omni/auth/start      │ ─── ACP ───► │ 2. Plugin spawns harness CLI            │
│                                         │              │    (binds remote 127.0.0.1:<port>)      │
│ 3. Receives authorize_url +             │ ◄── ACP ──── │    Returns AuthStep::OAuth              │
│    callback.redirect_uri (:port)        │              │    with redirect_uri & step_id          │
│                                         │              │                                         │
│ 4. App tries binding 127.0.0.1:<port>   │              │                                         │
│    • EADDRINUSE → Omni is LOCAL         │              │                                         │
│      (skip proxy, just poll {poll:true})│              │                                         │
│    • Bound → Omni is REMOTE             │              │                                         │
│      (listen locally for browser)       │              │                                         │
│                                         │              │                                         │
│ 5. Browser opens authorize_url          │              │                                         │
│ 6. Provider redirects browser to        │              │                                         │
│    http://localhost:<port>/callback?... │              │                                         │
│ 7. App captures full redirectUrl,       │              │                                         │
│    returns 200 HTML, closes server      │              │                                         │
│ 8. App calls _omni/auth/submit          │ ─── ACP ───► │ 9. Plugin replays GET /callback?...     │
│    { redirectUrl: "http://localhost..." }│              │    to remote 127.0.0.1:<port>           │
│                                         │              │ 10. Harness finishes OAuth & saves creds│
│ 11. Receives AuthStep::Done             │ ◄── ACP ──── │     Returns { kind: "done", ... }       │
└─────────────────────────────────────────┘              └─────────────────────────────────────────┘
```

---

## 2. All First-Party Plugins: Auth Matrix

Every plugin supports local and remote authentication uniformly through the exact same `_omni/auth/*` protocol:

| Plugin | Slot / Method | `AuthStep` / `callback.mode` | Loopback Port | Local Behavior | Remote Behavior |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`claude-code`** | `anthropic` / `oauth` | `oauth` (`local_redirect` or `paste_code`) | Ephemeral (`http://localhost:<port>/callback`) | Auto-completes via local redirect | Local callback proxy or paste redirect URL / code |
| **`claude-code`** | `anthropic` / `api_key` | `form` | None | Submit API key | Submit API key |
| **`codex`** | `openai` / `oauth` | `oauth` (`local_redirect`) | `1455` (`http://localhost:1455/auth/callback`) | Auto-completes via local redirect | Local callback proxy on `:1455` or paste redirect URL / code |
| **`codex`** | `openai` / `device_code` | `device_code` | None | Enter one-time code in browser + poll | Native cross-device (no localhost needed) |
| **`codex`** | `openai` / `api_key` | `form` | None | Submit API key | Submit API key |
| **`antigravity`** | `google` / `oauth` | `oauth` (`paste_code`) | None (Google redirects to `https://antigravity.google/oauth-callback`, which shows the code) | Paste the code (or that page's address) | Same: paste the code (or that page's address); no localhost needed |
| **`antigravity`** | `google` / `api_key` | `form` | None | Submit API key | Submit API key |
| **`opencode`** | `openai` / `oauth` | `oauth` (`local_redirect`) | `1455` (`http://localhost:1455/auth/callback`) | Auto-completes via local redirect | Local callback proxy on `:1455` or paste redirect URL / code |
| **`opencode`** | `openai` / `device_code` | `device_code` | None | Enter one-time code in browser + poll | Native cross-device (no localhost needed) |
| **`opencode`** | `openrouter`, `anthropic`, `openai`, `google`, `xai`, `ollama` | `form` | None | Submit API key / URL | Submit API key / URL |
| **`pi`** | `ollama`, `openrouter`, `anthropic`, `openai`, `google`, `xai`, `groq`, `deepseek` | `form` | None | Submit API key / URL | Submit API key / URL |

**Antigravity notes.** `agy` signs in only from a terminal, so the plugin runs agy's own sign-in screen in a terminal (pty) it owns, reads the Google link off it, and types in the code you paste back. That screen waits up to 15 minutes for the code; if agy's screen is not recognised, the plugin falls back to `agy -p /usage`, whose link works for only about a minute. Each Omni account keeps its own Google sign-in: every `agy` the plugin runs for an account (sign-in, `/usage`, `models`, `acp`) runs with `HOME` set to `<account_dir>/agy-home`, and tools that `agy acp` runs see that `HOME` too.

---

## 3. Integrating Into Your Application

### Option A: Using `@teamofsilicons/omni-acp` (Node.js / Electron / Tauri / CLI)

The package is not on npm: build it from `sdk/ts` and install that folder ([how](../sdk/ts/README.md#quickstart)).

`@teamofsilicons/omni-acp` includes built-in typed auth RPCs and `completeOAuthStep()`, which **automatically detects whether Omni is local or remote** by attempting to bind the callback's loopback port:

- If Omni is **remote**, `completeOAuthStep()` binds `127.0.0.1:<port>` locally, captures the browser redirect, serves a confirmation page, closes the listener, and forwards `redirectUrl` to the remote Omni daemon.
- If Omni is **local**, binding gets `EADDRINUSE` (because the local Omni plugin already holds that port), so `completeOAuthStep()` skips the proxy listener and polls `{ poll: true }` directly.

```ts
import { OmniClient } from "@teamofsilicons/omni-acp";
import { execFile } from "node:child_process";

function openBrowser(url: string) {
  const cmd =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "cmd"
        : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  execFile(cmd, args);
}

// Connect to Omni on a remote server via:
// - WebSocket over SSM/SSH port-forward: OmniClient.connectWebSocket("ws://127.0.0.1:4242/acp")
// - Stdio over SSH: OmniClient.connectStdio({ command: "ssh", args: ["user@server", "omni", "acp"] })
// - Or local Unix socket: OmniClient.connectSocket()
const omni = await OmniClient.connectWebSocket("ws://127.0.0.1:4242/acp");

// 1. Discover auth methods for any plugin (e.g. "claude-code", "codex", "antigravity", "opencode")
const methods = await omni.authMethods("claude-code");
const oauth = methods.find((m) => m.kind === "oauth");
if (!oauth) throw new Error("No OAuth method available");

// 2. Start authentication on the remote Omni server
const step = await omni.authStart("claude-work", oauth.slot, oauth.methodId);

if (step.kind === "oauth") {
  // 3. Complete OAuth seamlessly whether Omni is local or remote
  const done = await omni.completeOAuthStep("claude-work", step, {
    openUrl: (authorizeUrl, { mode }) => {
      console.log(`Opening browser (${mode})...`);
      openBrowser(authorizeUrl);
    },
    // Optional: also allow manual paste (e.g., if user opens the URL on a different device
    // or if the plugin returns `paste_code`)
    onManualUrl: async (prompt) => {
      // Hook into your UI input or CLI readline; return undefined if user completes in browser
      return undefined;
    },
    timeoutMs: 5 * 60_000,
  });

  console.log("Signed in:", done.status, done.identity);
}

omni.close();
```

If you want finer control over the local HTTP listener (for example, custom branding HTML or integrating into an Electron IPC handler), use the lower-level exported helper directly:

```ts
import {
  OmniClient,
  startLocalOAuthCallbackListener,
} from "@teamofsilicons/omni-acp";

const step = await omni.authStart(accountId, slot, methodId);
if (step.kind === "oauth" && step.callback.mode === "local_redirect" && step.callback.redirect_uri) {
  // Returns `null` if EADDRINUSE (Omni is local and already listening on that port)
  const listener = await startLocalOAuthCallbackListener(step.callback.redirect_uri, {
    successHtml: "<h1>Signed in! Return to MyApp.</h1>",
  });

  openBrowser(step.authorize_url);

  if (listener) {
    // Remote Omni: wait for local browser redirect and forward it to remote Omni
    const { redirectUrl } = await listener.waitForCallback;
    const done = await omni.authSubmit(accountId, step.step_id, { redirectUrl });
    console.log("Remote auth result:", done);
  } else {
    // Local Omni: poll until the local plugin completes
    while (true) {
      await new Promise((r) => setTimeout(r, step.callback.poll_interval_ms ?? 1500));
      const next = await omni.authSubmit(accountId, step.step_id, { poll: true });
      if (next.kind === "done") break;
    }
  }
}
```

---

### Option B: Custom Integration in Any Language (Rust, Go, Python, Swift, Web)

Omni speaks standard JSON-RPC 2.0 over ACP (`ws://<host>/acp`, `~/.omni/omni.sock`, or `omni acp` stdio). Any application can implement the full local + remote auth state machine in five steps:

#### Step 1: Discover Auth Methods & Start Auth
```json
→ { "jsonrpc": "2.0", "id": 1, "method": "_omni/auth/methods", "params": { "pluginId": "claude-code" } }
← { "jsonrpc": "2.0", "id": 1, "result": [{ "slot": "anthropic", "methodId": "oauth", "label": "Claude Subscription (OAuth)", "kind": "oauth" }, ...] }

→ { "jsonrpc": "2.0", "id": 2, "method": "_omni/auth/start", "params": { "accountId": "claude-work", "slot": "anthropic", "methodId": "oauth" } }
← { "jsonrpc": "2.0", "id": 2, "result": { "kind": "oauth", "step_id": "claude:oauth:...", "authorize_url": "https://...", "callback": { "mode": "local_redirect", "redirect_uri": "http://localhost:52952/callback", "poll_interval_ms": 1500, "paste_prompt": "..." } } }
```

#### Step 2: Dispatch on `step.kind`
Handle all `AuthStep` variants uniformly so your app works with **every** plugin (current and future):

1. **`form`**: Render `step.fields` (`text`, `secret`, `url`, `select`) and submit `{ "<field.name>": "<value>", ... }` to `_omni/auth/submit`.
2. **`device_code`**: Display `step.verification_uri` and `step.user_code`, then poll `_omni/auth/submit` with `{ "poll": true }` every `step.poll_interval_ms` until `kind === "done"`.
3. **`oauth`**:
   - If `callback.mode === "local_redirect"` and `callback.redirect_uri` is a loopback URL (`http://localhost:<port><path>` or `http://127.0.0.1:<port><path>`):
     1. **Try to bind a temporary HTTP server on `127.0.0.1:<port>` on the user's local machine.**
        - **If `EADDRINUSE`**: Omni is running locally and its plugin already bound that port. Do not treat this as an error—open `authorize_url` and poll `_omni/auth/submit` with `{ "poll": true }`.
        - **If bind succeeds**: Omni is running remotely. Open `authorize_url`, wait for the browser's `GET <path>?code=...&state=...`, reply with `200 OK` HTML ("You can close this tab"), close the local server, and call `_omni/auth/submit`:
          ```json
          {
            "jsonrpc": "2.0",
            "id": 3,
            "method": "_omni/auth/submit",
            "params": {
              "accountId": "claude-work",
              "stepId": "claude:oauth:...",
              "payload": {
                "redirectUrl": "http://localhost:52952/callback?code=...&state=..."
              }
            }
          }
          ```
     2. **Also poll `{ "poll": true }` in parallel** (handles IPv4/IPv6 loopback mismatches when local, or out-of-band completion).
     3. **Offer a manual paste fallback** (especially for browser-only apps that cannot bind localhost ports): let the user paste the redirect URL or authorization code and submit `{ "redirectUrl": "<pasted>" }` or `{ "code": "<pasted>" }`.
   - If `callback.mode === "paste_code"`:
     - Open `authorize_url`, prompt the user with `callback.prompt`, and submit `{ "code": "<pasted>" }` (and poll `{ "poll": true }` concurrently if `callback.poll_interval_ms` is present).
4. **`terminal`**: Display `step.command`, `step.args`, and `step.instructions`, then submit `{ "completed": true }` once finished.
5. **`done`**: Authentication finished (`step.status` is `"authenticated"` or `"unauthenticated"`, with optional `step.identity` and `step.message`).

#### Step 3: Always Clean Up on Cancel or Timeout
If the user closes your sign-in dialog or the flow times out, close your local listener (if bound) and cancel the remote auth session so the remote plugin terminates its child CLI and releases its loopback port (critical for fixed-port providers like Codex/OpenCode on port `1455`):

```json
{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "_omni/auth/submit",
  "params": {
    "accountId": "claude-work",
    "stepId": "claude:oauth:...",
    "payload": { "cancel": true }
  }
}
```

#### Accepted `_omni/auth/submit` Payload Formats for OAuth
All first-party OAuth plugins accept any of these keys in `payload`:
- `redirectUrl`, `redirect_url`, `url`, or `code` (full `http://localhost:<port>/...` URL, scheme-less `localhost:<port>/...` copied from a browser address bar, `?code=...&state=...`, `code#state`, or a raw authorization code).
- `{ "poll": true }` — check whether automatic local redirect or device-code login completed.
- `{ "cancel": true }` — cancel the pending login and free the loopback listener.

---

## 4. Authenticating From a Remote CLI (SSH / AWS SSM)

### Interactive CLI (`omni auth login`)
You no longer need to port-forward the web dashboard just to log in to Claude Code, Codex, OpenCode, or Antigravity on a remote server. Run `omni auth login` directly in your SSH or SSM shell:

```bash
omni account create claude-work --plugin claude-code
omni auth login claude-work
```

`omni auth login` concurrently:
1. **Polls for automatic local redirect** — if you are running locally, your browser redirects to `localhost:<port>` and login finishes automatically without pressing Enter.
2. **Listens on stdin for a pasted redirect URL or authorization code** — if you are on a remote server:
   - Open the printed `authorize_url` in your local browser.
   - Sign in; your browser redirects to `http://localhost:<port>/callback?code=...&state=...` (which shows "This site can't be reached" on your laptop).
   - Copy that URL from your browser's address bar and paste it straight into the `omni auth login` terminal prompt.
   - Omni replays the callback to the remote server's loopback listener and finishes sign-in immediately.

### Non-Interactive Two-Step CLI (Remote Scripts / SSH / SSM Wrappers)
If a local wrapper script talks to a remote `omni daemon` over SSH or AWS SSM without keeping a WebSocket connection open, use `omni auth start` and `omni auth submit`:

```bash
# 1. On the remote server (with `omni daemon` running):
STEP_JSON=$(ssh server "omni auth start claude-work --slot anthropic --method oauth --json")
# Parse `step_id`, `authorize_url`, and `callback.redirect_uri` locally,
# start a local HTTP listener on `redirect_uri`'s port, open `authorize_url` in the browser,
# capture `REDIRECT_URL` when the browser redirects, then:

# 2. Forward the captured redirect URL to the remote Omni daemon:
ssh server "omni auth submit claude-work --step '$STEP_ID' --url '$REDIRECT_URL' --json"
```

---

## 5. Security Notes

- **Strict Loopback Replay Protection:** Omni's plugin SDK (`replay_local_redirect`) strictly enforces `http://` with host `localhost`, `127.0.0.1`, or `[::1]` only. Non-loopback URLs are rejected to prevent SSRF.
- **PKCE & `state` Stay on the Remote Host:** The PKCE `code_verifier` and OAuth `state` live exclusively inside the remote CLI process; only the short-lived authorization callback crosses from your local app to the remote Omni daemon.
- **Dashboard Port:** From version 2.4.1, `ws://127.0.0.1:4242/acp` refuses other websites and needs a key that is new each time Omni starts. `connectWebSocket` gets it for you. Another WebSocket client reads it from `http://127.0.0.1:4242/acp/token` and offers the WebSocket protocols `omni-acp` and the key. To connect by a host name instead of an IP address, set `OMNI_DASHBOARD_HOSTS` where Omni runs.
- **Transport Encryption:** Always connect your application to a remote Omni daemon over an encrypted, authenticated transport (AWS SSM port forwarding, SSH tunnel / `ssh server omni acp`, WireGuard/Tailscale, or TLS-terminated WebSocket `wss://`). Do not expose `omni daemon`'s default `127.0.0.1:4242` port directly to the public internet.
