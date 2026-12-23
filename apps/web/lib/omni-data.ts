export type PlanTier = "20x" | "10x" | "team" | "1x" | "local" | "api"

export const DEFAULT_TIER_ORDER: PlanTier[] = ["20x", "10x", "team", "1x", "local", "api"]

export const TIER_META: Record<PlanTier, { label: string; summary: string }> = {
  "20x": {
    label: "20x plan",
    summary: "Highest-allowance subscriptions (Claude Max 20x, Codex Pro 20x, Gemini Ultra).",
  },
  "10x": {
    label: "10x plan",
    summary: "Mid-tier expanded subscriptions (5x–10x Pro / Max tiers).",
  },
  team: {
    label: "Team plan",
    summary: "Shared team, business, and enterprise workspaces.",
  },
  "1x": {
    label: "1x plan",
    summary: "Standard individual subscriptions (Plus, Pro 1x, standard seats).",
  },
  local: {
    label: "Local weights",
    summary: "Already-installed Ollama / MLX runtimes on your machine. Never auto-installed.",
  },
  api: {
    label: "API requests",
    summary: "Pay-per-token API keys, OpenRouter, and direct metered endpoints.",
  },
}

export interface UpstreamWorkCategory {
  id: string
  label: string
  description: string
  models: string[]
  maintained: boolean
}

export interface UpstreamCategoriesPayload {
  revision: string
  updatedAt: string
  categories: UpstreamWorkCategory[]
}

export const CATEGORIES_REVISION = "2026-12-23.2"
export const CATEGORIES_UPDATED_AT = "2026-12-23T21:00:00Z"

/**
 * Canonical Omni-maintained work-based categories served at:
 *   https://omni.teamofsilicons.com/categories.json
 *
 * Matches `default_work_categories()` in `crates/omni-core/src/routing.rs`.
 * When `omni route sync` runs, Omni performs a 3-way merge against the last
 * synced snapshot — applying upstream improvements cleanly while leaving any
 * local dashboard customizations untouched on conflict.
 */
export const UPSTREAM_CATEGORIES: UpstreamWorkCategory[] = [
  {
    id: "code",
    label: "Code",
    description: "Software engineering, debugging, refactors, and architecture review.",
    models: [
      "gpt/astra/latest/high",
      "claude/opus/latest/max",
      "gemini/neon/latest/xhigh",
      "gpt/sol/latest/high",
      "claude/sonnet/latest/high",
    ],
    maintained: true,
  },
  {
    id: "design",
    label: "Design",
    description: "Visual craft, interfaces, layout systems, and interactive prototypes.",
    models: [
      "gpt/astra/latest/max",
      "claude/opus/latest/max",
      "gemini/neon/latest/high",
      "gpt/terra/latest/xhigh",
      "kimi/k-pro/latest/high",
      "claude/sonnet/latest/high",
    ],
    maintained: true,
  },
  {
    id: "research",
    label: "Research",
    description: "Deep investigation, synthesis, and multi-source evidence verification.",
    models: [
      "gpt/astra/latest/max",
      "claude/fable/latest/max",
      "claude/opus/latest/max",
      "gemini/neon/latest/xhigh",
      "kimi/k-pro/latest/high",
      "deepseek/v4/latest/high",
    ],
    maintained: true,
  },
  {
    id: "writing",
    label: "Writing",
    description: "Long-form prose, editing, product copy, and technical documentation.",
    models: [
      "claude/opus/latest/medium",
      "gpt/terra/latest/medium",
      "claude/sonnet/latest/medium",
      "gemini/neon/latest/medium",
      "gpt/sol/latest/medium",
    ],
    maintained: true,
  },
  {
    id: "general",
    label: "General",
    description: "Balanced everyday assistant for mixed work without max-effort overhead.",
    models: [
      "gpt/astra/latest/medium",
      "gpt/terra/latest/medium",
      "claude/opus/latest/medium",
      "gemini/neon/latest/high",
      "gpt/sol/latest/medium",
      "claude/sonnet/latest/medium",
      "claude/haiku/latest/low",
    ],
    maintained: true,
  },
  {
    id: "fast",
    label: "Fast",
    description: "Low-latency interactive turns using priority fast tiers where supported.",
    models: [
      "gpt/astra/latest/medium/fast",
      "gpt/terra/latest/medium/fast",
      "claude/opus/latest/medium/fast",
      "gemini/neon/latest/high",
      "gpt/sol/latest/medium/fast",
      "claude/sonnet/latest/medium",
      "claude/haiku/latest/low",
    ],
    maintained: true,
  },
  {
    id: "economy",
    label: "Economy",
    description: "Cost-efficient models for routine tasks and high-volume automation.",
    models: [
      "gemini/hydrogen/latest/low",
      "gpt/terra/latest/low",
      "deepseek/v4/latest/low",
      "claude/haiku/latest/low",
      "gpt/luna/latest/low",
    ],
    maintained: true,
  },
  {
    id: "open-weight",
    label: "Open Weight",
    description:
      "Open-weight frontier and local models (uses installed local models without auto-installing).",
    models: [
      "kimi/k-pro/latest/high",
      "deepseek/v4/latest/high",
      "glm/glm/latest/high",
      "qwen/qwen/latest/high",
      "qwen/coder/latest/high",
      "llama/muse-spark-open/latest/medium",
      "llama/maverick/latest/medium",
    ],
    maintained: true,
  },
]

export function getUpstreamCategoriesPayload(): UpstreamCategoriesPayload {
  return {
    revision: CATEGORIES_REVISION,
    updatedAt: CATEGORIES_UPDATED_AT,
    categories: UPSTREAM_CATEGORIES,
  }
}

export interface PluginEntry {
  id: string
  name: string
  families: string[]
  transport: string
  auth: string
  summary: string
}

export const PLUGINS_REGISTRY: PluginEntry[] = [
  {
    id: "claude-code",
    name: "Claude Code",
    families: ["claude"],
    transport: "Native CLI JSON stream + isolated CLAUDE_CONFIG_DIR per account",
    auth: "Claude Max 20x / 10x / Team / Pro 1x OAuth or Anthropic API key",
    summary: "Runs Fable, Opus, Sonnet, and Haiku across multiple isolated Claude accounts with automatic plan-tier detection.",
  },
  {
    id: "codex",
    name: "Codex",
    families: ["gpt"],
    transport: "Codex app-server JSON-RPC + isolated CODEX_HOME per account",
    auth: "ChatGPT Pro 20x / Plus 1x / Team OAuth or OpenAI API key",
    summary: "Drives GPT Astra, Sol, Terra, and Luna models with reasoning effort and fast service tiers.",
  },
  {
    id: "antigravity",
    name: "Antigravity",
    families: ["gemini", "claude"],
    transport: "Antigravity ACP harness + isolated HOME per account",
    auth: "Google AI Ultra / Pro / Workspace OAuth",
    summary: "Provides Gemini 4 (Neon, Hydrogen) and Anthropic models available inside Antigravity workspaces.",
  },
  {
    id: "opencode",
    name: "OpenCode",
    families: ["claude", "gemini", "gpt", "kimi", "deepseek", "glm", "qwen", "llama"],
    transport: "OpenCode ACP server + isolated XDG dirs per account",
    auth: "OpenRouter, local Ollama / MLX, Anthropic, OpenAI, Moonshot, DeepSeek, Z.ai",
    summary: "Broad multi-vendor reach including OpenRouter catalogs and already-installed local weights (never auto-pulled).",
  },
  {
    id: "pi",
    name: "Pi",
    families: ["claude", "gemini", "gpt", "kimi", "deepseek", "glm", "qwen"],
    transport: "Pi headless RPC harness + isolated PI_CODING_AGENT_DIR",
    auth: "Provider subscriptions, OpenRouter, or direct API keys",
    summary: "Lightweight coding agent runtime contributing every model configured on your Pi profiles.",
  },
]

// ---------------------------------------------------------------------------
// Interactive Route Simulator (mirrors crates/omni-core/src/routing.rs)
// ---------------------------------------------------------------------------

export interface SimReplacementRule {
  id: string
  from: string
  to: string
  enabled: boolean
}

export interface SimAccountModel {
  accountId: string
  accountLabel: string
  pluginId: string
  tier: PlanTier
  modelId: string
  family: string
  name: string
  version: string
  efforts: string[]
  supportsFast: boolean
  installed: boolean // for local models: false means not installed -> skipped
  available: boolean
  quotaNote: string
}

export const SAMPLE_FLEET: SimAccountModel[] = [
  {
    accountId: "claude-max-a",
    accountLabel: "Claude Max #1 (personal)",
    pluginId: "claude-code",
    tier: "20x",
    modelId: "claude-fable-5-2",
    family: "claude",
    name: "fable",
    version: "5.2",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "84% weekly remaining",
  },
  {
    accountId: "claude-max-a",
    accountLabel: "Claude Max #1 (personal)",
    pluginId: "claude-code",
    tier: "20x",
    modelId: "claude-opus-5-5",
    family: "claude",
    name: "opus",
    version: "5.5",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "84% weekly remaining",
  },
  {
    accountId: "claude-max-b",
    accountLabel: "Claude Max #2 (studio)",
    pluginId: "claude-code",
    tier: "20x",
    modelId: "claude-opus-5-5",
    family: "claude",
    name: "opus",
    version: "5.5",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "91% weekly remaining",
  },
  {
    accountId: "claude-team-1",
    accountLabel: "Claude Team",
    pluginId: "claude-code",
    tier: "team",
    modelId: "claude-opus-5-5",
    family: "claude",
    name: "opus",
    version: "5.5",
    efforts: ["low", "medium", "high", "max"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "Team pool healthy",
  },
  {
    accountId: "antigravity-ultra",
    accountLabel: "Antigravity Ultra",
    pluginId: "antigravity",
    tier: "20x",
    modelId: "claude-opus-5-5",
    family: "claude",
    name: "opus",
    version: "5.5",
    efforts: ["low", "medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "Included in Ultra",
  },
  {
    accountId: "antigravity-ultra",
    accountLabel: "Antigravity Ultra",
    pluginId: "antigravity",
    tier: "20x",
    modelId: "gemini-4-neon",
    family: "gemini",
    name: "neon",
    version: "4",
    efforts: ["low", "medium", "high", "xhigh"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "96% daily quota",
  },
  {
    accountId: "antigravity-pro",
    accountLabel: "Antigravity Pro",
    pluginId: "antigravity",
    tier: "1x",
    modelId: "gemini-4-neon",
    family: "gemini",
    name: "neon",
    version: "4",
    efforts: ["low", "medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "62% daily quota",
  },
  {
    accountId: "antigravity-ultra",
    accountLabel: "Antigravity Ultra",
    pluginId: "antigravity",
    tier: "20x",
    modelId: "gemini-4-hydrogen",
    family: "gemini",
    name: "hydrogen",
    version: "4",
    efforts: ["low", "medium", "high", "xhigh"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "98% daily quota",
  },
  {
    accountId: "claude-max-a",
    accountLabel: "Claude Max #1 (personal)",
    pluginId: "claude-code",
    tier: "20x",
    modelId: "claude-sonnet-5-5",
    family: "claude",
    name: "sonnet",
    version: "5.5",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "84% weekly remaining",
  },
  {
    accountId: "claude-max-a",
    accountLabel: "Claude Max #1 (personal)",
    pluginId: "claude-code",
    tier: "20x",
    modelId: "claude-haiku-5-5",
    family: "claude",
    name: "haiku",
    version: "5.5",
    efforts: ["low", "medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "84% weekly remaining",
  },
  {
    accountId: "codex-pro",
    accountLabel: "Codex Pro 20x",
    pluginId: "codex",
    tier: "20x",
    modelId: "gpt-6.3-astra",
    family: "gpt",
    name: "astra",
    version: "6.3",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "88% 5h window",
  },
  {
    accountId: "codex-pro",
    accountLabel: "Codex Pro 20x",
    pluginId: "codex",
    tier: "20x",
    modelId: "gpt-6.2-astra",
    family: "gpt",
    name: "astra",
    version: "6.2",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "88% 5h window",
  },
  {
    accountId: "codex-pro",
    accountLabel: "Codex Pro 20x",
    pluginId: "codex",
    tier: "20x",
    modelId: "gpt-6.2-sol",
    family: "gpt",
    name: "sol",
    version: "6.2",
    efforts: ["low", "medium", "high", "xhigh"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "88% 5h window",
  },
  {
    accountId: "codex-pro",
    accountLabel: "Codex Pro 20x",
    pluginId: "codex",
    tier: "20x",
    modelId: "gpt-6.1-terra",
    family: "gpt",
    name: "terra",
    version: "6.1",
    efforts: ["low", "medium", "high", "xhigh"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "88% 5h window",
  },
  {
    accountId: "codex-plus",
    accountLabel: "Codex Plus 1x",
    pluginId: "codex",
    tier: "1x",
    modelId: "gpt-6-luna",
    family: "gpt",
    name: "luna",
    version: "6",
    efforts: ["low", "medium", "high"],
    supportsFast: true,
    installed: true,
    available: true,
    quotaNote: "70% 5h window",
  },
  {
    accountId: "openrouter-main",
    accountLabel: "OpenRouter API",
    pluginId: "opencode",
    tier: "api",
    modelId: "anthropic/claude-opus-5.5",
    family: "claude",
    name: "opus",
    version: "5.5",
    efforts: ["low", "medium", "high", "max"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "Metered fallback",
  },
  {
    accountId: "openrouter-main",
    accountLabel: "OpenRouter API",
    pluginId: "opencode",
    tier: "api",
    modelId: "moonshotai/kimi-k3.1-pro",
    family: "kimi",
    name: "k-pro",
    version: "3.1",
    efforts: ["medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "Metered API",
  },
  {
    accountId: "openrouter-main",
    accountLabel: "OpenRouter API",
    pluginId: "opencode",
    tier: "api",
    modelId: "deepseek/deepseek-v4.1-flash",
    family: "deepseek",
    name: "v4",
    version: "4.1",
    efforts: ["low", "medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "Metered API ($0.15/M)",
  },
  {
    accountId: "openrouter-main",
    accountLabel: "OpenRouter API",
    pluginId: "opencode",
    tier: "api",
    modelId: "z-ai/glm-5.4",
    family: "glm",
    name: "glm",
    version: "5.4",
    efforts: ["medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "Metered API",
  },
  {
    accountId: "ollama-mac",
    accountLabel: "Ollama (local)",
    pluginId: "opencode",
    tier: "local",
    modelId: "ollama/qwen3.8-27b",
    family: "qwen",
    name: "qwen",
    version: "3.8",
    efforts: ["low", "medium", "high"],
    supportsFast: false,
    installed: true,
    available: true,
    quotaNote: "Installed locally (17 GB)",
  },
  {
    accountId: "ollama-mac",
    accountLabel: "Ollama (local)",
    pluginId: "opencode",
    tier: "local",
    modelId: "ollama/llama-4-maverick",
    family: "llama",
    name: "maverick",
    version: "4",
    efforts: ["medium"],
    supportsFast: false,
    installed: false,
    available: false,
    quotaNote: "Not installed — Omni will NOT pull",
  },
]

export interface ParsedQuery {
  raw: string
  family: string
  name: string
  version: string // "latest" | "*" | ">4.5" | ">=4.5" | "<5" | "5.5" | var
  effort: string // "default" | "low" | "medium" | "high" | "xhigh" | "max" | "*" | var
  fast: "default" | "on" | "off" | "any" | string
}

const KNOWN_EFFORTS = new Set(["default", "low", "medium", "high", "xhigh", "max", "none", "minimal", "*"])
const FAST_ON = new Set(["fast", "yes", "true", "on", "1"])
const FAST_OFF = new Set(["no", "false", "off", "0", "standard", "normal"])

export function normalizeFamily(raw: string): string {
  const lower = raw.trim().toLowerCase()
  switch (lower) {
    case "anthropic":
    case "claude":
      return "claude"
    case "google":
    case "gemini":
      return "gemini"
    case "openai":
    case "chatgpt":
    case "gpt":
    case "codex":
      return "gpt"
    case "moonshot":
    case "moonshotai":
    case "kimi":
      return "kimi"
    case "z-ai":
    case "zai":
    case "zhipu":
    case "glm":
      return "glm"
    case "alibaba":
    case "qwen":
      return "qwen"
    case "meta":
    case "meta-llama":
    case "llama":
      return "llama"
    default:
      return lower
  }
}

function isCaptureVar(token: string): boolean {
  const s = token.trim().toLowerCase()
  return (s.length === 1 && s >= "a" && s <= "z") || s.startsWith("$")
}

function isVersionToken(token: string): boolean {
  const s = token.trim().toLowerCase()
  if (s === "latest" || s === "default" || s === "*" || s === "any") return true
  if (/^(>=|<=|>|<|=)?v?\d+(\.\d+)*$/.test(s)) return true
  return false
}

export function parseCanonicalQuery(raw: string): ParsedQuery | { error: string } {
  const trimmed = raw.trim()
  if (!trimmed) return { error: "Query is empty" }

  if (trimmed.includes("/")) {
    const parts = trimmed.split("/").map((p) => p.trim())
    if (parts.length < 1 || parts.length > 5) {
      return { error: `Expected 1–5 slash segments in "${trimmed}"` }
    }
    const family = normalizeFamily(parts[0] || "*")
    const name = (parts[1] || "*").toLowerCase()
    const version = (parts[2] || "latest").toLowerCase()
    const effort = (parts[3] || "default").toLowerCase()
    const fastRaw = (parts[4] || "").toLowerCase()
    let fast: ParsedQuery["fast"] = "default"
    if (!fastRaw || fastRaw === "default") fast = "default"
    else if (FAST_ON.has(fastRaw)) fast = "on"
    else if (FAST_OFF.has(fastRaw)) fast = "off"
    else if (fastRaw === "*" || fastRaw === "any") fast = "any"
    else if (isCaptureVar(fastRaw)) fast = fastRaw
    else return { error: `Invalid fast flag "${parts[4]}"` }

    return { raw: trimmed, family, name, version, effort, fast }
  }

  // Space-delimited form: e.g. "claude opus 5.5 high fast" or "gemini neon 4 medium"
  const rawTokens = trimmed.split(/\s+/)
  // Rejoin spaced comparator like "> 4.5" into ">4.5"
  const tokens: string[] = []
  for (let i = 0; i < rawTokens.length; i++) {
    const t = rawTokens[i]
    if ((t === ">" || t === ">=" || t === "<" || t === "<=") && i + 1 < rawTokens.length) {
      tokens.push(`${t}${rawTokens[i + 1]}`)
      i++
    } else {
      tokens.push(t)
    }
  }

  if (tokens.length === 0) return { error: "Query is empty" }
  const family = normalizeFamily(tokens[0])
  let idx = 1
  let name = "*"
  if (idx < tokens.length && !isVersionToken(tokens[idx]) && !KNOWN_EFFORTS.has(tokens[idx].toLowerCase()) && !FAST_ON.has(tokens[idx].toLowerCase()) && !FAST_OFF.has(tokens[idx].toLowerCase())) {
    name = tokens[idx].toLowerCase()
    idx++
  }

  let version = "latest"
  let effort = "default"
  let fast: ParsedQuery["fast"] = "default"

  for (; idx < tokens.length; idx++) {
    const low = tokens[idx].toLowerCase()
    if (FAST_ON.has(low)) {
      fast = "on"
    } else if (FAST_OFF.has(low)) {
      fast = "off"
    } else if (KNOWN_EFFORTS.has(low)) {
      effort = low
    } else if (isVersionToken(low)) {
      version = low === "default" ? "latest" : low
    } else if (isCaptureVar(low)) {
      if (effort === "default") effort = low
      else fast = low
    } else {
      return { error: `Unrecognized token "${tokens[idx]}" in "${trimmed}"` }
    }
  }

  return { raw: trimmed, family, name, version, effort, fast }
}

function parseVersionNums(v: string): number[] {
  return v
    .replace(/^v/i, "")
    .split(".")
    .map((n) => parseInt(n, 10))
    .filter((n) => !Number.isNaN(n))
}

function compareVersions(a: string, b: string): number {
  const pa = parseVersionNums(a)
  const pb = parseVersionNums(b)
  const len = Math.max(pa.length, pb.length)
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

function versionMatches(constraint: string, candidateVersion: string): boolean {
  const c = constraint.trim().toLowerCase()
  if (c === "latest" || c === "*" || c === "any" || isCaptureVar(c)) return true
  if (c.startsWith(">=")) return compareVersions(candidateVersion, c.slice(2)) >= 0
  if (c.startsWith("<=")) return compareVersions(candidateVersion, c.slice(2)) <= 0
  if (c.startsWith(">")) return compareVersions(candidateVersion, c.slice(1)) > 0
  if (c.startsWith("<")) return compareVersions(candidateVersion, c.slice(1)) < 0
  const exact = c.startsWith("=") ? c.slice(1) : c
  return compareVersions(candidateVersion, exact) === 0
}

function ruleVersionMatchesIncoming(ruleVer: string, incomingVer: string, latestKnown?: string): boolean {
  const r = ruleVer.trim().toLowerCase()
  const inc = incomingVer.trim().toLowerCase()
  if (r === "*" || r === "any" || isCaptureVar(r)) return true
  if (r === "latest") return inc === "latest" || inc === "*"
  const cmpVersion = (target: string) => versionMatches(r, target)
  if (inc === "latest") return latestKnown ? cmpVersion(latestKnown) : false
  if (/^(>=|<=|>|<|=)?v?\d+(\.\d+)*$/.test(inc)) {
    const bare = inc.replace(/^(>=|<=|>|<|=)/, "")
    if (r.startsWith(">") && inc.startsWith(">")) {
      return compareVersions(bare, r.replace(/^>=?/, "")) >= 0
    }
    return cmpVersion(bare)
  }
  return false
}

export interface SimResolutionStep {
  selector: string
  rewrittenTo?: string
  matchedRuleId?: string
  matchedCount: number
  note?: string
}

export interface SimCandidateResult {
  target: string
  accountLabel: string
  pluginId: string
  tier: PlanTier
  canonical: string
  effort: string
  fast: boolean
  quotaNote: string
  viaSelector: string
  rewrittenBy?: string
}

export interface SimRouteResult {
  expandedSelectors: string[]
  categoryUsed?: string
  steps: SimResolutionStep[]
  candidates: SimCandidateResult[]
  selected?: SimCandidateResult
  skippedUninstalledLocal: string[]
  error?: string
}

export function simulateRoute(opts: {
  selectors: string[]
  tierOrder: PlanTier[]
  replacements: SimReplacementRule[]
  categories: UpstreamWorkCategory[]
  sessionIndex: number
  failedTargets?: string[]
  fleet?: SimAccountModel[]
}): SimRouteResult {
  const fleet = opts.fleet ?? SAMPLE_FLEET
  const failed = new Set(opts.failedTargets ?? [])
  const catMap = new Map(opts.categories.map((c) => [c.id.toLowerCase(), c]))

  // 1. Expand work categories
  let categoryUsed: string | undefined
  const expanded: string[] = []
  for (const raw of opts.selectors) {
    const trimmed = raw.trim()
    if (!trimmed) continue
    const cat = catMap.get(trimmed.toLowerCase())
    if (cat) {
      categoryUsed = cat.id
      expanded.push(...cat.models)
    } else {
      expanded.push(trimmed)
    }
  }

  if (expanded.length === 0) {
    return {
      expandedSelectors: [],
      steps: [],
      candidates: [],
      skippedUninstalledLocal: [],
      error: "Enter at least one canonical query or work category.",
    }
  }

  const tierRank = new Map<PlanTier, number>(opts.tierOrder.map((t, i) => [t, i]))
  const steps: SimResolutionStep[] = []
  const candidates: SimCandidateResult[] = []
  const seenTargets = new Set<string>()
  const skippedUninstalledLocal: string[] = []

  for (const selector of expanded) {
    const parsed = parseCanonicalQuery(selector)
    if ("error" in parsed) {
      steps.push({ selector, matchedCount: 0, note: parsed.error })
      continue
    }

    // Apply first matching replacement rule (with x/y capture substitution)
    let activeQuery = parsed
    let rewrittenBy: string | undefined
    let rewrittenTo: string | undefined

    // Determine latest known version for this family/name so `latest` triggers `>4.5` rules
    const matchingVersions = fleet
      .filter(
        (m) =>
          m.available &&
          m.installed &&
          (parsed.family === "*" || m.family === parsed.family) &&
          (parsed.name === "*" || m.name === parsed.name)
      )
      .map((m) => m.version)
      .sort((a, b) => compareVersions(b, a))
    const latestKnown = matchingVersions[0]

    for (const rule of opts.replacements) {
      if (!rule.enabled) continue
      const fromP = parseCanonicalQuery(rule.from)
      const toP = parseCanonicalQuery(rule.to)
      if ("error" in fromP || "error" in toP) continue

      const famOk = fromP.family === "*" || fromP.family === parsed.family
      const nameOk = fromP.name === "*" || fromP.name === parsed.name
      const verOk = ruleVersionMatchesIncoming(fromP.version, parsed.version, latestKnown)
      const effOk =
        fromP.effort === "*" ||
        isCaptureVar(fromP.effort) ||
        fromP.effort === parsed.effort ||
        (fromP.effort === "default" && (parsed.effort === "default" || parsed.effort === "medium"))
      const fastOk =
        fromP.fast === "any" ||
        isCaptureVar(fromP.fast) ||
        fromP.fast === parsed.fast ||
        (fromP.fast === "default" && (parsed.fast === "default" || parsed.fast === "off"))

      if (famOk && nameOk && verOk && effOk && fastOk) {
        const captures: Record<string, string> = {}
        if (isCaptureVar(fromP.version)) captures[fromP.version] = parsed.version
        if (isCaptureVar(fromP.effort)) captures[fromP.effort] = parsed.effort
        if (isCaptureVar(fromP.fast)) captures[fromP.fast] = parsed.fast

        activeQuery = {
          raw: rule.to,
          family: toP.family === "*" ? parsed.family : toP.family,
          name: toP.name === "*" ? parsed.name : toP.name,
          version: captures[toP.version] ?? toP.version,
          effort: captures[toP.effort] ?? toP.effort,
          fast: captures[toP.fast] ?? toP.fast,
        }
        rewrittenBy = rule.id
        rewrittenTo = `${activeQuery.family}/${activeQuery.name}/${activeQuery.version}/${activeQuery.effort}${activeQuery.fast === "on" ? "/fast" : ""}`
        break
      }
    }

    // Match fleet
    const matchedModels: SimAccountModel[] = []
    for (const m of fleet) {
      if (activeQuery.family !== "*" && m.family !== activeQuery.family) continue
      if (activeQuery.name !== "*" && m.name !== activeQuery.name) continue
      if (!versionMatches(activeQuery.version, m.version)) continue
      if (!m.installed) {
        skippedUninstalledLocal.push(`${m.accountId}/${m.modelId}`)
        continue
      }
      if (!m.available) continue
      matchedModels.push(m)
    }

    // If constraint is `latest`, keep only the highest version per (family, name)
    let filtered = matchedModels
    if (activeQuery.version === "latest" && matchedModels.length > 0) {
      const maxByKey = new Map<string, string>()
      for (const m of matchedModels) {
        const key = `${m.family}/${m.name}`
        const cur = maxByKey.get(key)
        if (!cur || compareVersions(m.version, cur) > 0) {
          maxByKey.set(key, m.version)
        }
      }
      filtered = matchedModels.filter((m) => compareVersions(m.version, maxByKey.get(`${m.family}/${m.name}`)!) === 0)
    }

    // Group by tier rank, sort versions descending within tier, and round-robin equal-tier accounts by sessionIndex
    const byTier = new Map<number, SimAccountModel[]>()
    for (const m of filtered) {
      const rank = tierRank.get(m.tier) ?? 999
      const list = byTier.get(rank) ?? []
      list.push(m)
      byTier.set(rank, list)
    }

    const sortedRanks = Array.from(byTier.keys()).sort((a, b) => a - b)
    const ordered: SimAccountModel[] = []
    const requestedEffort = activeQuery.effort === "default" ? "medium" : activeQuery.effort
    const effortPenalty = (m: SimAccountModel) => Number(!m.efforts.includes(requestedEffort))
    for (const rank of sortedRanks) {
      const group = byTier.get(rank)!
      const compareMatch = (a: SimAccountModel, b: SimAccountModel) =>
        compareVersions(b.version, a.version) || effortPenalty(a) - effortPenalty(b)
      group.sort((a, b) => compareMatch(a, b) || a.accountId.localeCompare(b.accountId))
      for (let start = 0; start < group.length; ) {
        let end = start + 1
        while (end < group.length && compareMatch(group[start], group[end]) === 0) end++
        const split = start + (opts.sessionIndex % (end - start))
        ordered.push(...group.slice(split, end), ...group.slice(start, split))
        start = end
      }
    }

    let added = 0
    for (const m of ordered) {
      const target = `${m.accountId}/${m.modelId}`
      if (failed.has(target) || seenTargets.has(target)) continue
      seenTargets.add(target)

      const resolvedEffort = m.efforts.includes(requestedEffort)
        ? requestedEffort
        : m.efforts.includes("medium")
          ? "medium"
          : m.efforts[m.efforts.length - 1] ?? "medium"
      const resolvedFast = activeQuery.fast === "on" && m.supportsFast

      candidates.push({
        target,
        accountLabel: m.accountLabel,
        pluginId: m.pluginId,
        tier: m.tier,
        canonical: `${m.family}/${m.name}/${m.version}/${resolvedEffort}${resolvedFast ? "/fast" : ""}`,
        effort: resolvedEffort,
        fast: resolvedFast,
        quotaNote: m.quotaNote,
        viaSelector: selector,
        rewrittenBy,
      })
      added++
    }

    steps.push({
      selector,
      rewrittenTo,
      matchedRuleId: rewrittenBy,
      matchedCount: added,
      note:
        added === 0
          ? skippedUninstalledLocal.length > 0
            ? "Skipped uninstalled local weights (never auto-installed)"
            : "No healthy accounts matched"
          : undefined,
    })
  }

  return {
    expandedSelectors: expanded,
    categoryUsed,
    steps,
    candidates,
    selected: candidates[0],
    skippedUninstalledLocal: Array.from(new Set(skippedUninstalledLocal)),
    error:
      candidates.length === 0
        ? "No configured, healthy model matched this route chain (and Omni never silently falls back outside your list)."
        : undefined,
  }
}
