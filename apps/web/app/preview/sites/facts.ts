import { repository } from "@/app/landing/product"
export { plugins } from "@/app/landing/product"
export { UPSTREAM_CATEGORIES as categories } from "@/lib/omni-data"

// Every command and link here was checked against the CLI, the guides or the docs.
export const commands = {
  add: "omni add codex",
  create: "omni account create work --plugin codex",
  login: "omni auth login work",
  resolve: "omni route resolve code",
  pin: 'omni route resolve "work/gpt-6.3-astra"',
  replace: 'omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"',
  fork: "omni session fork checkout --new-id checkout-alt",
  remote: "omni auth login devbox --slot openai --method device_code",
  init: "omni init my-plugin",
  publish: "omni publish ./team-tool --org my-team --private",
} as const

export const sitemap = [
  { title: "Product", links: [["Marketplace", "/plugins"], ["Routing workbench", "/routing"], ["Enterprise", "/enterprise"], ["Power users", "/power-users"]] },
  { title: "Guides", links: [["Set fallbacks", "/power-users#fallback"], ["Pin an account", "/power-users#pin"], ["Remote login", "/power-users#remote-login"], ["Create a plugin", "/power-users#create"]] },
  { title: "Developers", links: [["Docs", "/docs"], ["Plugin docs", "/docs/plugins"], ["TypeScript SDK", repository + "/tree/main/sdk/ts"], ["GitHub", repository]] },
] as const
