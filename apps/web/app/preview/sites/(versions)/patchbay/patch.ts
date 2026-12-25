import { categories } from "../../facts"

export type Agent = { id: string; name: string; work: string; color: string }
export const agents: Agent[] = [
  { id: "code", name: "Code", work: "code", color: "#e2392c" },
  { id: "research", name: "Research", work: "research", color: "#1f9fd0" },
  { id: "writing", name: "Writing", work: "writing", color: "#f0b400" },
  { id: "errands", name: "Errands", work: "economy", color: "#14245f" },
]

// Listed in Omni's default tier order, so the first match is the one it would pick.
export const accounts = [
  { id: "claude-max", name: "Claude Max", tier: "20x", runs: ["claude"] },
  { id: "chatgpt-pro", name: "ChatGPT Pro", tier: "20x", runs: ["gpt"] },
  { id: "gemini-ultra", name: "Gemini Ultra", tier: "20x", runs: ["gemini"] },
  { id: "claude-pro", name: "Claude Pro", tier: "1x", runs: ["claude"] },
  { id: "chatgpt-plus", name: "ChatGPT Plus", tier: "1x", runs: ["gpt"] },
  { id: "ollama", name: "Ollama", tier: "local", runs: ["qwen"] },
  { id: "openrouter", name: "OpenRouter", tier: "api", runs: ["claude", "gpt", "gemini"] },
]
export type Plug = { account: string; model: string }

const spelled: Record<string, string> = { v4: "DeepSeek V4", "k-pro": "Kimi K Pro", "muse-spark-open": "Muse Spark" }
export const title = (name: string) => spelled[name] ?? name[0].toUpperCase() + name.slice(1)
const listed = (agent: Agent) => categories.find(({ id }) => id === agent.work)!.models.map(address => address.split("/"))

// The same model on another account first, then down the list for that kind of work.
export function choose(agent: Agent, limited: string[], current?: string): Plug | null {
  const route = listed(agent)
  const same = route.filter(([, name]) => name === current)
  for (const [family, name] of [...same, ...route]) {
    const account = accounts.find(({ id, runs }) => runs.includes(family) && !limited.includes(id))
    if (account) return { account: account.id, model: name }
  }
  return null
}

// What an agent runs when you pick the account yourself.
export function modelOn(agent: Agent, account: string) {
  const { runs } = accounts.find(({ id }) => id === account)!
  return listed(agent).find(([family]) => runs.includes(family))?.[1] ?? runs[0]
}
