import { Fragment, type ReactNode } from "react"
import { ArrowDown, ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Copy } from "@/app/landing/Copy"
import { Mark } from "@/app/mark"
import { categories, commands, plugins, sitemap } from "../../facts"
import { Bird, Potted } from "./art"
import { Address, Device, Fork, Hopper, Meters, Private, Swap, Tiers, Turns } from "./Tiles"
import "./mosaic.css"

const work = categories.filter(({ id }) => ["code", "design", "research", "writing"].includes(id))
const guides = [["Redirect a model", "redirect"], ["Fork a session", "fork"], ["Pin an account", "pin"], ["Build a plugin", "create"]]

function Tile({ area, title, children }: { area: string; title: ReactNode; children?: ReactNode }) {
  return <section className={"tile " + area}><h3>{title}</h3>{children}</section>
}
function LinkTile({ area, title, href, note }: { area: string; title: string; href: string; note?: string }) {
  const Arrow = href.startsWith("#") ? ArrowDown : href.startsWith("http") ? ArrowUpRight : ArrowRight
  return <a className={"tile " + area} href={href}><h3>{title}</h3>{note && <p>{note}</p>}<Arrow aria-hidden size={26} /></a>
}

export default function Mosaic() {
  return <div className="site-mosaic">
    <h2 className="mosaic-hidden">Silicon Omni, piece by piece</h2>
    <div className="wall">
      <Tile area="acc" title="When an account runs out, work moves to the next one."><Meters /></Tile>

      <Tile area="kinds" title="Name the work and Omni finds the model.">
        <fieldset><legend className="mosaic-hidden">Kind of work</legend>
          {work.map(({ id, label, models }, i) => <Fragment key={id}>
            <input type="radio" name="mosaic-work" id={"mosaic-" + id} defaultChecked={i === 0} />
            <label htmlFor={"mosaic-" + id}>{label}</label>
            <ol>{models.slice(0, 4).map(model => <li key={model}>{model.split("/")[1]}</li>)}</ol>
          </Fragment>)}
        </fieldset>
      </Tile>

      <div className="tile bird"><Hopper><Bird kind={0} /></Hopper></div>
      <LinkTile area="start" title="Get started" href="#get-started" />
      <Tile area="rr" title="Equal plans take turns."><Turns /></Tile>

      <section className="tile ent">
        <h3><a href="/enterprise">Your company’s agents, on your company’s ground. <ArrowRight aria-hidden size={18} /></a></h3>
        <Private />
        <Potted />
      </section>

      <Tile area="addr" title="Any model has an address."><Address /></Tile>
      <Tile area="copy" title="Omni starts empty. Add what you use.">
        <div><code id="mosaic-add">{commands.add}</code><Copy text={commands.add} name="Copy the command" target="mosaic-add" /></div>
      </Tile>

      <Tile area="swap" title={<>Change the model.<br /> The conversation stays.</>}><Swap /></Tile>

      <section className="tile wire">
        <h3><a href="/plugins">Bring any harness <ArrowRight aria-hidden size={18} /></a></h3>
        <ul>
          {plugins.map(({ id, name }, i) => <li key={id}><a href={"/plugins/" + id}><Bird kind={i} /><span>{name}</span></a></li>)}
          <li><a href="/power-users#create"><Bird kind={5} /><span>Yours</span></a></li>
        </ul>
      </section>

      <Tile area="fork" title="Try it two ways."><Fork /></Tile>
      <Tile area="tier" title="Choose which plans go first."><Tiers /></Tile>
      <section className="tile pow">
        <h3><a href="/power-users">Power users change the defaults. <ArrowRight aria-hidden size={18} /></a></h3>
        <ul>{guides.map(([label, anchor]) => <li key={anchor}><a href={"/power-users#" + anchor}>{label}<ArrowRight aria-hidden size={16} /></a></li>)}</ul>
      </section>
      <section className="tile remo">
        <h3><a href="/power-users#remote-login">Approve a server from your laptop. <ArrowRight aria-hidden size={16} /></a></h3><Device />
      </section>
      <section className="tile home"><h3>~/.omni</h3><p>Sessions and credentials stay on this machine.</p></section>
      <LinkTile area="sdk" title="omni.listModels()" note="Build it into your app with the TypeScript SDK." href={sitemap[2].links[2][1]} />
      <LinkTile area="docs" title="Docs" href="/docs" />

      <a className="tile f1" href="#start" aria-label="Back to the top"><Mark h={34} ramp /><span>Silicon Omni</span></a>
      {sitemap.map(({ title, links }, i) => <nav key={title} className={"tile f" + (i + 2)} aria-label={title}>
        {links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
      </nav>)}
    </div>
  </div>
}
