import type { ReactNode } from "react"
import { categories, commands, plugins } from "../../facts"

export const paths = [
  { id: "agents", phrase: "my own agents", order: ["accounts", "models", "work", "harness", "app", "company"],
    commands: [["Add a harness", "omni add claude-code"], ["Name an account", "omni account create work --plugin claude-code"], ["Sign in", commands.login], ["See where code would go", commands.resolve]],
    next: ["Connect your first agent", "#get-started"] },
  { id: "app", phrase: "an app for others", order: ["app", "accounts", "work", "models", "harness", "company"],
    commands: [["Add a harness", commands.add], ["Name an account", commands.create], ["Sign in", commands.login], ["Leave Omni running for the app", "omni daemon"]],
    next: ["Connect your app", "/power-users#integrations"] },
  { id: "team", phrase: "a team", order: ["company", "harness", "accounts", "work", "models", "app"],
    commands: [["Sign in on a server", commands.remote], ["See what the account can run", "omni models work"], ["Check a pinned account", commands.pin], ["Publish for your organization", commands.publish]],
    next: ["Read Omni for enterprise", "/enterprise"] },
  { id: "harness", phrase: "a custom harness", order: ["harness", "app", "models", "accounts", "work", "company"],
    commands: [["Start a plugin", commands.init], ["Test it", "./my-plugin/omni-plugin --test"], ["Install it", "omni plugin install ./my-plugin"], ["Share it", "omni publish ./my-plugin"]],
    next: ["Build your plugin", "/docs/plugins"] },
] as const
export type PathId = typeof paths[number]["id"]
export type ColumnId = typeof paths[number]["order"][number]

const name = (address: string) => { const n = address.split("/")[1]; return n[0].toUpperCase() + n.slice(1) }
const kinds = ["code", "design", "research", "writing"].map(id => categories.find(c => c.id === id)!)

type Column = { label: string; title: string; body: Partial<Record<PathId, string>> & { any: string }; link: [string, string]; demo: ReactNode }

export const columns: Record<ColumnId, Column> = {
  accounts: {
    label: "Accounts", title: "The next account takes over",
    body: {
      any: "When one reaches its limit, Omni finds another that runs the same model. After that it follows your fallbacks.",
      app: "People can work on subscriptions they already have. Keep each person’s account separate and pin their session to it.",
      team: "Pin a session to a company account. With no fallbacks listed, it has nowhere else to go.",
    },
    link: ["Set your fallbacks", "/power-users#fallback"],
    demo: <ol className="queue" aria-label="Example order">
      <li className="out"><b>Claude Max</b><span>At its limit</span></li><li className="on"><b>Claude Pro</b><span>Working now</span></li>
      <li><b>ChatGPT Pro</b><span>Your fallback</span></li><li><b>Local model</b><span>Your last resort</span></li>
    </ol>,
  },
  models: {
    label: "Models", title: "Change models between turns",
    body: { any: "The next model gets the conversation so far. Fork the session to try two directions." },
    link: ["See what carries over", "/power-users#activity"],
    demo: <ol className="turns" aria-label="Example session"><li><b>Opus</b> plans the change</li><li><b>Astra</b> writes it</li><li><b>Opus</b> reviews it</li></ol>,
  },
  work: {
    label: "Kinds of work", title: "Ask for the work",
    body: { any: "Name a category instead of a model. Omni goes down its list until an account can run one." },
    link: ["Try the routing workbench", "/routing"],
    demo: <dl className="kinds">{kinds.map(({ id, label, models }) => <div key={id}><dt>{label}</dt><dd>{models.slice(0, 3).map(name).join(", ")}</dd></div>)}</dl>,
  },
  harness: {
    label: "Harnesses", title: "Any harness, through a plugin",
    body: {
      any: "Omni installs with none, so you add only what you use.",
      team: "Publish a plugin that only your organization can see. Owners and admins decide what goes out.",
      harness: "Your harness needs one small plugin that lists its models and answers a prompt. Omni takes care of accounts, sessions and routing.",
    },
    link: ["Browse the marketplace", "/plugins"],
    demo: <ul className="plugs">{plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}>{name}</a></li>)}<li className="open"><a href="/power-users#create">Yours</a></li></ul>,
  },
  app: {
    label: "Apps", title: "One client for every provider",
    body: {
      any: "Talk to Omni from Node.js, or from any client that speaks the Agent Client Protocol.",
      app: "Your app opens a session and sends a prompt. Omni picks the account and model behind it, on the same machine.",
    },
    link: ["Get the TypeScript SDK", "/power-users#integrations"],
    demo: <pre><code>{`const omni = await OmniClient
  .connectSocket()

const { sessionId } =
  await omni.createSession({
    cwd: process.cwd(),
    model: "code",
  })

await omni.prompt(sessionId,
  "Review the checkout code.")`}</code></pre>,
  },
  company: {
    label: "Company", title: "It runs on your machines",
    body: { any: "Each machine keeps its own accounts, plugins and routing. Prompts go only to the providers in your route." },
    link: ["Omni for enterprise", "/enterprise"],
    demo: <dl className="kept">
      <div><dt>Session history</dt><dd>~/.omni/sessions</dd></div><div><dt>Credentials</dt><dd>~/.omni/accounts</dd></div>
      <div><dt>Dashboard</dt><dd>127.0.0.1:4242</dd></div>
    </dl>,
  },
}
