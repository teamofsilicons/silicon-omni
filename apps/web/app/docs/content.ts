export interface DocBlock {
  type: "p" | "code" | "callout" | "list" | "table"
  text?: string
  label?: string
  tone?: "default" | "blue"
  items?: string[]
  headers?: string[]
  rows?: string[][]
}

export interface DocSection {
  id: string
  number: string
  title: string
  summary: string
  blocks: DocBlock[]
}

export const DOC_SECTIONS: DocSection[] = [
  {
    id: "quick-start",
    number: "01",
    title: "Quick Start & Installation",
    summary:
      "Run the local Omni daemon, connect your existing CLI/OAuth subscriptions, and open the embedded dashboard.",
    blocks: [
      {
        type: "p",
        text: "Silicon Omni runs as a single local daemon speaking Agent Client Protocol (ACP) over Unix Socket (~/.omni/omni.sock), WebSocket (ws://127.0.0.1:4242/acp), and stdio (omni acp). Every provider runs inside an isolated plugin with its own credentials and config directory, while Omni owns the unified model catalog, routing table, quota tracking, and conversation transcripts.",
      },
      {
        type: "code",
        label: "Install Silicon Omni v2 and start the daemon",
        text: `# Install via Silicon Apps
silicon-apps install omni

# Or via Cargo (crates.io)
cargo install silicon-omni-cli

# Or via GitHub Releases shell installer (macOS / Linux)
curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash

# Omni installs with no plugins: add the ones you use from the plugin store
omni add claude-code
omni add codex

# Start the persistent daemon + embedded local dashboard (http://127.0.0.1:4242)
omni daemon

# Or install as a background launchd / systemd user service
omni service install

# Open the embedded local dashboard (Accounts, Routing, Sessions)
omni dashboard

# Inspect every discovered model with its canonical 4-key ID and detected plan tier
omni models`,
      },
      {
        type: "callout",
        tone: "blue",
        text: "Omni stores state in ~/.omni (override with OMNI_HOME or --home). Routing configuration lives in ~/.omni/routing.json and is hot-editable from the dashboard, CLI, or ACP RPC.",
      },
    ],
  },
  {
    id: "canonical-addressing",
    number: "02",
    title: "Canonical 4-Key + Fast Addressing",
    summary:
      "Predictable model selectors across every plugin: family, name, version, effort, and an optional fast toggle.",
    blocks: [
      {
        type: "p",
        text: "Every model reported by every plugin (Claude Code, Codex, Antigravity, OpenCode, Pi, OpenRouter, Ollama) is classified into four canonical keys plus a fast toggle. Applications may pass queries in slash-delimited or space-delimited form.",
      },
      {
        type: "table",
        headers: ["Position", "Key", "Default", "Supported values & operators"],
        rows: [
          [
            "1",
            "family",
            "required",
            "claude, gemini, gpt, kimi, deepseek, glm, qwen, llama, mistral, grok, minimax (aliases like anthropic, google, openai, chatgpt normalize automatically).",
          ],
          [
            "2",
            "name",
            "* (any in family)",
            "Model line such as fable, opus, sonnet, haiku, neon, hydrogen, astra, sol, terra, luna, k-pro, v4, glm, qwen, coder, muse-spark-open, maverick.",
          ],
          [
            "3",
            "version",
            "latest",
            "latest (highest available version for family/name), exact (5.5, 4), or comparators: >4.5, >=4.5, <5, <=4.6, *.",
          ],
          [
            "4",
            "effort",
            "medium (mapped)",
            "default, none, minimal, low, medium, high, xhigh, max. When a backend lacks an exact effort label, Omni maps cleanly to its nearest supported level.",
          ],
          [
            "5 (toggle)",
            "fast",
            "off",
            "Optional. Off by default and need not be passed. Enable with fast, yes, true, or on; disable explicitly with no, off, false, or standard.",
          ],
        ],
      },
      {
        type: "code",
        label: "Equivalent slash and space queries",
        text: `# Slash form
claude/opus/latest/default/no
claude/opus/>4.5/high/fast
gemini/neon/4/medium
gpt/astra/6.2/max

# Space form (identical semantics)
claude opus 5.5 high fast
gemini neon 4 medium
claude opus > 4.5 high

# Explicit pinned target (100% backward compatible)
my-claude-max/claude-opus-5-5`,
      },
    ],
  },
  {
    id: "family-tiers",
    number: "03",
    title: "Family Routing, Tiers & Round-Robin",
    summary:
      "Span every plugin offering a family, rank subscriptions 20x > 10x > team > 1x > local > api, and round-robin equals per new session.",
    blocks: [
      {
        type: "p",
        text: "Requesting a family such as claude or claude/opus searches across every connected plugin that can run Claude models right now—Claude Code, Antigravity, OpenCode, Pi, or OpenRouter. By default, a family query never silently falls back to a different model family.",
      },
      {
        type: "table",
        headers: ["Rank", "Tier ID", "Meaning"],
        rows: [
          ["1", "20x", "Highest-allowance subscriptions (Claude Max 20x, Codex Pro 20x, Gemini Ultra)."],
          ["2", "10x", "Expanded mid-tier plans (5x–10x Max / Pro tiers)."],
          ["3", "team", "Shared team, business, and enterprise workspaces."],
          ["4", "1x", "Standard single-seat subscriptions (Pro 1x, Plus, standard plans)."],
          ["5", "local", "Already-installed local runtimes (Ollama / MLX). Never auto-installed."],
          ["6", "api", "Pay-per-token API keys and OpenRouter metered models."],
        ],
      },
      {
        type: "list",
        items: [
          "Equal-tier round-robin: If you have two 20x Claude accounts, session 1 gets Account A, session 2 gets Account B, session 3 gets Account A. Within a single session, Omni stays pinned to the chosen account unless it fails or you explicitly switch.",
          "Automatic tier detection + dashboard overrides: Plugins report plan tiers directly (e.g. Claude's rate_limit_tier -> 20x/10x/5x), and you can override any account's tier or rearrange the tier order per family in the dashboard or via `omni route tier`.",
          "No surprise cross-model fallback: If no healthy account can satisfy `claude/opus/>4.5`, Omni returns an actionable resolution error unless you supplied a fallback list or work category.",
        ],
      },
    ],
  },
  {
    id: "fallback-lists",
    number: "04",
    title: "Ordered Fallback Lists & Restart-from-Start",
    summary:
      "Supply a priority-ordered list of canonical queries; on failure, Omni re-evaluates from index 0.",
    blocks: [
      {
        type: "p",
        text: "Applications can pass an ordered list of selectors in `models: [...]` (or via a work category). Omni resolves the list in order and picks the first highest-ranked healthy candidate. If nothing in the list matches any available account, Omni fails loudly with a diagnostic trace.",
      },
      {
        type: "p",
        text: "When an active provider fails mid-session (rate limit, 429, exhausted quota, or dropped backend), Omni does NOT blindly march forward past earlier tiers. Instead, it re-evaluates the entire list from the start (index 0) while excluding the specific target(s) that already failed in the current turn. That way, if your first-choice model has another healthy account—or recovered since an earlier turn—it runs immediately.",
      },
      {
        type: "code",
        label: "Ordered fallback list in TypeScript",
        text: `const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  models: [
    "claude/opus",
    "claude/sonnet",
    "gemini/neon",
    "gpt/astra",
    "gemini/hydrogen",
  ],
})`,
      },
    ],
  },
  {
    id: "work-categories",
    number: "05",
    title: "Work Categories & 3-Way Upstream Merge",
    summary:
      "Omni-maintained ladders for code, design, research, writing, general, fast, economy, and open-weight—freely editable with safe upstream syncing.",
    blocks: [
      {
        type: "p",
        text: "Rather than hardcoding model ladders in every app, you can target a work-based category by name (`code`, `design`, `research`, `writing`, `general`, `fast`, `economy`, `open-weight`). Omni publishes canonical updates at https://omni.teamofsilicons.com/categories.json.",
      },
      {
        type: "table",
        headers: ["Category", "Intent", "Default Ladder"],
        rows: [
          [
            "code",
            "Engineering, debugging, refactors",
            "claude/opus/latest/max -> gpt/astra/latest/max -> gemini/neon/latest/xhigh -> gpt/sol/latest/high -> claude/sonnet/latest/high",
          ],
          [
            "design",
            "Visual craft, UI systems, prototypes",
            "claude/opus/latest/high -> gemini/neon/latest/high -> gpt/terra/latest/xhigh -> kimi/k-pro/latest/high -> claude/sonnet/latest/high",
          ],
          [
            "research",
            "Deep synthesis & verification",
            "claude/fable/latest/max -> gpt/astra/latest/max -> claude/opus/latest/max -> gemini/neon/latest/xhigh -> kimi/k-pro/latest/high -> deepseek/v4/latest/high",
          ],
          [
            "writing",
            "Long-form prose, copy, docs",
            "claude/opus/latest/medium -> gpt/terra/latest/medium -> claude/sonnet/latest/medium -> gemini/neon/latest/medium -> gpt/sol/latest/medium",
          ],
          [
            "general",
            "Balanced everyday assistant",
            "claude/sonnet/latest/medium -> gemini/neon/latest/medium -> gpt/sol/latest/medium -> claude/opus/latest/medium -> gemini/hydrogen/latest/medium",
          ],
          [
            "fast",
            "Low-latency interactive turns",
            "gpt/terra/latest/medium/fast -> claude/opus/latest/medium/fast -> gemini/hydrogen/latest/medium -> gpt/sol/latest/medium/fast -> claude/sonnet/latest/medium -> claude/haiku/latest/low",
          ],
          [
            "economy",
            "Cost-efficient automation",
            "gemini/hydrogen/latest/low -> gpt/terra/latest/low -> deepseek/v4/latest/low -> claude/haiku/latest/low -> gpt/luna/latest/low",
          ],
          [
            "open-weight",
            "Open-weight frontier & installed local",
            "kimi/k-pro/latest/high -> deepseek/v4/latest/high -> glm/glm/latest/high -> qwen/qwen/latest/high -> qwen/coder/latest/high -> llama/muse-spark-open/latest/medium -> llama/maverick/latest/medium",
          ],
        ],
      },
      {
        type: "callout",
        tone: "blue",
        text: "Three-way merge semantics: Omni remembers the last synced upstream snapshot (`upstreamSnapshot`). When you run `omni route sync`, any category you did NOT customize updates automatically; any category you edited locally is preserved untouched, with the incoming upstream proposal stored in `upstreamConflicts` so you can adopt it with one click whenever you wish.",
      },
    ],
  },
  {
    id: "replacement-rules",
    number: "06",
    title: "Replacement Rules Power Tool",
    summary:
      "Rewrite incoming canonical queries inside Omni's dashboard or CLI using capture variables like x and y.",
    blocks: [
      {
        type: "p",
        text: "Replacement rules let you redirect model traffic globally without changing code in any client application. Rules evaluate top-to-bottom before candidate selection. Single-letter variables (`x`, `y`, `v`) or `$name` placeholders capture the caller's version, effort, or fast toggle and forward them into the target query.",
      },
      {
        type: "code",
        label: "Redirect all Claude Opus > 4.5 calls to Gemini Neon 4",
        text: `# Add a capture-preserving rule
omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"

# Verify how a caller query resolves
omni route resolve "claude/opus/5.5/high/fast"
# Rewritten -> gemini/neon/4/high/fast (effort=high, fast=on preserved)

# List or remove rules
omni route replace list
omni route replace remove <rule-id>`,
      },
    ],
  },
  {
    id: "openrouter-local",
    number: "07",
    title: "OpenRouter & Local Models",
    summary:
      "Large catalogs stay predictable, and local runtimes only execute models that are already installed.",
    blocks: [
      {
        type: "p",
        text: "Plugins like OpenCode and Pi can expose hundreds of OpenRouter endpoints alongside local Ollama or MLX models. Omni normalizes provider-prefixed IDs (`anthropic/claude-opus-5.5`, `google/gemini-4-neon`, `moonshotai/kimi-k3.1-pro`, `deepseek/deepseek-v4.1-flash`, `ollama/qwen3.8-27b`) into the exact same 4-key canonical schema.",
      },
      {
        type: "list",
        items: [
          "OpenRouter models default to the `api` tier so your flat-rate 20x/10x/team/1x subscriptions are always consumed first before any metered OpenRouter request is sent.",
          "Local models (Ollama, MLX, llama.cpp) default to the `local` tier (above `api` by default, below cloud subscriptions—rearrangeable in the dashboard).",
          "Strict no auto-install policy: Omni only considers local models already present in your local runtime's installed model list. Querying `llama/maverick` will NEVER trigger `ollama pull` or download weights behind your back.",
        ],
      },
    ],
  },
  {
    id: "plugins",
    number: "08",
    title: "Plugins & Multi-Account Isolation",
    summary:
      "Plugins are added from the public plugin store with `omni add`; each runs per-account credentials in complete filesystem isolation.",
    blocks: [
      {
        type: "p",
        text: "Omni installs with no plugins. Browse the store at /plugins and run `omni add <plugin>`; no account is needed to browse or add public plugins. Anyone signed in with Silicon Accounts can publish with `omni publish`, as a carbon, as a silicon, or with `--org` for an organization. `--private` limits a plugin to its owner's team and the accounts invited with `omni invite`. The five plugins below are published by Team of Silicons.",
      },
      {
        type: "table",
        headers: ["Plugin", "Families", "Account Isolation"],
        rows: [
          ["claude-code", "claude", "Isolated CLAUDE_CONFIG_DIR per account; supports multiple Max 20x / Team / Pro logins simultaneously."],
          ["codex", "gpt", "Isolated CODEX_HOME per account; supports ChatGPT Pro 20x / Plus 1x / API accounts."],
          ["antigravity", "gemini, claude", "Isolated HOME per account; runs Gemini 4 (Neon, Hydrogen) and Claude via Antigravity workspaces."],
          ["opencode", "all + local", "Isolated XDG config/data/cache per account; bridges OpenRouter, local Ollama/MLX, and direct API keys."],
          ["pi", "all", "Isolated PI_CODING_AGENT_DIR per account; lightweight headless RPC runtime."],
        ],
      },
    ],
  },
  {
    id: "remote-auth",
    number: "09",
    title: "Local & Remote OAuth Integration",
    summary:
      "Authenticate any plugin locally or on a remote server—via CLI paste-back, two-step daemon commands, or an application-hosted localhost callback proxy.",
    blocks: [
      {
        type: "p",
        text: 'All OAuth plugins (claude-code, codex, antigravity, opencode) expose a uniform schema-driven auth flow over `_omni/auth/start` and `_omni/auth/submit`. When a plugin starts browser OAuth, it binds a loopback callback server on the host where Omni runs and returns `AuthStep` with `kind: "oauth"`, `authorize_url`, and `callback: { mode: "local_redirect", redirect_uri, poll_interval_ms, paste_prompt }` (or `paste_code`).',
      },
      {
        type: "table",
        headers: ["Plugin", "OAuth / Login Method", "Callback Mode", "Local vs. Remote Behavior"],
        rows: [
          [
            "claude-code",
            "anthropic/oauth, anthropic/api_key",
            "local_redirect (ephemeral localhost port) or paste_code",
            "Auto-detects localhost redirect when local; replays forwarded redirectUrl or code when remote.",
          ],
          [
            "codex",
            "openai/oauth, openai/device_code, openai/api_key",
            "local_redirect (localhost:1455) or device_code",
            "Auto-detects localhost:1455 when local; replays forwarded redirectUrl when remote (or use device_code).",
          ],
          [
            "antigravity",
            "google/oauth, google/api_key",
            "local_redirect (if loopback) or paste_code",
            "Auto-detects or replays loopback redirectUrl, or submits extracted authorization code.",
          ],
          [
            "opencode",
            "openai/oauth, openai/device_code, API keys, Ollama",
            "local_redirect (localhost:1455), device_code, or form",
            "Auto-detects localhost:1455 when local; replays forwarded redirectUrl when remote (or use device_code).",
          ],
          [
            "pi",
            "API keys & local Ollama",
            "form",
            "Schema-driven form submission works identically locally and remotely.",
          ],
        ],
      },
      {
        type: "list",
        items: [
          "Application localhost proxy for remote servers: Parse `callback.redirect_uri` (e.g. `http://localhost:52952/callback`) and try binding `127.0.0.1:<port>` on the user's local machine. If binding returns `EADDRINUSE`, Omni is running locally and already owns that port—simply poll `_omni/auth/submit` with `{ poll: true }`. If binding succeeds, Omni is remote: catch the browser's `GET /callback?code=...&state=...`, serve a confirmation page, close the temporary listener, and call `_omni/auth/submit` with `{ redirectUrl }`.",
          "Remote CLI without dashboard port forwarding: `omni auth login <account>` concurrently polls for automatic local redirects AND reads stdin so remote SSH/SSM users can paste the browser's `http://localhost:<port>/callback?...` URL or authorization code directly.",
          "Two-step scripted CLI against a remote daemon: Run `omni auth start <account> --json` and `omni auth submit <account> --step <step_id> --url <redirect_url> --json` over SSH or SSM.",
          "Always send `{ cancel: true }` to `_omni/auth/submit` if the user cancels or times out so the remote plugin terminates its child CLI and frees its loopback port.",
        ],
      },
      {
        type: "code",
        label: "Seamless local + remote OAuth in @teamofsilicons/omni-acp",
        text: `import { OmniClient } from "@teamofsilicons/omni-acp"

// Connect to a remote Omni daemon (over SSM/SSH port-forward WebSocket or ssh stdio)
const omni = await OmniClient.connectWebSocket("ws://127.0.0.1:4242/acp")

// Start OAuth for any plugin ("claude-code", "codex", "antigravity", "opencode")
const step = await omni.authStart("claude-work", "anthropic", "oauth")
if (step.kind === "oauth") {
  // Automatically binds a temporary local listener on callback.redirect_uri's port
  // when Omni is remote, forwards redirectUrl via _omni/auth/submit, or falls back
  // to direct polling when Omni is local (EADDRINUSE).
  const done = await omni.completeOAuthStep("claude-work", step, {
    openUrl: (authorizeUrl) => openInSystemBrowser(authorizeUrl),
  })
  console.log("Authenticated:", done.status, done.identity)
}`,
      },
      {
        type: "callout",
        tone: "blue",
        text: "Security: Omni's plugin SDK (`replay_local_redirect`) strictly refuses non-loopback hosts to prevent SSRF, keeps PKCE code_verifier & state inside the remote CLI, and requires an encrypted tunnel (SSM, SSH, Tailscale, or wss://) for remote `_omni/auth/*` RPCs.",
      },
    ],
  },
  {
    id: "typescript-sdk",
    number: "10",
    title: "TypeScript SDK (@teamofsilicons/omni-acp)",
    summary:
      "Drop canonical routing, fallback chains, work categories, and live route resolution into any Node.js or TypeScript app.",
    blocks: [
      {
        type: "code",
        label: "Install and use @teamofsilicons/omni-acp",
        text: `import { OmniClient } from "@teamofsilicons/omni-acp"

const omni = await OmniClient.connectSocket() // ~/.omni/omni.sock
// Or over WebSocket: await OmniClient.connectWebSocket("ws://127.0.0.1:4242/acp")

// Create a session with an ordered canonical fallback chain
const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  models: [
    "claude/opus/>4.5/high/fast",
    "claude/sonnet/latest/high",
    "gemini/neon/4/high",
  ],
})

// Stream responses over standard ACP notifications
for await (const notif of omni.promptStream(sessionId, "Design a minimal pricing table.")) {
  if (notif.update.sessionUpdate === "agent_message_chunk" && notif.update.content?.text) {
    process.stdout.write(notif.update.content.text)
  }
}

// Switch a live session to a work category mid-conversation
await omni.setRoute(sessionId, ["design"])

// Dry-run route resolution or sync upstream work categories programmatically
const resolution = await omni.resolveRoute(["claude/opus/>4.5/high/fast"])
console.log(resolution.selected)

const syncReport = await omni.syncCategories()
console.log(syncReport.revision, syncReport.results)`,
      },
    ],
  },
  {
    id: "wire-protocol",
    number: "11",
    title: "ACP v1 & _omni/* Wire Protocol",
    summary:
      "Standard JSON-RPC 2.0 ACP methods plus _omni/routing/* extensions for dashboards, CLIs, and SDKs.",
    blocks: [
      {
        type: "table",
        headers: ["Method", "Purpose", "Key Params"],
        rows: [
          [
            "session/new",
            "Create a session using a canonical query, category, fallback list, or explicit target.",
            "`cwd`, `_meta.omni.model` (string) and/or `_meta.omni.models` (string[]).",
          ],
          [
            "session/prompt",
            "Send a turn with automatic restart-from-start failover across the session's route chain.",
            "`sessionId`, `prompt` content blocks.",
          ],
          [
            "_omni/routing/get",
            "Fetch the current RoutingConfig (tier order, families, work categories, replacements, conflicts).",
            "`{}`",
          ],
          [
            "_omni/routing/update",
            "Validate and persist an updated RoutingConfig atomically to ~/.omni/routing.json.",
            "`{ config: RoutingConfig }`",
          ],
          [
            "_omni/routing/resolve",
            "Resolve one or more canonical selectors or categories into ranked concrete account/model candidates.",
            "`{ query?: string, selectors?: string[], effort?: string, fastMode?: boolean, advanceRoundRobin?: boolean }`",
          ],
          [
            "_omni/routing/sync",
            "Fetch upstream categories.json and run a 3-way merge against local categories.",
            "`{ url?: string }` (defaults to https://omni.teamofsilicons.com/categories.json)",
          ],
          [
            "_omni/routing/reset_category",
            "Adopt the upstream proposal for a conflicted category or restore its built-in default.",
            "`{ categoryId: string }`",
          ],
          [
            "_omni/auth/methods",
            "List schema-driven auth slots and methods supported by an installed plugin.",
            "`{ pluginId: string }`",
          ],
          [
            "_omni/auth/start",
            "Begin an interactive auth flow (form, OAuth with redirect_uri, or device code).",
            "`{ accountId: string, slot: string, methodId: string }`",
          ],
          [
            "_omni/auth/submit",
            "Submit form values, a forwarded loopback `redirectUrl` / `code`, `{ poll: true }`, or `{ cancel: true }`.",
            "`{ accountId: string, stepId: string, payload: object }`",
          ],
          [
            "_omni/auth/status",
            "Check live authentication status and slot identities for an account.",
            "`{ accountId: string }`",
          ],
        ],
      },
    ],
  },
  {
    id: "cli-reference",
    number: "12",
    title: "CLI & Local Dashboard Reference",
    summary:
      "Inspect canonical catalogs, test routes, manage replacements, and sync categories from your terminal or browser.",
    blocks: [
      {
        type: "code",
        label: "Routing CLI commands",
        text: `# List every discovered model with its canonical 4-key ID & plan tier
omni models

# Show active tier ranking, categories, and replacement rules
omni route show

# Dry-run any canonical query, category, or ordered fallback chain
omni route resolve "claude/opus/>4.5/high/fast" "gemini/neon/4/high"
omni route resolve design

# Inspect and sync Omni-maintained work categories (3-way merge)
omni route categories
omni route sync

# Manage capture-preserving replacement rules
omni route replace list
omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"
omni route replace remove <rule-id>

# Override a specific account's plan tier (20x | 10x | team | 1x | local | api)
omni route tier <account-id> 20x

# Interactive local or remote OAuth login (auto-polls localhost AND accepts pasted redirect URL/code)
omni auth login claude-work

# Non-interactive two-step auth against a running remote daemon (SSH / SSM wrappers)
omni auth start claude-work --slot anthropic --method oauth --json
omni auth submit claude-work --step <step-id> --url "http://localhost:52952/callback?code=...&state=..." --json`,
      },
    ],
  },
]
