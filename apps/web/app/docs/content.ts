import { installer, sdkCheckout, sdkInstall } from "@/lib/omni-setup"
import { UPSTREAM_CATEGORIES } from "@/lib/omni-data"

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
    title: "Quick start",
    summary:
      "Connect your agent to Omni, choose a harness and sign in with a supported subscription.",
    blocks: [
      {
        type: "p",
        text: "Silicon Omni runs as a single local daemon speaking Agent Client Protocol (ACP) over Unix Socket (~/.omni/omni.sock), WebSocket (ws://127.0.0.1:4242/acp), and stdio (omni acp). Plugins use separate account settings. Omni manages the model catalog, routing, usage reports and conversation transcripts.",
      },
      {
        type: "code",
        label: "Install Silicon Omni on macOS or Linux",
        text: installer,
      },
      {
        type: "p",
        text: "A fresh install has no plugins. Browse with `omni search` or `omni search --json`. Check the publisher and prerequisites before installing. Pick one plugin such as `claude-code`, `codex`, `antigravity`, `opencode` or `pi`. The example uses Codex and an unused account name, `work`.",
      },
      {
        type: "code",
        label: "For example, set up Codex",
        text: `omni add codex
omni plugin list
omni account create work --plugin codex
omni auth methods codex`,
      },
      {
        type: "code",
        label: "Sign in to the provider yourself",
        text: "omni auth login work",
      },
      {
        type: "code",
        label: "Check available models and leave the daemon running",
        text: `omni models work
omni daemon`,
      },
      {
        type: "p",
        text: "Connect an ACP client with the command `omni acp` or use the TypeScript SDK. Check your route with `omni route resolve code`. Open http://127.0.0.1:4242 on this computer or run omni dashboard in another terminal. You can also use omni service install for a background user service instead of a foreground daemon.",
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
    title: "Model addresses",
    summary:
      "Predictable model selectors across every plugin: family, name, version, effort, and an optional fast toggle.",
    blocks: [
      {
        type: "p",
        text: "Omni classifies models reported by your installed plugins into four canonical keys plus a fast toggle. Applications may pass queries in slash-delimited or space-delimited form.",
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
gpt/astra/6.3/max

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
    title: "Families and account tiers",
    summary:
      "Span every plugin offering a family, rank subscriptions 20x > 10x > team > 1x > local > api, and round-robin equals per new session.",
    blocks: [
      {
        type: "p",
        text: "Requesting a family such as claude or claude/opus searches your connected plugins for accounts that currently offer Claude models. By default, a family query never silently falls back to a different model family.",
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
          "Equal-tier round-robin: If you have two 20x Claude accounts, session 1 gets Account A, session 2 gets Account B, session 3 gets Account A. Within a single session, Omni stays with the chosen account until it fails, you switch, or an auto switching setting moves it.",
          "Automatic tier detection + dashboard overrides: Plugins report plan tiers directly (e.g. Claude's rate_limit_tier -> 20x/10x/5x), and you can override any account's tier or rearrange the tier order per family in the dashboard or via `omni route tier`.",
          "No surprise cross-model fallback: If no healthy account can satisfy `claude/opus/>4.5`, Omni returns an actionable resolution error unless you supplied a fallback list or work category.",
        ],
      },
    ],
  },
  {
    id: "auto-switching",
    number: "04",
    title: "Auto switching",
    summary:
      "Choose how Omni picks between accounts and when it moves to another one, or write your own rules.",
    blocks: [
      {
        type: "p",
        text: "Round robin is the default. To change it, open Routing in the dashboard and click another algorithm under Auto switching, or run `omni route switch use <id>`. One choice covers all models, and any model family can have its own.",
      },
      {
        type: "table",
        headers: ["Algorithm", "ID", "What it does"],
        rows: [
          ["Round robin", "round_robin", "Accounts take turns, one per new session."],
          ["Most quota left", "most_left", "Starts on the account that has used the least. Accounts that report no usage come last."],
          ["One at a time", "drain_first", "Stays on one account until 90% is used, then moves to the next."],
          ["Resets soonest", "reset_soonest", "Uses the quota that resets first, before it is lost."],
          ["Weighted", "weighted", "Gives each account the share of new sessions you choose. A weight of 0 keeps it as a backup."],
          ["Least busy", "least_busy", "Starts on the account running the fewest turns."],
        ],
      },
      {
        type: "p",
        text: "Each algorithm has settings. You can choose the percentage used at which to leave an account, which limit counts (the fullest one, the 5-hour one, the weekly one) and whether to mix plan tiers. Without a switch point, Omni leaves an account when it runs out.",
      },
      {
        type: "code",
        label: "Settings, custom algorithms and rules",
        text: `# Leave each account at 80% of its weekly limit
omni route switch set drain_first --at 80 --window 7d --order claude-1,claude-2

# Three sessions on claude-1 for every one on claude-2
omni route switch set weighted --weight claude-1=3 --weight claude-2=1

# Your own algorithm: when claude-1 has used 20%, continue on codex-2
omni route switch create my_plan --label "Claude first, then Codex"
omni route switch rule my_plan --when claude-1 --at 20 --to codex-2
omni route switch use my_plan

# See where a request would go now, and why
omni route resolve claude/opus`,
      },
      {
        type: "list",
        items: [
          "Percentages are the part already used, not the part left. A provider that reports no usage never reaches a percentage, but a rule still applies when it refuses a request for its limit.",
          "A rule can point to an account, an exact `<account>/<model>`, a model query such as `gpt/astra` or a work category. For an account alone, Omni keeps the same model if that account has it and otherwise uses the account's first model.",
          "Rules come before the algorithm. When several match, the highest percentage wins. Rules can follow each other. A rule is ignored while its destination is used up or missing, and rules that point back at each other leave the session where it is.",
          "Running sessions are checked before each message. They move with their history and stay on the new account. An account that just refused a session is not tried again by a rule for five minutes. A rule also moves sessions that asked for an exact account, so turn it off if you want to go back.",
        ],
      },
    ],
  },
  {
    id: "fallback-lists",
    number: "05",
    title: "Ordered fallbacks",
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
    number: "06",
    title: "Work categories",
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
        rows: UPSTREAM_CATEGORIES.map(({ id, description, models }) => [
          id,
          description,
          models.join(" -> "),
        ]),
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
    number: "07",
    title: "Replacement rules",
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
    number: "08",
    title: "OpenRouter and local models",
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
          "OpenRouter models default to the `api` tier. For a family query, Omni ranks matching subscription accounts ahead of API accounts by default. Check your routing rules and any pinned targets before sending a request.",
          "Local models (Ollama, MLX, llama.cpp) default to the `local` tier (above `api` by default, below cloud subscriptions—rearrangeable in the dashboard).",
          "Strict no auto-install policy: Omni only considers local models already present in your local runtime's installed model list. Querying `llama/maverick` will NEVER trigger `ollama pull` or download weights behind your back.",
        ],
      },
    ],
  },
  {
    id: "plugins",
    number: "09",
    title: "Plugins and accounts",
    summary:
      "Install plugins with `omni add`. Omni keeps separate settings for each account. Plugins run with your permissions, so check who published them before installing.",
    blocks: [
      {
        type: "p",
        text: "Omni installs with no plugins. Browse /plugins or search from your terminal with `omni search [query]`. Run `omni add <plugin>` without signing in for public plugins. Start a new integration with `omni init my-plugin` and edit `integration.py`. Anyone signed in with Silicon Accounts can publish with `omni publish`, as a Carbon or Silicon. Organization admins can publish with `--org`. `--private` limits a plugin to its owner's team and the accounts invited with `omni invite`. Follow an organization name to browse its plugins. Earlier repository releases keep their original attribution.",
      },
      {
        type: "table",
        headers: ["Plugin", "Families", "Account Isolation"],
        rows: [
          ["claude-code", "claude", "Isolated CLAUDE_CONFIG_DIR per account; supports multiple Max 20x / Team / Pro logins simultaneously."],
          ["codex", "gpt", "Each ChatGPT Pro, Plus, or API account has an isolated CODEX_HOME. Omni lists models from its Codex app server, including entries hidden from the Codex picker."],
          ["antigravity", "gemini, claude", "Isolated HOME per account; runs Gemini 4 (Neon, Hydrogen) and Claude via Antigravity workspaces."],
          ["opencode", "Depends on configured providers", "Isolated XDG config/data/cache per account; bridges OpenRouter, local Ollama/MLX, and direct API keys."],
          ["pi", "Depends on configured providers", "Isolated PI_CODING_AGENT_DIR per account; lightweight headless RPC runtime."],
        ],
      },
    ],
  },
  {
    id: "remote-auth",
    number: "10",
    title: "Remote login",
    summary:
      "Connect a provider on a machine without a browser. Run the CLI on that machine over SSH or SSM and use a browser on your trusted device. You can leave the dashboard on loopback.",
    blocks: [
      {
        type: "p",
        text: "Check the plugin ID with `omni plugin list` and your account name with `omni account list`. This example uses a Codex account named `devbox`. For a new setup, run `omni add codex` and `omni account create devbox --plugin codex` with an unused name.",
      },
      {
        type: "code",
        label: "On the server, inspect sign-in methods and start device login",
        text: `omni auth methods codex
omni auth login devbox --slot openai --method device_code`,
      },
      {
        type: "p",
        text: "Keep the terminal open. On your other device, verify the provider’s address, enter the one-time code on that page and approve your own request. Omni checks automatically. Ctrl+C cancels the wait. After approval, run `omni auth status devbox` and `omni models devbox` on the server.",
      },
      {
        type: "table",
        headers: ["Plugin ID", "Example methods", "From another device"],
        rows: [
          ["claude-code", "anthropic/oauth, anthropic/api_key", "On the same computer the browser can redirect automatically. Otherwise paste the final redirect URL or authorization code into the waiting Omni prompt, even if the browser can’t load localhost."],
          ["codex", "openai/device_code, openai/oauth, openai/api_key", "Use device login above or follow the browser callback instructions for OAuth."],
          ["antigravity", "google/oauth, google/api_key", "For Google sign-in, open the link and paste the resulting authorization code into the Omni prompt for agy."],
          ["opencode", "openai/device_code, openai/oauth, provider API keys", "For an OpenAI subscription use the same device flow with your OpenCode account name. Other providers have their own methods."],
          ["pi", "openrouter/api_key and other provider keys", "Enter your key at the secret prompt. This plugin has no browser or device-code flow."],
        ],
      },
      {
        type: "callout",
        tone: "blue",
        text: "Use `omni auth login` with an account name to pick a method interactively. Only return a code or redirect URL to the provider page or waiting login prompt that requested it. Keep secrets out of command arguments, chat, logs and screenshots. The separate `omni login` command signs in to the marketplace.",
      },
      {
        type: "p",
        text: "For applications, use OmniClient.authMethods(pluginId), then authStart(accountId, slot, methodId) over a trusted connection. Branch on the step kind. A form, browser redirect, paste prompt and device code require different handling. Use authSubmit to poll or respond, and send { cancel: true } if the user cancels.",
      },
      {
        type: "code",
        label: "Inspect methods in a connected TypeScript client",
        text: `const methods = await omni.authMethods("codex")
const supportsDeviceLogin = methods.some(
  m => m.slot === "openai" && m.methodId === "device_code"
)`,
      },
    ],
  },
  {
    id: "typescript-sdk",
    number: "11",
    title: "TypeScript SDK",
    summary:
      "Power a Node.js agent or app with Omni. Let it request a model by name or task, stream replies and change models between turns.",
    blocks: [
      {
        type: "p",
        text: "Use Node.js 20 or later. Run these commands in your project with Git and npm installed. The first step places a copy of the SDK next to your project. If you already have a copy, skip the clone and adjust the paths. Keep the generated .tgz file with your project.",
      },
      { type: "code", label: "Get the SDK source", text: sdkCheckout },
      { type: "code", label: "Build and install the SDK", text: sdkInstall },
      {
        type: "code",
        label: "Use @teamofsilicons/omni-acp",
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
    number: "12",
    title: "ACP reference",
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
            "Fetch the current RoutingConfig (tier order, families, switching algorithms, work categories, replacements, conflicts).",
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
    number: "13",
    title: "CLI and dashboard",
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

# Choose and configure how Omni switches between accounts
omni route switch list
omni route switch use most_left
omni route switch use drain_first --family gpt

# Override a specific account's plan tier (20x | 10x | team | 1x | local | api)
omni route tier <account-id> 20x

# Inspect an installed plugin, then authenticate one of its accounts
omni auth methods claude-code
omni auth login claude-work
omni auth status claude-work`,
      },
    ],
  },
]
