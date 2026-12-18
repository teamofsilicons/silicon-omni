import { Avatar } from "@teamofsilicons/silicon-ui/avatar"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Fragment } from "react"
import { Commands } from "./Commands"
import { PluginRadio } from "./PluginRadio"
import { GlowFigure } from "./GlowFigure"
import { choices } from "./agents"

export function Switches() {
  return <div className="switches" role="radiogroup" aria-label="Who takes the next turn?">
    {choices.map(({ id, name }) => <label key={id} className={"reel " + id} htmlFor={"turn-" + id}>
      <PluginRadio group="turn" id={id} name={name} />
      <GlowFigure id={id} />
      <Avatar name={name} src={"/landing/" + id + ".svg"} size="lg" className="portrait" />
      <span className="agent-name">{name}</span>
    </label>)}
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
