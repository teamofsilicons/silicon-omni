import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, IdentificationCard, SuitcaseRolling, Train } from "@phosphor-icons/react/dist/ssr"
import { Copy } from "@/app/landing/Copy"
import { Print } from "@/app/landing/illustrations/PrintArt"
import { commands, sitemap } from "../../facts"
import { Board } from "./Board"
import { train } from "./train"
import "./departures.css"

const steps = [
  { id: "pack", Icon: SuitcaseRolling, title: "Pack a harness", body: "Omni travels empty. Add the plugin for the harness you use.", command: commands.add },
  { id: "check-in", Icon: IdentificationCard, title: "Check in an account", body: "Create a named account, then sign in with a subscription or an API key.", command: commands.login },
  { id: "leave", Icon: Train, title: "Say where the work goes", body: "Name a kind of work and see the route before anything leaves.", command: commands.resolve },
] as const

export default function Departures() {
  return <div className="site-departures">
    <section className="hall" aria-labelledby="departures-title">
      <header>
        <h2 id="departures-title">Every request finds a way out.</h2>
        <p>An example afternoon at Omni. Choose any line to see why it runs the way it does.</p>
      </header>
      <Board />
    </section>

    <nav className="signs" aria-label="Wayfinding">
      <a href="#get-started"><ArrowUp aria-hidden weight="bold" /><span>Get started</span></a>
      <a href="/plugins"><ArrowLeft aria-hidden weight="bold" /><span>Marketplace</span></a>
      <a href="/docs"><ArrowRight aria-hidden weight="bold" /><span>Docs</span></a>
      <a href="/routing"><ArrowDown aria-hidden weight="bold" /><span>Routing</span></a>
    </nav>

    <section className="before" aria-labelledby="departures-before">
      <h2 id="departures-before">Before you travel</h2>
      <ol>{steps.map(({ id, Icon, title, body, command }) => <li key={id}>
        <Icon aria-hidden size={56} weight="fill" />
        <h3>{title}</h3><p>{body}</p>
        <div><code id={"departures-" + id} tabIndex={-1}>{command}</code><Copy text={command} name={"Copy: " + title} target={"departures-" + id} /></div>
      </li>)}</ol>
    </section>

    <div className="doors">
      <section id="enterprise" aria-labelledby="departures-company">
        <b aria-hidden>E</b>
        <div>
          <h2 id="departures-company">Company terminal</h2>
          <p>Run Omni on machines you control, keep sessions on company accounts and share plugins with your organization alone.</p>
          <a href="/enterprise">Omni for enterprise <ArrowRight aria-hidden weight="bold" size={18} /></a>
        </div>
      </section>
      <section id="power-users" aria-labelledby="departures-power">
        <b aria-hidden>P</b>
        <div>
          <h2 id="departures-power">Staff only, and that includes you</h2>
          <p>Reorder routes, swap one model for another, fork sessions and write plugins.</p>
          <a href="/power-users">Open the field guide <ArrowRight aria-hidden weight="bold" size={18} /></a>
        </div>
      </section>
    </div>

    <div className="platform">
      <div className="train"><Print scene="express" drawing={train()} alt="A blue train waits at the platform with Silicons and songbirds at its windows." /></div>
      <footer>
        {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
          <strong>{title}</strong>
          {links.map(([label, href]) => <a key={href} href={href}>{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={13} />}</a>)}
        </nav>)}
        <p>Mind the gap between <br />asking and answering.</p>
      </footer>
    </div>
  </div>
}
