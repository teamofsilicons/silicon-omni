export const models = [
  { name: "Claude", via: "Claude Code", ink: "#f26537" },
  { name: "GPT", via: "Codex", ink: "#2167fd" },
  { name: "Gemini", via: "Antigravity", ink: "#008869" },
] as const

export function Title() {
  return <h1><span>One Silicon.</span>{" "}<em>Many models.</em></h1>
}
