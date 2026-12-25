import { categories } from "../../facts"
import { DEFAULT_TIER_ORDER, PLUGINS_REGISTRY, type PlanTier } from "@/lib/omni-data"

const reach = (plugin: string) => PLUGINS_REGISTRY.find(({ id }) => id === plugin)!.families
export type Source = { id: string; name: string; tier: PlanTier; plugin: string; families: string[]; logo?: string; login?: string }

// Each plan lists the family it is sold for. A real account can report more.
export const sources: Source[] = [
  { id: "claude-max", name: "Claude Max", tier: "20x", plugin: "claude-code", families: ["claude"], logo: "claude" },
  { id: "claude-max-2", name: "A second Claude Max", tier: "20x", plugin: "claude-code", families: ["claude"], logo: "claude" },
  { id: "claude-pro", name: "Claude Pro", tier: "1x", plugin: "claude-code", families: ["claude"], logo: "claude" },
  { id: "chatgpt-pro", name: "ChatGPT Pro", tier: "20x", plugin: "codex", families: ["gpt"], logo: "chatgpt" },
  { id: "chatgpt-plus", name: "ChatGPT Plus", tier: "1x", plugin: "codex", families: ["gpt"], logo: "chatgpt" },
  { id: "google-ultra", name: "Google AI Ultra", tier: "20x", plugin: "antigravity", families: ["gemini"], logo: "gemini" },
  { id: "anthropic-key", name: "Anthropic API key", tier: "api", plugin: "claude-code", families: ["claude"], logo: "claude", login: "anthropic/api_key" },
  { id: "openrouter", name: "OpenRouter key", tier: "api", plugin: "opencode", families: reach("opencode"), login: "openrouter/api_key" },
  { id: "local", name: "Ollama models", tier: "local", plugin: "opencode", families: ["qwen", "llama"], login: "ollama/local" },
]

export type Place = "computer" | "server" | "company"
export type Choice = { have: string[]; work: string; harness: string; place: Place; out: string[] }
export type Step = { model: string; family: string; effort: string; accounts: Source[] }

export function chosen({ have, harness }: Choice) {
  return sources.filter(({ id }) => have.includes(id))
    .map(source => source.id === "openrouter" ? { ...source, plugin: harness, families: reach(harness) } : source)
}

// The category's list in order. Within a model, accounts follow the default tier order.
export function route(choice: Choice): Step[] {
  const accounts = chosen(choice)
  return categories.find(({ id }) => id === choice.work)!.models.map(address => {
    const [family, name, , effort] = address.split("/")
    return { family, effort, model: name.split("-").map(word => word === "glm" ? "GLM" : word[0].toUpperCase() + word.slice(1)).join(" "),
      accounts: accounts.filter(({ families }) => families.includes(family))
        .sort((a, b) => DEFAULT_TIER_ORDER.indexOf(a.tier) - DEFAULT_TIER_ORDER.indexOf(b.tier)) }
  })
}

// Every model and account pair Omni would try, best first. Equal tiers share a stop.
export function stops(choice: Choice) {
  return route(choice).flatMap((step, at) => {
    const free = step.accounts.filter(({ id }) => !choice.out.includes(id))
    return DEFAULT_TIER_ORDER.map(tier => ({ ...step, at, accounts: free.filter(account => account.tier === tier) })).filter(({ accounts }) => accounts.length)
  })
}

export function commands(choice: Choice) {
  const accounts = chosen(choice)
  return {
    plugins: [...new Set(accounts.map(({ plugin }) => plugin))].map(plugin => "omni add " + plugin),
    accounts: accounts.flatMap(({ id, plugin, login }) => {
      // Slot and method ids come from each plugin's auth_methods. Without them the CLI shows a numbered list.
      const [slot, method] = (login ?? (choice.place !== "computer" && plugin === "codex" ? "openai/device_code" : "")).split("/")
      return [`omni account create ${id} --plugin ${plugin}`, `omni auth login ${id}` + (method ? ` --slot ${slot} --method ${method}` : "")]
    }),
    check: ["omni daemon", "omni route resolve " + choice.work],
  }
}
