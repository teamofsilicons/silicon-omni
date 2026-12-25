"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useMotion } from "@/app/landing/Edition"
import { PLUGINS_REGISTRY } from "@/lib/omni-data"
import { categories, commands, sitemap } from "../../facts"

/* ------------------------------------------------------------ the portrait */

// The Silicon from the rest of the site, on its own 10-unit grid: [y, from, to, from, to].
const silhouette = [
  [20, 80, 100, 130, 150], [30, 80, 110, 120, 150], [40, 90, 140], [50, 110, 120], [60, 80, 160], [70, 60, 180], [80, 50, 190], [90, 50, 190],
  [100, 40, 200], [110, 40, 200], [120, 40, 200], [130, 40, 200], [140, 40, 200], [150, 40, 200], [160, 50, 190], [170, 60, 180], [180, 80, 100, 140, 160], [190, 80, 100, 140, 160],
]
const shades = ["#5f7dff", "#4f94ff", "#3fb1ff", "#5fd3ff", "#a5f1ff"], leaves = ["#2fbf93", "#7fe0a6"]
const marks = "@#%*+=:"

export function Portrait() {
  return <pre className="portrait" role="img" aria-label="A Silicon drawn in characters">{silhouette.map(([y, ...spans], row) => {
    const cells: [string, string][] = []
    for (let x = 40; x < 200; x += 5) {
      const inside = spans.some((from, i) => i % 2 === 0 && x >= from && x < spans[i + 1])
      const eye = y >= 110 && y < 140 && ((x >= 80 && x < 100) || (x >= 130 && x < 150))
      const light = Math.max(0, Math.min(.99, 1.12 - (x - 40) / 260 - (y - 60) / 230 + ((x * 7 + y * 13) % 11 - 5) / 42))
      cells.push(!inside || eye ? [" ", ""] : y < 60 ? [marks[(x / 5 + row) % 3], leaves[x < 115 ? 1 : 0]] : [marks[Math.floor((1 - light) * 7)], shades[Math.floor(light * 5)]])
    }
    // Neighbors of one color share a span.
    const runs: [string, string][] = []
    for (const [mark, color] of cells) {
      const last = runs.at(-1)
      if (last && (last[1] === color || mark === " ")) last[0] += mark
      else runs.push([mark, color])
    }
    return <span key={y}>{runs.map(([text, color], i) => <i key={i} style={{ color: color || undefined }}>{text}</i>)}{"\n"}</span>
  })}</pre>
}

/* ------------------------------------------------------------ live accounts */

const accounts = [
  ["claude-home", "20x", "opus"], ["claude-work", "team", "opus"], ["google", "1x", "neon"], ["this-mac", "local", "qwen"], ["openrouter", "api", "any"],
] as const
const width = 24
const runs: Record<string, string> = { claude: "claude-work", gemini: "google", qwen: "this-mac" }
const accountFor = (model: string) => runs[model.split("/")[0]]

function Accounts() {
  const root = useRef<HTMLDivElement>(null)
  const [used, setUsed] = useState([24, 9, 3])
  const animate = useMotion()
  const at = used.findIndex(value => value < width)
  useEffect(() => {
    if (!animate) return
    let timer = 0
    // Each limit resets only after the last subscription has had its turn.
    const tick = () => setUsed(used => {
      const at = used.findIndex(value => value < width)
      const next = used.map((value, i) => i === at ? value + 1 : value)
      return next.every(value => value === width) ? [0, 9, 3] : next
    })
    const seen = new IntersectionObserver(([entry]) => {
      clearInterval(timer)
      if (entry.isIntersecting) timer = window.setInterval(tick, 900)
    })
    seen.observe(root.current!)
    return () => { seen.disconnect(); clearInterval(timer) }
  }, [animate])
  return <div ref={root} aria-live="off">
    <h3>When an account runs out, work moves to the next one.</h3>
    <table>
      <caption>Example</caption>
      <thead><tr><th scope="col">account</th><th scope="col">plan</th><th scope="col">model</th><th scope="col">used</th><th scope="col">state</th></tr></thead>
      <tbody>{accounts.map(([name, plan, model], i) => {
        const value = used[i]
        const state = value === width ? "at its limit" : i === at ? "working" : i > 3 ? "last in line" : "ready"
        return <tr key={name} data-state={state}><th scope="row">{name}</th><td>{plan}</td><td>{model}</td>
          <td className="gauge" aria-hidden>{value === undefined ? "·" : <><b>{"█".repeat(value)}</b>{"░".repeat(width - value)}</>}</td><td>{state}</td></tr>
      })}</tbody>
    </table>
    <p>Omni looks for the same model first, then follows the fallbacks you chose. Larger plans go first, equal plans take turns, and paid API requests wait until last. <a href="/power-users#fallback">Set your own order</a>.</p>
  </div>
}

/* ----------------------------------------------------------------- the rest */

function Route({ work }: { work: string }) {
  const { label, description, models } = categories.find(({ id }) => id === work)!
  const stop = models.findIndex(accountFor)
  return <>
    <h3>Name the work. Omni finds the model.</h3>
    <p className="dim">{label}: {description}</p>
    <ol className="tree">{models.map((model, i) => <li key={model} data-stop={i === stop || undefined}>
      <span>{model}</span><span>{i < stop ? "no account can run it" : i === stop ? "runs on " + accountFor(model) : ""}</span>
    </li>)}</ol>
    <p>It goes down the list and stops at the first model your accounts can run. Lists for <a href="/routing">every kind of work</a> are kept up to date, and yours to edit.</p>
  </>
}

function Session() {
  return <>
    <h3>Change the model. Keep the conversation.</h3>
    <table className="graph">
      <caption>Example</caption>
      <tbody>
        {[["│ ●", "neon", "Tries it as one page", "checkout-alt"], ["● │", "astra", "Writes the tests", ""], ["├─╯", "", "Forked, so both can go on", ""],
          ["●", "astra", "Builds the payment form", "changed model"], ["●", "opus", "Plans the checkout", "started"]].map(([line, model, text, tag]) =>
          <tr key={text}><td aria-hidden>{line}</td><td>{model}</td><td>{text}</td><td>{tag && `(${tag})`}</td></tr>)}
      </tbody>
    </table>
    <p>Switch between any two turns and the next model gets the conversation so far. <a href="/power-users#activity">See what carries over</a>.</p>
  </>
}

function Harnesses() {
  return <>
    <h3>Bring any harness, even your own.</h3>
    <table>
      <thead><tr><th scope="col">plugin</th><th scope="col">models</th><th scope="col">to install</th></tr></thead>
      <tbody>
        {PLUGINS_REGISTRY.map(({ id, name, families }) => <tr key={id}><th scope="row"><a href={"/plugins/" + id}>{name}</a></th><td>{families.slice(0, 4).join(", ")}{families.length > 4 && " and more"}</td><td><code>omni add {id}</code></td></tr>)}
        <tr><th scope="row"><a href="/power-users#create">Yours</a></th><td>whatever you connect</td><td><code>{commands.init}</code></td></tr>
      </tbody>
    </table>
    <p>Omni installs with no plugins. Add the ones you use from the <a href="/plugins">marketplace</a>.</p>
  </>
}

function Panel({ name, title, rows, link }: { name: string; title: string; rows: [string, string][]; link: [string, string] }) {
  return <section className="panel"><span aria-hidden>{name}</span>
    <h3>{title}</h3>
    <dl>{rows.map(([term, text]) => <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>
    <a href={link[1]}>{link[0]}</a>
  </section>
}

export function Tree() {
  return <div className="sitemap">{sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
    <strong>{title.toLowerCase()}/</strong>
    <ul className="tree">{links.map(([label, href]) => <li key={href}><a href={href}>{label}</a></li>)}</ul>
  </nav>)}</div>
}

const works = categories.map(({ id }) => id)

export function output(command: string): ReactNode {
  const [name, ...rest] = command.trim().toLowerCase().replace(/^omni\s+/, "").split(/\s+/)
  switch (name) {
    case "about": case "omni": return <div className="about">
      <Portrait />
      <div>
        <h2>Omni runs your agents on the accounts you already have.</h2>
        <dl>{[["provides", "routing, accounts and sessions"], ["leaves to you", "the agent and its harness"], ["speaks", "ACP and TypeScript"], ["connects", "subscriptions, API keys, local models"],
          ["lives in", "~/.omni on this machine"], ["dashboard", "127.0.0.1:4242"], ["starts with", "no plugins and no accounts"]].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        <p className="swatches" aria-hidden>{["#76d4f0", "#f9f987", "#fead75", "#f15347", "#3460f0", "#e8ebf5"].map(color => <i key={color} style={{ background: color }} />)}</p>
      </div>
    </div>
    case "accounts": return <Accounts />
    case "route": {
      const work = rest.join("-") || "code"
      return works.includes(work) ? <Route work={work} /> : <p>No list called {work}. There is {works.join(", ")}.</p>
    }
    case "session": return <Session />
    case "harnesses": case "plugins": return <Harnesses />
    case "enterprise": return <Panel name="enterprise" title="Your company’s agents, on your company’s ground." link={["Omni for enterprise", "/enterprise"]} rows={[
      ["machines", "Omni runs on the ones you choose. History and credentials stay there."], ["accounts", "Pin a session to a company account and it has nowhere else to go."],
      ["plugins", "Publish a private one and only your organization can find it."]]} />
    case "power": return <Panel name="power users" title="Every default is yours to change." link={["Open the field guide", "/power-users"]} rows={[
      ["redirect", "Have requests for one model answered by another."], ["fork", "Split a session and try both directions."], ["remote", "Approve a server’s login from your laptop."],
      ["create", "Write a plugin for the harness you built."]]} />
    case "docs": case "ls": return <Tree />
    case "start": return <><h3>Four commands from here to your first request.</h3><ol className="steps">{[commands.add, commands.create, commands.login, commands.resolve].map(text => <li key={text}><code>{text}</code></li>)}</ol><p>The last one shows the route without calling a model. <a href="#get-started">Get started</a> has the installer.</p></>
    case "help": return <dl className="help">{[["accounts", "what happens at a limit"], ["route <work>", works.join(", ")], ["session", "changing model, forking"], ["harnesses", "plugins you can add"], ["enterprise", "Omni at a company"],
      ["power", "for people who change defaults"], ["docs", "every page on this site"], ["start", "connect your first account"], ["clear", "empty the screen"]].map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    default: return <p>Nothing here is called {name}. Type help for the list.</p>
  }
}
