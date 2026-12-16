import { ArrowDownRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Fragment } from "react"
import { Commands } from "./Commands"
import { PluginRadio } from "./PluginRadio"
import { Reel } from "./Reel"

// These examples also ship in the static HTML, independent of marketplace availability.
const plugins = [
  { id: "claude-code", name: "Claude Code", cli: "claude", reply: "I’ll move rounding after the sum and add a test for the missing cent." },
  { id: "codex", name: "Codex", cli: null, reply: "I’ll round the total once in cart.ts and test a three-item cart." },
  { id: "antigravity", name: "Antigravity", cli: "agy", reply: "I’ll add a failing checkout test first, then round only the final total." },
  { id: "opencode", name: "OpenCode", cli: "opencode", reply: "I’ll fix cart.ts and check that splitting a line item leaves the total unchanged." },
  { id: "pi", name: "Pi", cli: "pi", reply: "I’ll sum the unrounded prices, then test that the receipt matches checkout." },
]

// Reels and transcript labels share a single native radio group.
export function Switches() {
  return <div className="switches">
    <img src="/landing/reels.webp" width="1664" height="1457" alt="Five coding agents connected to Omni by a continuous blue cord." fetchPriority="high" />
    {plugins.map(({ id, name }) => <Reel key={id} agent={id}>{name}</Reel>)}
  </div>
}

export function Handoff() {
  return <section className="handoff" aria-labelledby="demo">
    <div className="handoff-title">
      <span className="index-tag">Try it <ArrowDownRight /></span>
      <h2 id="demo">Pass the task.</h2>
      <p>Pick a reel or a name to see who takes the next turn. This example runs without calling a model.</p>
    </div>
    <div className="transcript">
      <p><strong>You</strong><span>Why is checkout off by a cent?</span></p>
      <p><strong>OpenCode</strong><span>In cart.ts, you’re rounding each item before adding it up.</span></p>
      <p><strong>You</strong><span>Fix it and add a test.</span></p>
      <fieldset className="choices">
        <legend>Who takes the next turn?</legend>
        <div className="options" aria-live="polite">
          {plugins.map(({ id, name, reply }) => <Fragment key={id}>
            <PluginRadio group="turn" id={id} name={name} />
            <label htmlFor={"turn-" + id}>{name}</label>
            <p><strong>{name}</strong><span>{reply}</span></p>
          </Fragment>)}
        </div>
      </fieldset>
    </div>
    <div className="handoff-aside">
      <p>Omni stores the transcript locally and sends relevant history to the provider you choose. Each account signs in separately.</p>
      <Link className="text-link" href="/power-users">Power users <ArrowUpRight /></Link>
    </div>
  </section>
}

export function PluginSetup() {
  return <fieldset className="choices" id="add-plugin">
    <legend>Which agent do you want to use?</legend>
    <div className="options">
      {plugins.map(({ id, name, cli }) => <Fragment key={id}>
        <PluginRadio group="setup" id={id} name={name} />
        <label htmlFor={"setup-" + id}>{name}</label>
        <div>
          <p><Link href={"/plugins/" + id}>{name}</Link> {cli
            ? <>needs its own CLI. Install <code>{cli}</code> and make sure it’s on your PATH.</>
            : <>includes the Codex CLI.</>} If <code>work</code> is taken, pick another name and use it throughout.</p>
          <Commands id={"add-" + id} title={"Install " + name + " and create a local account"} text={`omni add ${id}
omni plugin list
omni account create work --plugin ${id}
omni auth methods ${id}`} />
        </div>
      </Fragment>)}
    </div>
  </fieldset>
}
