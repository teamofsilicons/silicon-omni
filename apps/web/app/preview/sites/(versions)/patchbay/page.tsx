import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Print } from "@/app/landing/illustrations/PrintArt"
import { DEFAULT_TIER_ORDER, PLUGINS_REGISTRY, TIER_META } from "@/lib/omni-data"
import { commands, plugins, sitemap } from "../../facts"
import { bird } from "./bird"
import { Panel } from "./Panel"
import { Recorder, Selector } from "./Units"
import "./patchbay.css"

const families: Record<string, string> = { claude: "Claude", gpt: "GPT", gemini: "Gemini" }
function runs(id: string) {
  const all = PLUGINS_REGISTRY.find(plugin => plugin.id === id)?.families ?? []
  return all.length > 3 ? "Claude, GPT, Gemini and open models" : all.map(name => families[name]).join(" and ")
}

export default function Patchbay() {
  return <div className="site-patchbay">
    <header>
      <h2>Plug any agent into any account.</h2>
      <p>This is what Omni does behind your agents. Move a cable yourself, or put an account at its limit and Omni moves it for you.</p>
      <Print scene="bluebird" drawing={bird()} alt="A small blue bird perches on top of the patch panel." />
    </header>
    <Panel />

    <div className="rack">
      <section className="unit" aria-labelledby="patch-order">
        <div className="label">
          <h3 id="patch-order">Accounts have an order</h3>
          <p>Omni reaches for your largest plan first and paid API requests last. Equal plans take turns by session. When nothing can run the same model, it follows the fallbacks you chose.</p>
          <a href="/power-users#fallback">Set your fallbacks <ArrowRight aria-hidden size={15} /></a>
        </div>
        <ol className="meters">
          {DEFAULT_TIER_ORDER.map((tier, i) => <li key={tier}>
            <span className="meter" aria-hidden>{Array.from({ length: 12 }, (_, n) => <i key={n} data-on={n >= i * 2 ? "" : undefined} />)}</span>
            <b>{tier}</b><span>{TIER_META[tier].label.replace(/ plan$| weights$| requests$/, "").replace(tier, "Plan")}</span>
          </li>)}
        </ol>
      </section>

      <section className="unit dark" aria-labelledby="patch-tape">
        <div className="label">
          <h3 id="patch-tape">One tape, any model</h3>
          <p>Change the model between turns. The next one gets the conversation so far, so the tape never starts over.</p>
          <a href="/power-users#activity">See what carries over <ArrowRight aria-hidden size={15} /></a>
        </div>
        <Recorder />
      </section>

      <section className="unit" aria-labelledby="patch-work">
        <div className="label">
          <h3 id="patch-work">Select the work</h3>
          <p>Ask for a kind of work instead of a model. Omni goes down that list until your accounts can run one.</p>
          <a href="/routing">Try the routing workbench <ArrowRight aria-hidden size={15} /></a>
        </div>
        <Selector />
      </section>

      <section className="unit slots" aria-labelledby="patch-modules">
        <div className="label">
          <h3 id="patch-modules">Harness modules</h3>
          <p>Omni ships empty. Slide in the harness you use as a plugin.</p>
          <a href="/plugins">Open the marketplace <ArrowRight aria-hidden size={15} /></a>
        </div>
        <ul>
          {plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}><i /><b>{name}</b><span>{runs(id)}</span><code>omni add {id}</code><i /></a></li>)}
          <li><a href="/power-users#create" className="empty"><b>Yours</b><code>{commands.init}</code></a></li>
        </ul>
      </section>

      <div className="halves">
        <section className="unit" id="enterprise" aria-labelledby="patch-company">
          <i className="lock" aria-hidden />
          <div className="label">
            <h3 id="patch-company">Company rack</h3>
            <p>Run Omni on machines you control. Pin sessions to company accounts, and publish plugins only your organization can see.</p>
            <a href="/enterprise">Omni for enterprise <ArrowRight aria-hidden size={15} /></a>
          </div>
        </section>
        <section className="unit" id="power-users" aria-labelledby="patch-power">
          <div className="label">
            <h3 id="patch-power">Service panel</h3>
            <p>Power users can take the cover off. Each screw is a command.</p>
            <a href="/power-users">Open the field guide <ArrowRight aria-hidden size={15} /></a>
          </div>
          <ul className="service">
            <li><a href="/power-users#redirect">Swap one model for another</a></li>
            <li><a href="/power-users#fork">Fork a session</a></li>
            <li><a href="/power-users#pin">Pin an account</a></li>
            <li><a href="/power-users#remote-login">Sign in on a server</a></li>
          </ul>
        </section>
      </div>
    </div>

    <footer>
      <a className="power" href="#get-started"><i aria-hidden />Get started</a>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
        <strong>{title}</strong>
        {links.map(([label, href]) => <a key={href} href={href}><i aria-hidden />{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={12} />}</a>)}
      </nav>)}
    </footer>
  </div>
}
