import type { ReactNode } from "react"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { FocusMatrix, type Plate } from "@/app/landing/illustrations/FocusMatrix"
import { categories, plugins, sitemap } from "../../facts"
import { bird, feather, key, knob, lantern } from "./art"
import "./poster.css"

const word = (address: string) => { const name = address.split("/")[1]; return name[0].toUpperCase() + name.slice(1) }

function Art({ plate, box, alt }: { plate: Plate; box: string; alt: string }) {
  return <svg className="art" viewBox={box} role="img" aria-label={alt}><FocusMatrix plate={plate} illustrated /></svg>
}
function Go({ href, children }: { href: string; children: ReactNode }) {
  return <a className="go" href={href}>{children} <ArrowRight aria-hidden weight="bold" /></a>
}

export default function Poster() {
  return <div className="site-poster">
    <section className="limit">
      <Art plate={lantern()} box="60 0 280 430" alt="A paper lantern, lit" />
      <h2>One<br />runs<br />out.</h2>
      <p>An account reaches its limit. Omni finds another that runs the same model, and your agent keeps its place.</p>
      <Go href="/power-users#fallback">Set your fallbacks</Go>
    </section>
    <section className="next"><h2>The next one lights up.</h2></section>
    <div className="halves">
      <section className="change">
        <Art plate={feather()} box="40 20 320 440" alt="A blue feather" />
        <h2>New model.</h2>
      </section>
      <section className="same">
        <h2>Same thread.</h2>
        <p>Change models between turns. The next one gets the conversation so far. Fork the session when you want to try two.</p>
        <Go href="/power-users#activity">See what carries over</Go>
      </section>
    </div>
    <section className="kinds">
      <h2>Ask for the work.</h2>
      <dl>
        {categories.slice(0, 4).map(({ id, label, models }) => <div key={id}><dt>{label}</dt><dd>{models.slice(0, 3).map(word).join(", then ")}</dd></div>)}
      </dl>
      <p>Omni goes down the list until your accounts can run one.</p>
      <Go href="/routing">Try the routing workbench</Go>
    </section>
    <section className="harness">
      <Art plate={bird()} box="20 0 400 430" alt="A songbird in a mask, looking left" />
      <h2>Bring your own.</h2>
      <ul>
        {plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}>{name}</a></li>)}
        <li><a href="/power-users#create">Or build one</a></li>
      </ul>
      <Go href="/plugins">All plugins</Go>
    </section>
    <section className="company">
      <Art plate={key()} box="30 100 970 280" alt="A gold key" />
      <h2>Company keys stay in the company.</h2>
      <p>Run Omni on machines you own. Credentials and history stay on them, and a pinned session never leaves its account.</p>
      <Go href="/enterprise">Omni for enterprise</Go>
    </section>
    <div className="halves uneven">
      <section className="power">
        <h2>Turn every knob.</h2>
        <p>Routes, replacements, remote logins and plugins of your own.</p>
        <Go href="/power-users">For power users</Go>
      </section>
      <section className="dial"><Art plate={knob()} box="0 0 480 480" alt="A round dial turned most of the way up" /></section>
    </div>
    <section className="begin">
      <h2><a href="#get-started">Start.</a></h2>
      <footer>
        {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</nav>)}
      </footer>
    </section>
  </div>
}
