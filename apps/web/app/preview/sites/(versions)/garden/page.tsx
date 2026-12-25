import type { CSSProperties, ReactNode } from "react"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Print } from "@/app/landing/illustrations/PrintArt"
import { greenhouse } from "@/app/landing/illustrations/prints/greenhouse"
import { categories, plugins, sitemap } from "../../facts"
import { Bird, Cans, Gate, Nest, Plant, PlantLibrary, Tree, Walker, type PlantId } from "./plants"
import { Walk } from "./Walk"
import "./garden.css"

const beds: [string, PlantId][] = [["code", "cornflower"], ["design", "tulip"], ["research", "foxglove"], ["writing", "daisy"]]
const rows: [string, string, PlantId][] = [["Redirect a model", "redirect", "carrot"], ["Fork a session", "fork", "tomato"], ["Pin an account", "pin", "cabbage"], ["Create a plugin", "create", "leek"]]
const name = (model: string) => { const word = model.split("/")[1]; return word[0].toUpperCase() + word.slice(1) }

/* Marks scattered over one tile, repeated as the ground. */
function ground(size: number, count: number, colors: string[], seed: number, blade = false) {
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const marks = Array.from({ length: count }, () => {
    const x = Math.floor(random() * size / 4) * 4, y = Math.floor(random() * size / 4) * 4, color = colors[Math.floor(random() * colors.length)]
    return `<rect x="${x}" y="${y}" width="3.4" height="${blade && random() > .5 ? 7.4 : 3.4}" rx="1" fill="${color}"/>`
  }).join("")
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${marks}</svg>`)}")`
}
const grounds = {
  "--grass": ground(240, 74, ["#b9dc97", "#cbe6ad", "#a3cf86", "#d5edba"], 71, true),
  "--ripples": ground(200, 90, ["#6fcbe8", "#b9ecf7", "#59b8e2", "#d9f6fa"], 33),
  "--soil": ground(160, 80, ["#5d3a3a", "#38202a", "#6e4740", "#2f1a25"], 12),
  "--leaves": ground(120, 210, ["#0b7f73", "#1ab28a", "#04606b", "#4fc495"], 5),
} as CSSProperties

/* A ragged pixel edge between two kinds of ground. */
function Edge({ seed, flip }: { seed: number; flip?: boolean }) {
  let height = 20, d = "M0 60"
  for (let x = 0; x < 2000; x += 8) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    height = Math.max(4, Math.min(48, height + [-8, 0, 0, 8][seed >>> 30]))
    d += `V${height}H${x + 8}`
  }
  return <svg className="ground-edge" data-flip={flip || undefined} viewBox="0 0 2000 60" aria-hidden focusable="false"><path d={d + "V60Z"} fill="currentColor" /></svg>
}

/* Enters at one point of the top edge and leaves at one of the bottom, always heading straight down, so the pieces join up. */
function Path({ from, by, to, narrow = "M89 0C89 25 92 25 92 50S89 75 89 100" }: { from: number; by: number; to: number; narrow?: string }) {
  const wide = `M${from} 0C${from} 22 ${by} 24 ${by} 50S${to} 78 ${to} 100`
  return <>{[["wide", wide], ["narrow", narrow]].map(([kind, d]) =>
    <svg key={kind} className={"path " + kind} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden focusable="false">
      <path className="path-edge" d={d} /><path className="path-sand" d={d} /><path className="path-stones" d={d} /><path className="path-stones other" d={d} data-path="" />
    </svg>)}</>
}

function Scatter({ plants }: { plants: [PlantId, number, number, number?][] }) {
  return <div className="scatter" aria-hidden>{plants.map(([id, x, y, size = 1], i) =>
    <span key={i} style={{ left: x + "%", top: y + "%", "--size": size } as CSSProperties}><Plant id={id} /></span>)}</div>
}

function Sign({ title, children, link }: { title: string; children?: ReactNode; link?: [string, string] }) {
  return <div className="signpost"><div>
    <h3>{title}</h3>{children}
    {link && <a className="read-on" href={link[1]}>{link[0]} <ArrowRight aria-hidden size={16} /></a>}
  </div></div>
}

export default function Garden() {
  return <div className="site-garden" style={grounds}>
    <PlantLibrary />
    <Walk walker={<Walker />}>
      <section className="place entrance">
        <Edge seed={18} />
        <Path from={50} by={52} to={60} />
        <Scatter plants={[["tuft", 5, 16], ["daisy", 14, 82], ["daisy", 17, 87, .8], ["bush", 32, 78, 1.5], ["tuft", 40, 12], ["cornflower", 71, 26], ["tuft", 76, 62], ["bush", 88, 40, 1.8], ["tulip", 93, 70], ["tulip", 90, 76, .85]]} />
        <div className="welcome"><h2>Follow the path.</h2><p>Omni sits between your agents and the models you already pay for. This is the ground it covers.</p></div>
      </section>

      <section className="place cans">
        <Path from={60} by={42} to={46} />
        <Scatter plants={[["tuft", 6, 78], ["cornflower", 36, 84], ["tuft", 56, 24], ["tuft", 95, 20], ["foxglove", 53, 84, 1.1]]} />
        <Sign title="When one can is empty, pick up the next." link={["Set your own order", "/power-users#fallback"]}>
          <p>Omni moves work to another account that can run the same model, then to the fallbacks you chose. Equal plans take turns.</p>
        </Sign>
        <figure><Cans /><figcaption><span>Claude Max<small>at its limit</small></span><span>Claude Pro<small>working</small></span><span>ChatGPT Pro<small>next</small></span></figcaption></figure>
      </section>

      <section className="place lake">
        <div className="water"><Edge seed={92} /><Edge seed={311} flip /></div>
        <i className="bridge" />
        <Path from={46} by={46} to={46} narrow="M89 0V100" />
        <Scatter plants={[["lily", 10, 38, 1.5], ["lily", 24, 60, 1.8], ["lily", 33, 34, 1.1], ["reed", 4, 13, 1.6], ["reed", 8, 14, 1.3], ["reed", 95, 74, 1.7], ["reed", 91, 77, 1.3], ["lily", 88, 34, 1.4], ["lily", 57, 70, 1.2]]} />
        <span className="stake near">Opus</span><span className="stake far">Astra</span>
        <Sign title="Change the model and walk on." link={["See what carries over", "/power-users#activity"]}>
          <p>Switch between any two turns. The next model gets the whole conversation so far.</p>
        </Sign>
      </section>

      <section className="place beds">
        <Path from={46} by={64} to={54} />
        <Scatter plants={[["tuft", 40, 12], ["bush", 84, 44, 1.6], ["tuft", 4, 92], ["tuft", 76, 95]]} />
        <Sign title="Each kind of work has its own bed." link={["Try the routing workbench", "/routing"]}>
          <p>Ask for the work instead of a model. Omni goes down that list until it reaches one your accounts can run.</p>
        </Sign>
        {beds.map(([id, plant]) => {
          const { label, models } = categories.find(category => category.id === id)!
          return <div key={id} className={"bed " + id}>
            <div aria-hidden>{Array.from({ length: 11 }, (_, i) => <Plant key={i} id={plant} />)}</div>
            <p className="stake"><strong>{label}</strong> {models.slice(0, 3).map(name).join(", ")}</p>
          </div>
        })}
      </section>

      <section className="place oak">
        <Path from={54} by={60} to={52} />
        <Scatter plants={[["tuft", 5, 90], ["daisy", 40, 93], ["daisy", 44, 90, .8], ["tuft", 90, 14], ["bush", 94, 88, 1.7]]} />
        <div className="branches">
          <Tree />
          <ul>
            {plugins.map(({ id, name }, i) => <li key={id}><a href={"/plugins/" + id}><Bird kind={i} /><span>{name}</span></a></li>)}
            <li><a href="/power-users#create"><Nest /><span>Yours</span></a></li>
          </ul>
        </div>
        <Sign title="Any harness can land here." link={["Browse the marketplace", "/plugins"]}>
          <p>Omni speaks to each one through a plugin. It starts with none, so add the ones you use, or build a nest for your own.</p>
        </Sign>
      </section>

      <section className="place glasshouse">
        <Path from={52} by={24} to={34} />
        <Scatter plants={[["tuft", 8, 18], ["tulip", 10, 60], ["tulip", 13, 65, .85], ["tuft", 40, 88], ["bush", 5, 86, 1.6]]} />
        <Print scene="greenhouse" drawing={greenhouse()} alt="Three Silicons grow in terracotta pots inside a glass greenhouse." />
        <div className="signpost"><div>
          <h3>Your company’s agents, on your company’s ground.</h3>
          <p>Omni runs on the machines you choose. History and credentials stay there, and you can keep your own plugins private to your organization.</p>
          <ButtonLink href="/enterprise" size="sm">Omni for enterprise</ButtonLink>
        </div></div>
      </section>

      <section className="place kitchen">
        <Path from={34} by={60} to={50} />
        <Scatter plants={[["tuft", 94, 90], ["bush", 5, 88, 1.5], ["cornflower", 56, 5]]} />
        <ul>{rows.map(([label, anchor, plant]) => <li key={anchor}>
          <a className="stake" href={"/power-users#" + anchor}>{label}</a>
          <div aria-hidden>{Array.from({ length: 6 }, (_, i) => <Plant key={i} id={plant} />)}</div>
        </li>)}</ul>
        <div className="signpost"><div>
          <h3>Power users dig deeper.</h3>
          <p>Every default can be turned over: the order of plans, the lists of models, even which model answers.</p>
          <ButtonLink href="/power-users" size="sm" variant="secondary">Open the field guide</ButtonLink>
        </div></div>
      </section>

      <section className="place exit">
        <Path from={50} by={50} to={50} narrow="M89 0V38C89 52 50 44 50 60V100" />
        <div className="hedge" aria-hidden><Edge seed={7} /></div>
        <Gate />
        <div className="signpost"><div>
          <h3>The gate is open.</h3>
          <p>Connect one account and send your first request.</p>
          <p className="actions"><ButtonLink href="#get-started" size="sm">Get started</ButtonLink><ButtonLink href="/docs" size="sm" variant="secondary">Read the docs</ButtonLink></p>
        </div></div>
      </section>
    </Walk>

    <footer>
      <Edge seed={55} />
      <div className="sprouts" aria-hidden>{(["tuft", "tulip", "tuft", "daisy", "cornflower", "tuft", "foxglove", "tulip", "tuft", "daisy", "tuft", "cornflower", "tulip", "tuft"] as PlantId[]).map((id, i) => <Plant key={i} id={id} />)}</div>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}><strong>{title}</strong>{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</nav>)}
    </footer>
  </div>
}
