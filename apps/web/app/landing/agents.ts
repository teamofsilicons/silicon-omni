// These examples also ship in the static HTML, independent of marketplace availability.
export const choices = [
  { id: "claude-code", name: "Claude Code", cli: "claude", reply: "I’ll move rounding after the sum and add a test for the missing cent." },
  { id: "codex", name: "Codex", cli: null, reply: "I’ll round the total once in cart.ts and test a three-item cart." },
  { id: "antigravity", name: "Antigravity", cli: "agy", reply: "I’ll add a failing checkout test first, then round only the final total." },
  { id: "opencode", name: "OpenCode", cli: "opencode", reply: "I’ll fix cart.ts and check that splitting a line item leaves the total unchanged." },
  { id: "pi", name: "Pi", cli: "pi", reply: "I’ll sum the unrounded prices, then test that the receipt matches checkout." },
  {
    id: "custom",
    cli: null,
    name: "Any plugin",
    reply: "Find another agent to take this turn.",
  },
] as const
