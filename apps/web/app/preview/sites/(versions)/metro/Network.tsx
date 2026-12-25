"use client"

import { useState, type CSSProperties, type ReactNode } from "react"
import { ArrowRight } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { useMotion } from "@/app/landing/Edition"
import { categories, commands, plugins } from "../../facts"
import { closure, ends, fork, harnesses, lines, trains, works } from "./tracks"

const place = (x: number, y: number, w: number) => ({ "--x": x, "--y": y, "--w": w }) as CSSProperties
const title = (address: string) => { const name = address.split("/")[1]; return name[0].toUpperCase() + name.slice(1) }
const kinds = ["code", "design", "research", "writing"].map(id => categories.find(c => c.id === id)!)

function Link({ href, children }: { href: string; children: ReactNode }) {
  return <a className="read-on" href={href}>{children} <ArrowRight aria-hidden size={16} /></a>
}

const termini = [
  ["Redirect", "Send one model’s requests to another.", commands.replace, "redirect"],
  ["Pin", "Keep a session on one account and model.", commands.pin, "pin"],
  ["Remote login", "Approve a server’s login from your laptop.", commands.remote, "remote-login"],
  ["New plugin", "Connect a harness you built.", commands.init, "create"],
]

export function Network() {
  const [closed, setClosed] = useState(true)
  const animate = useMotion()
  return <div className="map" data-line={closed ? "closed" : "open"}>
    <svg className="tracks" viewBox="0 0 1200 3920" aria-hidden="true" fill="none">
      <rect x="20" y="2850" width="1180" height="360" rx="28" fill="#f1f5ff" />
      <g strokeWidth="12" strokeLinecap="butt">
        {lines.map(({ name, color, tracks }) => tracks.map(d => <path key={d} d={d} stroke={color} />))}
        <path className="closure" d={closure} stroke={lines[0].color} />
        <path d={fork} stroke={lines[0].color} />
        <path d="M205 2640H86" stroke="#3460f0" strokeDasharray="2 11" strokeLinecap="round" />
      </g>
      {animate && trains.map(({ when, d }, i) => <g key={d} className={"trains " + when} fill="#fff">
        {[0, 1, 2, 3, 4].map(n => <rect key={n} x="-21" y="-3" width="42" height="6" rx="3">
          <animateMotion path={d} dur="66s" begin={`-${n * 13.2 + i * 3.1}s`} rotate="auto" repeatCount="indefinite" />
        </rect>)}
      </g>)}
      <g fill="#fff" stroke="#1b1b1b" strokeWidth="5">
        {lines.map(({ name }, i) => <circle key={name} cx="826" cy={64 + 44 * i} r="9" />)}
        {[[600, 400], [170, 1026], [1030, 1960], [170, 3352]].map(([x, y]) => <rect key={y} x={x - 43} y={y - 16} width="86" height="32" rx="16" />)}
        {works.map(x => <rect key={x} x={x - 14} y="1659" width="28" height="82" rx="14" />)}
        {harnesses.map(x => <rect key={x} x={x - 14} y="2599" width="28" height="82" rx="14" />)}
        {ends.map(x => <path key={x} d={`M${x - 24} 3692H${x + 24}`} strokeWidth="12" strokeLinecap="round" />)}
        <circle cx="920" cy="2334" r="13" />
        <circle cx="179" cy="2960" r="13" />
        <circle cx="80" cy="2640" r="13" stroke="#3460f0" strokeDasharray="4 5" />
      </g>
      <g className="barrier"><circle cx="68" cy="1310" r="22" fill="#fff" stroke="#e8412f" strokeWidth="7" /><path d="M53 1310h30" stroke="#1b1b1b" strokeWidth="7" /></g>
    </svg>

    <header style={place(0, 40, 450)}>
      <h2>Every account is a line. Omni keeps your agents moving.</h2>
      <p>Follow the map from an agent’s request to the places it can go.</p>
    </header>

    <section className="status" style={place(850, 0, 350)} aria-labelledby="metro-status">
      <h3 id="metro-status">Line status <span>Example</span></h3>
      <ul aria-live="polite">{lines.map(({ name, color }, i) => <li key={name} style={{ "--line": color } as CSSProperties}>
        <b>{name}</b> <span>{i === 0 && closed ? "At its limit" : "Good service"}</span>
      </li>)}</ul>
    </section>

    <div className="stops">
      <section className="stop" style={place(694, 372, 420)}>
        <h3>Your agents board here</h3>
        <p>An agent or app sends its request to Omni on the same machine, over the Agent Client Protocol or the TypeScript SDK. Nothing in the agent changes when the account behind it does.</p>
        <Link href="/docs">Read the docs</Link>
      </section>

      <aside className="key" style={place(800, 700, 340)} aria-label="Map key">
        <ul>
          <li><i className="k-change" />Change here for another account or model</li>
          <li><i className="k-closed" />Closed until the limit resets</li>
          <li><i className="k-zone" />Private to your organization</li>
          <li><i className="k-yours" />Planned by you</li>
        </ul>
      </aside>

      <section className="stop detour" style={place(290, 996, 420)}>
        <h3>A closed line doesn’t strand anyone</h3>
        <p>{closed
          ? "Claude Max is at its limit, so its trains run on Claude Pro, which carries the same model. When no account can, Omni follows the fallbacks you chose."
          : "Claude Max is running, so its trains stay on their own track. Close the line to see where the work goes."}</p>
        <Button type="button" variant="secondary" onClick={() => setClosed(!closed)}>{closed ? "Reopen Claude Max" : "Close Claude Max"}</Button>
      </section>
      <section className="rules" style={place(790, 996, 390)} aria-label="The order Omni uses">
        <dl>
          <div><dt>Equal plans</dt><dd>New sessions take turns between them.</dd></div>
          <div><dt>Bigger plans</dt><dd>They go first. Local models and paid API requests come last.</dd></div>
          <div><dt>Your fallbacks</dt><dd>Another model, only when you have listed it.</dd></div>
        </dl>
        <Link href="/power-users#fallback">Set your fallbacks</Link>
      </section>

      <section className="stop" style={place(290, 1480, 640)}>
        <h3>Get off at the kind of work</h3>
        <p>Ask for a category instead of a model. Omni goes down its list until your accounts can run one.</p>
        <Link href="/routing">Try the routing workbench</Link>
      </section>
      <ul className="halts">{kinds.map(({ id, label, models }, i) => <li key={id} style={place(works[i] - 14, 1768, 168)}>
        <b>{label}</b><span>{models.slice(0, 3).map(title).join(", then ")}</span>
      </li>)}</ul>

      <section className="stop" style={place(470, 1926, 460)}>
        <h3>Change models, keep your seat</h3>
        <p>Switch between turns. Omni gives the next model the conversation so far, so nobody starts over.</p>
        <Link href="/power-users#activity">See what carries over</Link>
      </section>
      <section className="branch" style={place(470, 2236, 400)}>
        <h4>Branch: checkout-alt</h4>
        <p>Fork a session and try a second direction. The first keeps going.</p>
        <code>{commands.fork}</code>
      </section>

      <section className="stop" style={place(290, 2440, 640)}>
        <h3>Every harness has a stop</h3>
        <p>A plugin connects each one. Omni installs with none, so you add only what you use.</p>
        <Link href="/plugins">Browse the marketplace</Link>
      </section>
      <ul className="halts">
        {plugins.map(({ id, name }, i) => <li key={id} style={place(harnesses[i] - 14, 2708, 122)}><a href={"/plugins/" + id}>{name}</a></li>)}
        <li className="yours" style={place(56, 2676, 100)}><a href="/power-users#create">Yours</a></li>
      </ul>

      <section className="stop zone" id="enterprise" style={place(290, 2908, 430)}>
        <h3>The company zone</h3>
        <p>Omni runs on the machines you choose. Session history and credentials stay there. Pin a session to a company account and it has no other line to change to.</p>
        <ButtonLink href="/enterprise">Omni for enterprise</ButtonLink>
      </section>
      <section className="passes" style={place(790, 2908, 370)} aria-label="Private plugins">
        <h4>Private stops</h4>
        <p>Publish a plugin that only your organization can see.</p>
        <code>{commands.publish}</code>
      </section>

      <section className="stop" id="power-users" style={place(290, 3316, 460)}>
        <h3>End of the line, for power users</h3>
        <p>Four places to go once the defaults aren’t enough.</p>
      </section>
      <div className="guide" style={place(1000, 3322, 200)}><ButtonLink href="/power-users" variant="secondary">Open the field guide</ButtonLink></div>
      <ul className="halts termini">{termini.map(([name, body, command, anchor], i) => <li key={name} style={place(ends[i] - 24, 3726, 250)}>
        <a href={"/power-users#" + anchor}>{name}</a><span>{body}</span><code>{command}</code>
      </li>)}</ul>
    </div>
  </div>
}
