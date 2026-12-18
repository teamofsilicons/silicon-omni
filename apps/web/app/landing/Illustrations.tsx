import { Avatar } from "@teamofsilicons/silicon-ui/avatar"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Fragment } from "react"
import { Commands } from "./Commands"
import { PluginRadio } from "./PluginRadio"
import { GlowFigure } from "./GlowFigure"
import { Reel } from "./Reel"
import { choices } from "./agents"

export function Switches() {
  return <div className="switches">
    {choices.map(({ id, name }) => <Reel key={id} agent={id} name={name}>
      <GlowFigure id={id} />
    </Reel>)}
  </div>
}

// Static portraits from Silicon Accounts’ Carbon and Silicon avatar generators.
function Speaker({ id, name }: { id: string; name: string }) {
  return <strong><Avatar size="sm" name={name} src={id === "custom" ? "/landing/custom.svg" : "/landing/avatars/" + id + ".svg"} aria-hidden />{name}</strong>
}

export function Handoff() {
  return <div className="handoff feature-row" aria-labelledby="demo">
    <div>
      <span className="index-tag">Agent handoff</span>
      <h2 id="demo">Switch agents mid-task.</h2>
      <p>OpenCode found a rounding error. Choose who fixes it.</p>
      <p className="fine-print">Omni saves the conversation on your machine and shares relevant history with the next provider. This demo runs without a model.</p>
    </div>
    <div className="transcript">
      <p><Speaker id="you" name="You" /><span>Why is checkout off by a cent?</span></p>
      <p><Speaker id="opencode" name="OpenCode" /><span><code>cart.ts</code> rounds each price before it adds them up.</span></p>
      <p><Speaker id="you" name="You" /><span>Fix it and add a test.</span></p>
      <fieldset className="choices">
        <legend>Who takes the next turn?</legend>
        <div className="options">
          {choices.map(({ id, name, reply }) => <Fragment key={id}>
            <PluginRadio group="turn" id={id} name={name} />
            <label htmlFor={"turn-" + id}><Chip variant="ring" size={32}>{name}</Chip></label>
            <p>
              <Speaker id={id} name={name} />
              <span id={"reply-" + id}>
                {reply}{id === "custom" && <> <Link href="/plugins">Go to marketplace <ArrowUpRight aria-hidden size={15} /></Link></>}
              </span>
            </p>
          </Fragment>)}
        </div>
      </fieldset>
    </div>
  </div>
}

export function PluginSetup() {
  return <fieldset className="choices" id="add-plugin">
    <legend>Which plugin do you want to use?</legend>
    <div className="options">
      {choices.map(({ id, name, cli }) => <Fragment key={id}>
        <PluginRadio group="setup" id={id} name={name} />
        <label htmlFor={"setup-" + id}><Chip variant="ring" size={32}>{name}</Chip></label>
        {id === "custom" ? <div id="marketplace-setup">
          <p>Run the <code>omni add</code> command on the plugin’s listing. Then run <code>omni account create work --plugin PLUGIN_ID</code>, replacing <code>PLUGIN_ID</code> with the ID from that command.</p>
          <Link className="text-link" href="/plugins">Go to marketplace <ArrowUpRight /></Link>
        </div> : <div>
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
