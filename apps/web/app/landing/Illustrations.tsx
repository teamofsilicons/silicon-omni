import { Avatar } from "@teamofsilicons/silicon-ui/avatar"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Fragment } from "react"
import { Commands } from "./Commands"
import { PluginRadio } from "./PluginRadio"
import { Reel } from "./Reel"

// These examples also ship in the static HTML, independent of marketplace availability.
const choices = [
  { id: "claude-code", name: "Claude Code", cli: "claude", reply: "I’ll move rounding after the sum and add a test for the missing cent." },
  { id: "codex", name: "Codex", cli: null, reply: "I’ll round the total once in cart.ts and test a three-item cart." },
  { id: "antigravity", name: "Antigravity", cli: "agy", reply: "I’ll add a failing checkout test first, then round only the final total." },
  { id: "opencode", name: "OpenCode", cli: "opencode", reply: "I’ll fix cart.ts and check that splitting a line item leaves the total unchanged." },
  { id: "pi", name: "Pi", cli: "pi", reply: "I’ll sum the unrounded prices, then test that the receipt matches checkout." },
  {
    id: "custom",
    cli: null,
    name: "Your plugin",
    reply: "I’ll run your checkout test against our billing rules.",
  },
] as const

// The illustration and the example share a single group of native radios.
// Every wire ends at the centre of its corresponding avatar.
export function Switches() {
  return <div className="switches">
    <svg className="traces" aria-hidden viewBox="0 0 600 432" fill="none">
      <defs>
        <g id="elbow">
          <path d="M145 66h54q16 0 16 16v37q0 7 5 12l42 42" />
          <circle cx="215" cy="100" r="3.5" fill="var(--surface)" />
        </g>
        <g id="straight">
          <path d="M64 207h190" />
          <circle cx="160" cy="207" r="3.5" fill="var(--surface)" />
        </g>
      </defs>
      <use className="claude-code" href="#elbow" />
      <use className="codex" href="#straight" />
      <use className="antigravity" href="#elbow" transform="translate(0 414) scale(1 -1)" />
      <use className="opencode" href="#elbow" transform="translate(600 0) scale(-1 1)" />
      <use className="pi" href="#straight" transform="translate(600 0) scale(-1 1)" />
      <use className="custom" href="#elbow" transform="translate(600 414) scale(-1 -1)" />
      <path d="M33 25v12m-6-6h12m528-6v12m-6-6h12M33 395v12m-6-6h12m528-6v12m-6-6h12" />
    </svg>
    <img className="silicon" src="/landing/silicon.svg" width="240" height="240" alt="A Silicon connected to five coding agents and a slot for your own plugin." fetchPriority="high" />
    {choices.map(({ id, name }) => <Reel key={id} agent={id} name={name} />)}
  </div>
}

// Static portraits from Silicon Accounts’ Carbon and Silicon avatar generators.
function Speaker({ id, name }: { id: string; name: string }) {
  return <strong><Avatar size="sm" name={name} src={"/landing/avatars/" + id + ".svg"} aria-hidden />{name}</strong>
}

export function Handoff() {
  return <section className="handoff feature-row" aria-labelledby="demo">
    <div>
      <span className="index-tag">01 / Agent handoff</span>
      <h2 id="demo">Pick up where we left off.</h2>
      <p>OpenCode found the rounding error. Choose an agent to fix it and see how the conversation continues.</p>
      <p className="fine-print">Omni saves the conversation locally and shares relevant history with the provider you choose. This demo makes no model calls.</p>
    </div>
    <div className="transcript">
      <p><Speaker id="you" name="You" /><span>Why is checkout off by a cent?</span></p>
      <p><Speaker id="opencode" name="OpenCode" /><span><code>cart.ts</code> rounds each price before it adds them up.</span></p>
      <p><Speaker id="you" name="You" /><span>Fix it and add a test.</span></p>
      <fieldset className="choices">
        <legend>Who takes the next turn?</legend>
        <div className="options" aria-live="polite">
          {choices.map(({ id, name, reply }) => <Fragment key={id}>
            <PluginRadio group="turn" id={id} name={name} />
            <label htmlFor={"turn-" + id}><Chip variant="ring" size={32}>{name}</Chip></label>
            <p><Speaker id={id} name={name} /><span>{reply}{id === "custom" && <> <Link href="/docs/plugins">Create your plugin <ArrowUpRight aria-hidden size={15} /></Link></>}</span></p>
          </Fragment>)}
        </div>
      </fieldset>
    </div>
  </section>
}

function Starter() {
  return <div>
    <p>Build your own integration with Omni 2.3+ and Python 3.9+. From a parent folder, create a new <code>my-plugin</code> directory and try the offline reply.</p>
    <Commands id="init-plugin" title="Create and test your plugin" text={'omni init my-plugin &&\n  ./my-plugin/omni-plugin --test "Hello"'} />
    <p>The starter echoes your message. Replace <code>respond</code> in <code>my-plugin/integration.py</code> to connect your tool. Nothing is installed or published by this test.</p>
    <Link className="text-link" href="/docs/plugins">Plugin authoring guide <ArrowUpRight /></Link>
    <Link className="text-link" href="/plugins">Explore the marketplace <ArrowUpRight /></Link>
  </div>
}

export function PluginSetup() {
  return <fieldset className="choices" id="add-plugin">
    <legend>Which plugin do you want to use?</legend>
    <div className="options">
      {choices.map(({ id, name, cli }) => <Fragment key={id}>
        <PluginRadio group="setup" id={id} name={name} />
        <label htmlFor={"setup-" + id}><Chip variant="ring" size={32}>{name}</Chip></label>
        {id === "custom" ? <Starter /> : <div>
          <p><Link href={"/plugins/" + id}>{name}</Link> {cli
            ? <>needs its own CLI. Install <code>{cli}</code> and make sure it’s on your PATH.</>
            : <>includes the Codex CLI.</>} If <code>work</code> is taken, pick another name and use it throughout.</p>
          <Commands id={"add-" + id} title={"Install " + name + " and create a local account"} text={`omni add ${id}
omni plugin list
omni account create work --plugin ${id}
omni auth methods ${id}`} />
        </div>}
      </Fragment>)}
    </div>
  </fieldset>
}
