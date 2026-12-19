export { repository, installer } from "@/lib/omni-setup"
export const agentRequest = "Help me connect my agent to Silicon Omni. Read https://omni.teamofsilicons.com/#get-started and https://omni.teamofsilicons.com/power-users#integrations. Check what’s installed. Ask which harness and accounts I want to use. Confirm the plugin, publisher and any changes with me first. I’ll sign in myself. Show me the route before making a model call."

export const plugins = [
  { id: "claude-code", name: "Claude Code", cli: "claude" },
  { id: "codex", name: "Codex", cli: null },
  { id: "antigravity", name: "Antigravity", cli: "agy" },
  { id: "opencode", name: "OpenCode", cli: "opencode" },
  { id: "pi", name: "Pi", cli: "pi" },
] as const
export type Plugin = typeof plugins[number]
