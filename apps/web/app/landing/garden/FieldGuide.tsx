"use client"

import { Fragment, useState, type CSSProperties } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { ArrowDown, ArrowRight, ArrowUpRight } from "@phosphor-icons/react"
import { plugins } from "../product"
import { Copy } from "../Copy"

const plants = [
  { print: "poppy", description: "Connect separate Claude subscriptions for personal and studio work. Omni gives each account its own settings and sign-in." },
  { print: "aster", description: "Use your OpenAI account on a laptop or server. Device login lets you approve a request in a browser on another machine." },
  { print: "sun", description: "Sign in with Google to use Antigravity. Omni keeps each Google sign-in separate, even when several accounts share a computer." },
  { print: "lupine", description: "Connect several providers to one OpenCode account. You can check your OpenRouter balance or use a local Ollama endpoint." },
  { print: "cosmos", description: "Connect Pi to the provider you choose. It starts with tools for reading, writing, editing and running shell commands." },
] as const

type Plant = typeof plants[number]["print"] | "fern"
// Center, relative height and angle. Only the five main flowers have targets.
const meadow: [Plant, number, number, number, boolean?][] = [
  ["fern", 7, 96, -7], ["fern", 21, 62, 16], ["fern", 93, 94, 4], ["fern", 79, 63, -18],
  ["fern", 29, 37, 11], ["fern", 71, 41, -8], ["sun", 99, 48, 8],
  ["cosmos", 0, 63, 7], ["poppy", 14, 81, -9, true], ["lupine", 89, 104, -2, true],
  ["aster", 82, 73, 7, true], ["sun", 24, 52, -6, true], ["cosmos", 75, 49, 1, true],
  ["fern", 5, 54, 1], ["fern", 89, 44, 16], ["aster", 8, 33, -5], ["sun", 85, 30, 6],
  ["fern", 17, 27, -8], ["fern", 34, 21, 19], ["fern", 64, 23, -17], ["fern", 77, 19, -7],
  ["cosmos", 31, 26, 21], ["poppy", 68, 29, -14],
]

function Butterfly() {
  return <span className="butterfly" aria-hidden>
    <span className="wings"><i /><i /></span>
    <svg viewBox="0 0 130 84" fill="#121952">
      <path d="M62 29Q62 19 53 12M68 29Q68 19 77 12" stroke="#171858" strokeWidth="1.5" fill="none" />
      <circle cx="53" cy="12" r="2" /><circle cx="77" cy="12" r="2" />
      <circle cx="65" cy="33" r="5" /><ellipse cx="65" cy="49" rx="4" ry="17" />
    </svg>
  </span>
}

export function FieldGuide() {
  const [which, setWhich] = useState(0)
  return <>
    <section className="meadow">
      <div className="garden-title">
        <h1>Room for your <br /><span className="accent">agent to grow.</span></h1>
        <p className="intro">Your agent talks to Omni. Plugins connect your Silicon to models and tools, including a harness you’ve built yourself.</p>
        <ButtonLink href="#field-guide">Meet the plugins <ArrowDown size={16} aria-hidden /></ButtonLink>
      </div>
      <div className="garden-bed">
        {meadow.map(([name, left, height, lean, live], i) => {
          const index = plants.findIndex(p => p.print === name)
          return <div key={i} className={"sprig " + name} style={{
            left: left + "%", height: height + "%", "--lean": lean + "deg", "--phase": -i * .73 + "s",
          } as CSSProperties}>
            <img src={"/prints/" + name + ".webp"} alt="" width="756" height="1182" draggable="false" />
            {live && <a aria-label={"Show " + plugins[index].name + " in the field guide"} href="#field-guide" onClick={() => setWhich(index)}>
              <span>{plugins[index].name} <ArrowDown size={13} aria-hidden /></span>
            </a>}
          </div>
        })}
        <Butterfly />
      </div>
    </section>
    <section id="field-guide" className="field-guide">
      <h2>A field guide <span className="accent">to plugins.</span></h2>
      <p className="intro">A harness lets your agent use a model and its tools. Each plugin connects one to Omni. Choose a flower to see how it works.</p>
      <fieldset className="species">
        <legend>Choose a plugin</legend>
        {plugins.map(({ name, id, cli }, i) =>
          <Fragment key={id}>
            <input type="radio" name="field-guide" checked={which === i} id={"plant-" + id} onChange={() => setWhich(i)} />
            <label htmlFor={"plant-" + id} style={{ gridRow: i + 1 }}>{name} <ArrowRight size={17} aria-hidden /></label>
            <section className="specimen" aria-label={name}>
              <div><img loading="lazy" src={"/prints/" + plants[i].print + ".webp"} alt="" width="756" height="1182" /></div>
              <div>
                <h3>{name}</h3>
                <p>{plants[i].description}</p>
                <p>{cli ? <>Install <code>{cli}</code> and add it to your PATH first.</> : "This plugin includes the Codex CLI."}</p>
                <div className="pick-command">
                  <code id={"pick-" + id} tabIndex={-1}>omni add {id}</code>
                  <Copy text={"omni add " + id} target={"pick-" + id} name={"Copy command for " + name} />
                </div>
                <a href={"/plugins/" + id} className="read-on">View in marketplace <ArrowUpRight aria-hidden size={16} /></a>
              </div>
            </section>
          </Fragment>)}
        <a href="/plugins">Any plugin <ArrowUpRight aria-hidden size={16} /></a>
      </fieldset>
      <p className="garden-build">Already have a harness? <a href="/power-users#create">Create your own plugin</a>.</p>
    </section>
  </>
}
