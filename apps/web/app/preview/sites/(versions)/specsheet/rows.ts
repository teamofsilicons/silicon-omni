import { commands, categories, plugins } from "../../facts"

// Who a row matters to. The filter reads these; everything stays on the sheet.
export const readers = [["agents", "My agents"], ["app", "My app"], ["company", "My company"], ["server", "A server"]] as const
type Reader = typeof readers[number][0]

export type Row = {
  name: string; value: string; detail: string; for: Reader[]
  command?: string; link?: readonly [string, string]; note?: 1 | 2 | 3; mono?: boolean
}

export const groups: { id: string; title: string; rows: Row[] }[] = [
  { id: "accounts", title: "Accounts", rows: [
    { name: "What connects", value: "Subscriptions, API keys, local models", detail: "Add as many as you like, including two on the same plugin.", command: commands.create, for: ["agents", "app", "company"] },
    { name: "Order", value: "20x, 10x, team, 1x, local, api", detail: "Subscriptions run before paid API requests. Change the order any time.", command: "omni route show", note: 1, for: ["agents", "app"] },
    { name: "Equal plans", value: "Take turns by session", detail: "A session stays on its account until that account fails or you switch.", for: ["agents"] },
    { name: "At a limit", value: "Next account with the same model", detail: "After that, the fallbacks you chose, read again from the top.", link: ["Set fallbacks", "/power-users#fallback"], for: ["agents", "app"] },
    { name: "Usage", value: "Per account", detail: "Windows and reset times are whatever the provider reports.", command: "omni limits", for: ["agents"] },
  ] },
  { id: "routing", title: "Routing", rows: [
    { name: "Model address", value: "family/name/version/effort", mono: true, detail: "Version takes latest, an exact number or a comparison like >4.5.", link: ["Read an address", "/docs#canonical-addressing"], for: ["agents", "app"] },
    { name: "Family requests", value: "Stay in the family", detail: "Omni changes family only when your list or a kind of work says so.", for: ["agents", "app", "company"] },
    { name: "Kinds of work", value: categories.map(({ label }) => label).join(", "), detail: "Each one is an ordered list of models. The orders are in the table below.", command: commands.resolve, for: ["agents", "app"] },
    { name: "Updated lists", value: "Pulled when you sync", detail: "Lists you edited stay as you left them.", command: "omni route sync", for: ["agents"] },
    { name: "Redirects", value: "Rewrite one address to another", detail: "Effort and fast mode carry over. Your apps don’t change.", command: commands.replace, for: ["agents", "app"] },
    { name: "Preview", value: "Shows the route, calls no model", detail: "Try any request in the browser before you save it.", link: ["Routing workbench", "/routing"], for: ["agents", "app"] },
    { name: "Every other default", value: "In the field guide", detail: "Redirects, forks, pins and remote login, each with its commands.", link: ["Power users", "/power-users"], for: ["agents", "server"] },
  ] },
  { id: "sessions", title: "Sessions", rows: [
    { name: "Change of model", value: "Between any two turns", detail: "The next model gets the conversation and tool results. Private reasoning is left out.", link: ["What carries over", "/power-users#activity"], for: ["agents", "app"] },
    { name: "Fork", value: "Copies the conversation", detail: "Both sessions share the project files unless you give the fork its own folder.", command: commands.fork, for: ["agents"] },
    { name: "Pin", value: "One account, one model", detail: "With no fallbacks listed, the session has nowhere else to go.", command: commands.pin, for: ["company", "app"] },
  ] },
  { id: "plugins", title: "Harnesses and plugins", rows: [
    { name: "At install", value: "No plugins", detail: "You add the ones you use. Public plugins need no sign-in.", command: commands.add, for: ["agents", "server"] },
    { name: "Harnesses", value: plugins.map(({ name }) => name).join(", "), detail: "Omni drives them. It doesn’t replace them or bring an agent of its own.", link: ["Marketplace", "/plugins"], for: ["agents", "app"] },
    { name: "Your own harness", value: "One Python file to edit", detail: "Test it on your machine, then publish it or keep it.", command: commands.init, link: ["Create a plugin", "/power-users#create"], for: ["agents", "company"] },
    { name: "Local models", value: "Only what is already installed", detail: "Omni never downloads weights.", for: ["agents", "server"] },
  ] },
  { id: "connections", title: "Connections", rows: [
    { name: "Protocol", value: "Agent Client Protocol", detail: "An editor starts Omni itself and talks to it over stdio.", command: "omni acp", link: ["Method list", "/docs#wire-protocol"], for: ["app", "agents"] },
    { name: "SDK", value: "TypeScript, Node.js 20 or later", detail: "List models, open sessions, stream replies, change the route.", link: ["SDK guide", "/docs#typescript-sdk"], for: ["app"] },
    { name: "Socket", value: "~/.omni/omni.sock", mono: true, detail: "The SDK connects here by default.", for: ["app", "server"] },
    { name: "WebSocket", value: "ws://127.0.0.1:4242/acp", mono: true, detail: "Same methods as the socket.", for: ["app"] },
    { name: "Dashboard", value: "127.0.0.1:4242", mono: true, detail: "Answers only to its own machine unless you change the address.", command: "omni dashboard", for: ["agents", "company", "server"] },
  ] },
  { id: "storage", title: "Storage", rows: [
    { name: "Location", value: "~/.omni", mono: true, detail: "Set OMNI_HOME to move it.", for: ["company", "server"] },
    { name: "Sessions", value: "~/.omni/sessions/<id>.jsonl", mono: true, detail: "One file each, on the machine that ran it.", for: ["company", "server"] },
    { name: "Credentials", value: "~/.omni/accounts/<id>", mono: true, detail: "One folder per account, kept apart from the others.", for: ["company", "server"] },
    { name: "Permissions", value: "Files 0600, folders 0700", detail: "Only the user running Omni can read them.", note: 2, for: ["company", "server"] },
  ] },
  { id: "company", title: "Company", rows: [
    { name: "Private plugins", value: "Visible to your organization", detail: "Current members and the accounts you invite. Owners and admins publish.", command: commands.publish, note: 3, for: ["company"] },
    { name: "Servers", value: "Sign in with a device code", detail: "Start on the server, approve from a device with a browser.", command: commands.remote, for: ["server", "company"] },
    { name: "Rollout", value: "One machine at a time", detail: "Each keeps its own accounts, plugins and routing.", link: ["Omni for enterprise", "/enterprise"], for: ["company"] },
  ] },
]
