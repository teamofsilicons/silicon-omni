import { Avatar } from "@teamofsilicons/silicon-ui/avatar"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Fragment } from "react"
import { Commands } from "./Commands"
import { PluginRadio } from "./PluginRadio"
import { GlowFigure } from "./GlowFigure"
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

export function Switches() {
  return <div className="switches">
    {choices.map(({ id, name }) => <Reel key={id} agent={id} name={name}>
      <GlowFigure id={id} />
    </Reel>)}
  </div>
}

// Static portraits from Silicon Accounts’ Carbon and Silicon avatar generators.
function Speaker({ id, name }: { id: string; name: string }) {
  return <strong><Avatar size="sm" name={name} src={"/landing/avatars/" + id + ".svg"} aria-hidden />{name}</strong>
}

export function Handoff() {
  return <div className="handoff feature-row" aria-labelledby="demo">
    <div>
      <span className="index-tag">Agent handoff</span>
      <h2 id="demo">Pick up where we left off.</h2>
      <p>OpenCode found a rounding error. Choose who fixes it.</p>
      <p className="fine-print">Omni keeps the transcript on your machine and shares relevant history with your chosen provider. This example makes no model calls.</p>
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
  </div>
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
