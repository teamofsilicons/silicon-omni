"use client"

import { useState, type CSSProperties, type ReactNode } from "react"
import { ArrowRight, ArrowUpRight, Check, Cube, HardDrives, Key } from "@phosphor-icons/react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Copy } from "@/app/landing/Copy"
import { categories, plugins, sitemap } from "../../facts"
import { chosen, commands, route, sources, stops, type Choice, type Place } from "./plan"

const places: [Place, string][] = [["computer", "This computer"], ["server", "A server"], ["company", "Company machines"]]
const and = (words: string[]) => words.length < 3 ? words.join(" and ") : words.slice(0, -1).join(", ") + " and " + words.at(-1)
const B = ({ children }: { children: ReactNode }) => <b>{children}</b>
const own = (name: string) => name.startsWith("A second") ? "your second Claude Max" : "your " + name

function Block({ id, title, lines }: { id: string; title: string; lines: string[] }) {
  return <div className="block">
    <div><h4>{title}</h4><Copy text={lines.join("\n")} name={"Copy: " + title} target={id} /></div>
    <pre><code id={id} tabIndex={-1}>{lines.join("\n")}</code></pre>
  </div>
}

export function Planner() {
  const [choice, setChoice] = useState<Choice>({ have: ["claude-max", "claude-pro", "chatgpt-pro"], work: "code", harness: "opencode", place: "computer", out: [] })
  const { have, work, harness, place, out } = choice
  const change = (next: Partial<Choice>) => setChoice({ ...choice, ...next })
  const flip = (list: string[], id: string) => list.includes(id) ? list.filter(item => item !== id) : [...list, id]

  const steps = route(choice), order = stops(choice), [now, next] = order
  const accounts = chosen(choice), run = commands(choice)
  const kind = categories.find(({ id }) => id === work)!.label.toLowerCase()
  const other = steps.find(step => step.accounts.length && step.model !== now?.model)
  const used = plugins.filter(({ id }) => accounts.some(({ plugin }) => plugin === id)).map(({ name }) => name)
  const names = (step: typeof now) => and(step.accounts.map(({ name }) => own(name)))

  function options(ids: string[]) {
    return <div className="options">{sources.filter(({ id }) => ids.includes(id)).map(({ id, name, tier, logo }) => <label key={id}>
      <input type="checkbox" checked={have.includes(id)} onChange={() => change({ have: flip(have, id), out: out.filter(item => item !== id) })} />
      {logo ? <img src={`/landing/${logo}.svg`} alt="" width="20" height="20" data-logo={logo} /> : id === "local" ? <Cube aria-hidden size={20} /> : <Key aria-hidden size={20} />}
      <span>{name}</span><small>{tier}</small><Check aria-hidden weight="bold" size={14} />
    </label>)}</div>
  }

  return <div className="site-planner">
    <div className="desk">
      <form onSubmit={event => event.preventDefault()}>
        <h2>Start with what you already have.</h2>
        <fieldset><legend>Subscriptions</legend>{options(["claude-max", "claude-max-2", "claude-pro", "chatgpt-pro", "chatgpt-plus", "google-ultra"])}</fieldset>
        <fieldset><legend>API keys and local models</legend>{options(["anthropic-key", "openrouter", "local"])}</fieldset>
        {have.includes("openrouter") && <fieldset className="line"><legend>Use OpenRouter through</legend><div className="picks">
          {[["opencode", "OpenCode"], ["pi", "Pi"]].map(([id, name]) => <label key={id}><input type="radio" name="planner-harness" checked={harness === id} onChange={() => change({ harness: id })} />{name}</label>)}
        </div></fieldset>}
        <fieldset><legend>Main kind of work</legend><div className="picks">
          {categories.map(({ id, label }) => <label key={id}><input type="radio" name="planner-work" checked={work === id} onChange={() => change({ work: id })} />{label}</label>)}
        </div></fieldset>
        <fieldset><legend>Where Omni runs</legend><div className="picks">
          {places.map(([id, label]) => <label key={id}><input type="radio" name="planner-place" checked={place === id} onChange={() => change({ place: id })} />{label}</label>)}
        </div></fieldset>
      </form>

      <article>
        <h2>What this setup does</h2>
        <h3>A new session</h3>
        {now ? <p>Ask for <B>{kind}</B> and Omni starts with <B>{now.model}</B> on <B>{names(now)}</B>.
          {now.accounts.length > 1 && " They are on equal plans, so new sessions take turns between them."}</p>
          : <p>Nothing you picked can run the <B>{kind}</B> list right now. Omni says so and stops. It won’t switch to a model you didn’t ask for.</p>}
        <h3>A limit</h3>
        <p>{next ? <>When {now.accounts.length > 1 ? "both are" : "that account is"} at the limit, Omni reads the list again from the top and continues with <B>{next.model}</B> on <B>{names(next)}</B>. The conversation goes along.</>
          : now ? <>There is no second choice yet. Add another account, or put a different model on the list, and work can continue past a limit.</>
          : <>Clear a limit on the right, or add an account.</>} <a href="/power-users#fallback">Set your own order</a></p>
        <h3>A change of mind</h3>
        <p>Pick {other ? <B>{other.model}</B> : "another model"} between any two turns. It gets the conversation and tool results so far. <a href="/power-users#activity">See what carries over</a></p>
        <h3>The harnesses</h3>
        <p>{used.length ? <>This setup drives <B>{and(used)}</B>, {used.length > 1 ? "each through a plugin" : "through a plugin"}. </> : "Each harness connects through a plugin. "}
          <a href="/plugins">Find another in the marketplace</a>, or <a href="/power-users#create">connect one you built</a>.</p>
        <h3>{place === "computer" ? "Your computer" : place === "server" ? "Your server" : "Your company"}</h3>
        {place === "computer" ? <p>Sessions and credentials are saved in <code>~/.omni</code> on <B>this computer</B>. Prompts go to the providers in your route. The dashboard is at <code>127.0.0.1:4242</code>.</p>
          : place === "server" ? <p>Start each login on <B>the server</B> and approve it from a device with a browser. Sessions and credentials stay on the server. <a href="/power-users#remote-login">Follow the remote login guide</a></p>
          : <p>Each of your <B>company machines</B> keeps its own accounts and history. Pin a session to one company account and it won’t use another. Plugins you publish privately stay inside your organization. <a href="/enterprise">Omni for enterprise</a></p>}
        <h3>Everything else</h3>
        <p>Redirect one model to another, fork a session, or pin an account. <a href="/power-users">The power user guide</a> has the commands, and <a href="/docs">the docs</a> cover the SDK.</p>
      </article>

      <footer>{sitemap.map(({ title, links }) => <nav key={title} aria-label={title}><strong>{title}</strong>
        {links.map(([label, href]) => <a key={href} href={href}>{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={13} />}</a>)}</nav>)}</footer>
    </div>

    <aside aria-label="Your setup"><div className="sheet">
      <p className="starts" aria-live="polite"><span>{now ? <>Starts with <b>{now.model}</b> on {and(now.accounts.map(({ name }) => name.replace("A second", "a second")))}</> : <>Nothing here can run {kind}</>}</span></p>
      <h3>Order for {kind}<span>Tap an account to put it at its limit</span></h3>
      <ol style={{ "--at": now?.at ?? 0 } as CSSProperties} data-live={now ? "" : undefined}>
        {steps.map((step, at) => <li key={step.model} data-now={now?.at === at || undefined}>
          <span>{step.model}<small>{step.effort}</small></span>
          <span className="accounts-on">{step.accounts.length ? step.accounts.map(({ id, name }) => <button key={id} type="button" aria-pressed={out.includes(id)}
            aria-label={`${name} is at its limit`} onClick={() => change({ out: flip(out, id) })}>{name.replace("A second Claude Max", "Claude Max 2")}</button>) : <em>no account yet</em>}</span>
        </li>)}
      </ol>
      {accounts.length ? <>
        <Block id="planner-plugins" title="Add the plugins" lines={run.plugins} />
        <Block id="planner-accounts" title="Connect the accounts" lines={run.accounts} />
        <Block id="planner-check" title="Start Omni, then check the route" lines={run.check} />
      </> : <p className="empty">Pick an account and the commands appear here.</p>}
      <ButtonLink href="#get-started">Get started <ArrowRight aria-hidden size={16} /></ButtonLink>
      <p className="fine"><HardDrives aria-hidden size={15} /> A preview from the default lists. Your plugins report the exact plans and models.</p>
    </div></aside>
  </div>
}
