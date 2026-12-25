import { PLUGINS_REGISTRY } from "@/lib/omni-data"
import { commands, plugins } from "../../facts"

export type Row = { id: string; cells: string[]; title: string; body: string; link: [string, string]; code?: string; tone?: "late" | "moved" }
export type Tab = { id: string; name: string; columns: [string, number][]; rows: Row[] }

// Every line is 50 flaps wide. The fold after 25 lets a phone show it as two lines.
export const lines = 8
const families = (id: string) => PLUGINS_REGISTRY.find(plugin => plugin.id === id)?.families ?? []

export const tabs: Tab[] = [
  { id: "work", name: "Work", columns: [["Work", 14], ["Model", 11], ["Account", 13], ["Status", 12]], rows: [
    { id: "code", cells: ["CODE", "ASTRA", "CHATGPT PRO", "ON TIME"], title: "The first choice was free",
      body: "The request named a kind of work, not a model. Omni went down the Code list and your accounts could run the first one.", link: ["Try the routing workbench", "/routing"], code: commands.resolve },
    { id: "review", cells: ["CODE REVIEW", "OPUS", "CLAUDE MAX", "ON TIME"], title: "A limit changes the account, not the work",
      body: "When Claude Max reaches its limit, Omni moves to another account that can run Opus. If there is none, it follows the fallbacks you chose.", link: ["Set your fallbacks", "/power-users#fallback"] },
    { id: "research", cells: ["RESEARCH", "FABLE", "CLAUDE MAX", "ON TIME"], title: "Change models without starting again",
      body: "You can switch between any two turns. The next model gets the conversation so far.", link: ["See what carries over", "/power-users#activity"] },
    { id: "writing", cells: ["WRITING", "OPUS", "CLAUDE MAX 1", "ON TIME"], title: "Equal plans take turns",
      body: "With two accounts on the same plan, new sessions alternate between them. A session stays with its account unless that one fails or you move it.", link: ["Read how routing works", "/docs"] },
    { id: "landing", cells: ["LANDING PAGE", "ASTRA", "CHATGPT PRO", "FORKED"], title: "One session, two directions",
      body: "Fork a session and both copies keep everything up to that point. Try a second idea without losing the first.", link: ["Fork a session", "/power-users#fork"], code: commands.fork },
    { id: "client", cells: ["CLIENT WORK", "ASTRA", "WORK", "PINNED"], title: "This one stays where you put it",
      body: "A pinned session has one account and one model. Omni has nowhere else to send it, so it never lands on a personal account.", link: ["Pin an account", "/power-users#pin"], code: commands.pin },
    { id: "notes", cells: ["PRIVATE NOTES", "QWEN", "OLLAMA", "ON DEVICE"], title: "Some work never leaves",
      body: "Models you have installed locally sit in the same order as everything else. Subscriptions come before them and paid API requests after.", link: ["Read the docs", "/docs"] },
    { id: "night", cells: ["NIGHT BUILD", "HYDROGEN", "GEMINI ULTRA", "ON TIME"], title: "Routine work takes the light models",
      body: "The Economy list starts with models that suit routine, high-volume jobs, so your larger ones are there when you need them.", link: ["See every list", "/routing"], code: "omni route categories" },
  ] },
  { id: "plugins", name: "Plugins", columns: [["Harness", 14], ["Runs", 11], ["Command", 25]], rows: [
    ...plugins.map(({ id, name }): Row => {
      const all = families(id)
      return { id, cells: [name.toUpperCase(), all.length > 1 ? "SEVERAL" : all[0].toUpperCase(), "omni add " + id],
        title: "Bring " + name, body: PLUGINS_REGISTRY.find(plugin => plugin.id === id)!.summary, link: ["Open the plugin", "/plugins/" + id], code: "omni add " + id }
    }),
    { id: "yours", cells: ["YOURS", "ANYTHING", commands.init], title: "Add a harness of your own",
      body: "Create a plugin, test it on your machine and publish it to everyone or only to your organization.", link: ["Create a plugin", "/power-users#create"], code: commands.init },
  ] },
  { id: "guides", name: "Guides", columns: [["Guide", 25], ["About", 13], ["For", 12]], rows: [
    { id: "fallbacks", cells: ["SET YOUR FALLBACKS", "ACCOUNTS", "POWER USERS"], title: "Set your fallbacks", body: "Choose which model comes next when nothing can run the first one.", link: ["Open the guide", "/power-users#fallback"], code: 'omni route resolve "claude/opus" "gpt/astra"' },
    { id: "swap", cells: ["SEND ONE MODEL TO ANOTHER", "ROUTING", "POWER USERS"], title: "Send one model’s requests to another", body: "Write a replacement rule once and every request for the first model goes to the second.", link: ["Open the guide", "/power-users#redirect"], code: commands.replace },
    { id: "server", cells: ["SIGN IN ON A SERVER", "ACCOUNTS", "POWER USERS"], title: "Sign in on a server", body: "Start the login on a machine with no browser and approve it from your laptop.", link: ["Open the guide", "/power-users#remote-login"], code: commands.remote },
    { id: "sdk", cells: ["CONNECT WITH THE SDK", "APPS", "DEVELOPERS"], title: "Connect your app with the SDK", body: "Your app talks to Omni over a local socket and never needs to know which account is working.", link: ["Open the guide", "/power-users#integrations"], code: "omni.listModels()" },
    { id: "publish", cells: ["BUILD A PLUGIN", "HARNESSES", "DEVELOPERS"], title: "Build and publish a plugin", body: "Everything a plugin needs to report, from sign-in methods to models.", link: ["Read the plugin docs", "/docs/plugins"], code: commands.init },
  ] },
  { id: "company", name: "Company", columns: [["For your company", 25], ["Where it stands", 25]], rows: [
    { id: "machines", cells: ["YOUR OWN MACHINES", "FILES ON YOUR OWN DISK"], title: "Your history stays on your machine", body: "Credentials and session history are kept in files on the machine that runs Omni. Prompts still go to the providers on your route.", link: ["Omni for enterprise", "/enterprise#data"] },
    { id: "accounts", cells: ["COMPANY ACCOUNTS", "PINNED PER SESSION"], title: "Keep work on a company account", body: "Pin a session to one account and model, with no fallbacks. It never moves to a personal one.", link: ["Omni for enterprise", "/enterprise#accounts"], code: commands.pin },
    { id: "private", cells: ["PRIVATE PLUGINS", "YOUR ORGANIZATION ONLY"], title: "Share plugins inside your organization", body: "Owners and admins publish. Current members can find and install.", link: ["Omni for enterprise", "/enterprise#plugins"], code: commands.publish },
    { id: "servers", cells: ["SERVERS", "DEVICE CODE LOGIN"], title: "Sign in where there is no browser", body: "Start the login on the server, then approve it from your laptop.", link: ["Omni for enterprise", "/enterprise#servers"], code: commands.remote },
  ] },
]

// An example afternoon. Each step changes the cells it names and leaves the rest.
export const steps: Record<string, Pick<Row, "cells" | "tone">>[] = [
  {},
  { review: { cells: ["CODE REVIEW", "OPUS", "CLAUDE MAX", "AT ITS LIMIT"], tone: "late" } },
  { review: { cells: ["CODE REVIEW", "OPUS", "CLAUDE PRO", "REROUTED"], tone: "moved" } },
  { review: { cells: ["CODE REVIEW", "OPUS", "CLAUDE PRO", "ON TIME"] }, research: { cells: ["RESEARCH", "OPUS", "CLAUDE PRO", "NEW MODEL"], tone: "moved" } },
  { review: { cells: ["CODE REVIEW", "OPUS", "CLAUDE PRO", "ON TIME"] }, research: { cells: ["RESEARCH", "OPUS", "CLAUDE PRO", "ON TIME"] }, writing: { cells: ["WRITING", "OPUS", "CLAUDE MAX 2", "NEXT IN TURN"], tone: "moved" } },
]

export const line = (columns: Tab["columns"], cells: string[]) => columns.map(([, width], i) => (cells[i] ?? "").padEnd(width)).join("")
