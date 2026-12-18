// The example is local to the landing page. It never makes a model request.
export const choices = [
  {
    id: "claude-code", name: "Claude Code", cli: "claude",
    finding: "The cart rounds each price before it adds them up.",
    reply: "I’ll add the prices first and round the total once.",
  },
  {
    id: "codex", name: "Codex", cli: null,
    finding: "Rounding each item adds a cent to this order.",
    reply: "I’ll move rounding to the end and test this order.",
  },
  {
    id: "antigravity", name: "Antigravity", cli: "agy",
    finding: "Each item gets rounded up. That’s where the extra cent comes from.",
    reply: "I’ll write a test for that extra cent, then fix the rounding.",
  },
  {
    id: "opencode", name: "OpenCode", cli: "opencode",
    finding: "The cart rounds each item. That adds an extra cent.",
    reply: "I’ll keep the full prices until checkout and test the total.",
  },
  {
    id: "pi", name: "Pi", cli: "pi",
    finding: "The receipt is off by a cent because the cart rounds too early.",
    reply: "I’ll round only the final sum and check the receipt.",
  },
  { id: "custom", name: "Any plugin", cli: null },
] as const

export type AgentId = typeof choices[number]["id"]
