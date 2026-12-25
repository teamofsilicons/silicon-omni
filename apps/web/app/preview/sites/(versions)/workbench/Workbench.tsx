"use client"

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { ArrowRight, ArrowsSplit, Buildings, Chats, CreditCard, Folder, GitFork, Keyboard, LockSimple, PuzzlePiece } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Switch } from "@teamofsilicons/silicon-ui/switch"
import { Copy } from "@/app/landing/Copy"
import { Mark } from "@/app/mark"
import { PLUGINS_REGISTRY } from "@/lib/omni-data"
import { categories, commands, plugins } from "../../facts"

const views = [
  { id: "accounts", name: "Accounts", icon: CreditCard, body: <Accounts /> },
  { id: "sessions", name: "Sessions", icon: Chats, body: <Sessions /> },
  { id: "routing", name: "Routing", icon: ArrowsSplit, body: <Routing /> },
  { id: "plugins", name: "Plugins", icon: PuzzlePiece, body: <Plugins /> },
  { id: "company", name: "Company", icon: Buildings, body: <Company /> },
  { id: "shortcuts", name: "Shortcuts", icon: Keyboard, body: <Shortcuts /> },
] as const
const hash = (id: string) => "#view-" + id

export function Workbench() {
  // Until this runs, every view is in the page and the tabs are plain links to them.
  const [open, setOpen] = useState<string>()
  const tabs = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const read = () => setOpen(now => views.find(({ id }) => hash(id) === location.hash)?.id ?? now ?? views[0].id)
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])

  function show(id: string) {
    setOpen(id)
    window.history.replaceState(null, "", hash(id))
  }
  function move(event: KeyboardEvent) {
    const last = views.length - 1, at = views.findIndex(({ id }) => id === open)
    const next = { ArrowDown: at === last ? 0 : at + 1, ArrowRight: at === last ? 0 : at + 1, ArrowUp: at ? at - 1 : last, ArrowLeft: at ? at - 1 : last, Home: 0, End: last }[event.key]
    if (next === undefined) return
    event.preventDefault()
    show(views[next].id)
    tabs.current!.querySelectorAll<HTMLElement>("[role=tab]")[next].focus()
  }

  return <section className="window" aria-label="Omni example" data-ready={open ? "" : undefined}>
    <div className="title-bar"><span><Mark h={11} ramp /> Omni</span><code>127.0.0.1:4242</code><span>Example data</span></div>
    <div className="rail" role="tablist" aria-label="Views" aria-orientation="vertical" ref={tabs} onKeyDown={move}>
      {views.map(({ id, name, icon: Icon }) => <a key={id} role="tab" id={"tab-" + id} href={hash(id)} aria-controls={"view-" + id}
        aria-selected={open === id} tabIndex={!open || open === id ? 0 : -1}
        onClick={event => { event.preventDefault(); show(id) }}
        onKeyDown={event => { if (event.key === " ") { event.preventDefault(); show(id) } }}>
        <Icon aria-hidden size={18} weight={open === id ? "fill" : "regular"} />{name}
      </a>)}
    </div>
    <div className="views">
      {views.map(({ id, body }) => <div key={id} id={"view-" + id} role="tabpanel" aria-labelledby={"tab-" + id} hidden={open !== undefined && open !== id}>{body}</div>)}
    </div>
  </section>
}

function View({ title, lead, link, children }: { title: string; lead: string; link: [string, string]; children: ReactNode }) {
  return <>
    <header><div><h3>{title}</h3><p>{lead}</p></div>
      <a className="read-on" href={link[1]}>{link[0]} <ArrowRight aria-hidden size={15} /></a></header>
    {children}
  </>
}

function Command({ id, text }: { id: string; text: string }) {
  return <div className="command"><code id={"bench-" + id} tabIndex={-1}>{text}</code>
    <Copy compact label="" copiedLabel="Copied" text={text} name={"Copy " + text} target={"bench-" + id} /></div>
}

const fleet = [
  { name: "Claude Max", plan: "20x plan", harness: "Claude Code", model: "Opus", used: 82 },
  { name: "Claude Pro", plan: "1x plan", harness: "Claude Code", model: "Opus", used: 35 },
  { name: "ChatGPT Pro", plan: "20x plan", harness: "Codex", model: "Astra", used: 12 },
  { name: "OpenRouter", plan: "API requests", harness: "OpenCode", model: "Opus", used: 0 },
]
// The session asks for Opus. Omni tries every account with Opus before the fallback, Astra.
const order = [0, 1, 3, 2]

function Accounts() {
  const [full, setFull] = useState<number[]>([])
  const active = order.find(i => !full.includes(i))
  return <View title="Accounts" link={["Set your fallbacks", "/power-users#fallback"]}
    lead="When one account reaches its limit, Omni finds another that runs the same model. After that it follows the fallbacks you chose.">
    <div className="now" aria-live="polite">
      <span>This session asks for <b>Opus</b>, then <b>Astra</b></span>
      <strong>{active === undefined ? "No account in this route can run right now" : <>Working on {fleet[active].model} through {fleet[active].name}</>}</strong>
    </div>
    <ol className="fleet">
      {order.map((i, at) => {
        const { name, plan, harness, model, used } = fleet[i], out = full.includes(i)
        return <li key={name} data-active={active === i || undefined} data-out={out || undefined}>
          <span className="place">{at + 1}</span>
          <span><b>{name}</b><small>{plan}</small></span>
          <span><b>{model}</b><small>{harness}</small></span>
          <span className="meter" aria-hidden><i style={{ width: (out ? 100 : used) + "%" }} /></span>
          <span className="state">{out ? "At limit" : active === i ? "Working" : "Ready"}</span>
          <Switch label="At limit" aria-label={name + " is at its limit"} checked={out}
            onCheckedChange={on => setFull(on ? [...full, i] : full.filter(n => n !== i))} />
        </li>
      })}
    </ol>
    <p className="fine">Accounts on equal plans take turns, one session each. Subscriptions come before paid API requests, and you can change the order.</p>
  </View>
}

const models = [
  { value: "Opus", account: "Claude Max" }, { value: "Astra", account: "ChatGPT Pro" }, { value: "Neon", account: "Google AI Pro" },
]
const turns = [
  { who: "You", text: "Find out why checkout drops the discount." },
  { who: "Opus", text: "The total is read before the discount is saved. I added a test that fails." },
  { who: "You", text: "Fix it." },
  { who: "Astra", text: "Read the test and the notes above. The save now finishes first and the test passes." },
]

function Sessions() {
  const [model, setModel] = useState("Astra")
  const [copy, setCopy] = useState(false)
  const { account } = models.find(({ value }) => value === model)!
  return <View title="Sessions" link={["See what carries over", "/power-users#activity"]}
    lead="Change the model between turns. The next one gets the conversation so far.">
    <div className="sessions">
      <ul aria-label="Sessions">
        <li data-active=""><b>checkout</b><small>~/shop</small></li>
        {copy && <li><b>checkout-alt</b><small>Forked after 4 messages</small></li>}
        <li><b>release notes</b><small>~/shop/docs</small></li>
        <li><b>search index</b><small>~/search</small></li>
      </ul>
      <div className="thread">
        {turns.map(({ who, text }, i) => <p key={i} data-who={who === "You" ? "you" : undefined}><b>{who}</b><span>{text}</span></p>)}
        <div className="next">
          <div className="models" role="group" aria-label="Model for the next turn">
            {models.map(({ value }) => <button type="button" key={value} aria-pressed={model === value} onClick={() => setModel(value)}>{value}</button>)}
          </div>
          <Button size="sm" variant="secondary" disabled={copy} onClick={() => setCopy(true)}><GitFork aria-hidden size={16} /> Fork session</Button>
          <p aria-live="polite">{copy ? "checkout-alt starts with the same 4 messages. The original stays as it is." : `The next turn runs on ${model} through ${account}, with all 4 messages.`}</p>
        </div>
      </div>
    </div>
  </View>
}

function Routing() {
  const [work, setWork] = useState(categories[0])
  return <View title="Routing" link={["Try it with your own route", "/routing"]}
    lead="Ask for a kind of work instead of a model. Omni goes down the list until your accounts can run one.">
    <div className="routing">
      <div className="kinds" role="group" aria-label="Kind of work">
        {categories.map(item => <button type="button" key={item.id} aria-pressed={item === work} onClick={() => setWork(item)}>{item.label}</button>)}
      </div>
      <div>
        <p>{work.description}</p>
        <table>
          <thead><tr><th scope="col">Order</th><th scope="col">Family</th><th scope="col">Model</th><th scope="col">Version</th><th scope="col">Effort</th></tr></thead>
          <tbody>{work.models.map((address, i) => {
            const [family, name, version, effort, fast] = address.split("/")
            return <tr key={address}><td>{i + 1}</td><td>{family}</td><th scope="row">{name}</th><td>{version}</td><td>{effort}{fast && " + fast"}</td></tr>
          })}</tbody>
        </table>
        <Command id="resolve" text={"omni route resolve " + work.id} />
      </div>
    </div>
  </View>
}

function Plugins() {
  return <View title="Plugins" link={["Open the marketplace", "/plugins"]}
    lead="Each plugin connects one harness. Omni installs with none, so you add only the ones you use.">
    <table className="plugins">
      <thead><tr><th scope="col">Harness</th><th scope="col">Runs</th><th scope="col">Add it</th></tr></thead>
      <tbody>
        {plugins.map(({ id, name }) => <tr key={id}>
          <th scope="row"><a href={"/plugins/" + id}>{name}</a></th>
          <td>{PLUGINS_REGISTRY.find(plugin => plugin.id === id)!.families.join(", ")}</td>
          <td><Command id={"add-" + id} text={"omni add " + id} /></td>
        </tr>)}
        <tr><th scope="row"><a href="/power-users#create">Your own</a></th><td>whatever you connect</td><td><Command id="add-own" text={commands.init} /></td></tr>
      </tbody>
    </table>
    <p className="fine">Building one? <a href="/docs/plugins">Read the plugin docs</a>, or connect an app with ACP or the <a href="/docs">TypeScript SDK</a>.</p>
  </View>
}

function Company() {
  return <View title="Company" link={["Omni for enterprise", "/enterprise"]}
    lead="Omni runs on machines you choose. Its history and credentials stay on them.">
    <div className="company">
      <div className="files">
        <p><Folder aria-hidden size={18} weight="fill" /> ~/.omni</p>
        <ul>
          <li><b>sessions</b><span>One history file for each session</span></li>
          <li><b>accounts</b><span>Credentials, kept apart by account</span></li>
        </ul>
        <p><LockSimple aria-hidden size={16} /> Only the user running Omni can read these files. Prompts still go to the providers you choose.</p>
      </div>
      <dl>
        <div><dt>Keep a session on the company account</dt><dd><Command id="pin" text={commands.pin} /></dd></div>
        <div><dt>Share a plugin with your organization only</dt><dd><Command id="publish" text={commands.publish} /></dd></div>
        <div><dt>Sign in on a server that has no browser</dt><dd><Command id="remote" text={commands.remote} /></dd></div>
      </dl>
    </div>
  </View>
}

const shortcuts = [
  ["See which account would run a task", commands.resolve, "categories"],
  ["Send one model’s requests to another", commands.replace, "redirect"],
  ["Try a second direction without losing the first", commands.fork, "fork"],
  ["Start your own plugin", commands.init, "create"],
]

function Shortcuts() {
  return <View title="Shortcuts" link={["Open the field guide", "/power-users"]}
    lead="Omni has a full command line. These four are worth learning first.">
    <dl className="shortcuts">
      {shortcuts.map(([what, text, anchor]) => <div key={anchor}>
        <dt><a href={"/power-users#" + anchor}>{what}</a></dt><dd><Command id={"key-" + anchor} text={text} /></dd>
      </div>)}
    </dl>
  </View>
}
