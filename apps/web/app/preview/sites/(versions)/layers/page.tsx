import { ArrowRight, ArrowUp, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { categories, commands, plugins, sitemap } from "../../facts"
import { Lift } from "./Lift"
import { cloud, Core, desk, fossil, lamp, open, phone, safe, Seam, silicon, Sprite } from "./pixels"
import "./layers.css"

const routes = categories.filter(({ id }) => ["code", "design", "research", "writing"].includes(id))
const name = (address: string) => { const model = address.split("/")[1]; return model[0].toUpperCase() + model.slice(1) }
const tanks = [
  ["Claude Max", "At its limit", 4, "#76d4f0"], ["Claude Pro", "Runs the same model", 78, "#76d4f0"],
  ["ChatGPT Pro", "Next on your list", 92, "#f9d94a"], ["Ollama", "On your machine", 60, "#1ab28a"],
] as const
const fossils = [fossil(82, "o", "r"), fossil(3391, "g", "l"), fossil(604, "b", "w"), fossil(15, "w", "s"), fossil(7177, "y", "o")]
const families = [["claude", "Claude"], ["chatgpt", "GPT"], ["gemini", "Gemini"]] as const

export default function Layers() {
  return <div className="site-layers">
    <Lift />

    <section className="stratum surface" id="layer-surface">
      <Sprite rows={cloud} size={9} className="cloud" /><Sprite rows={cloud} size={6} className="cloud far" />
      <div>
        <h2>Follow one request down through Omni.</h2>
        <p>Your app or agent asks for something. Six layers sit between the question and the answer, and all but the last run on your machine.</p>
        <ButtonLink href="#get-started">Get started</ButtonLink>
      </div>
      <div className="town" aria-hidden><Sprite rows={desk} size={9} /><Sprite rows={silicon} size={9} /><Sprite rows={phone} size={9} /></div>
    </section>

    <section className="stratum door" id="layer-door">
      <Seam id="layers-door" seed={311} />
      <div className="words">
        <h3>The door</h3>
        <p>Apps come in over the Agent Client Protocol or the TypeScript SDK. Nothing above ground has to know which account or model is down here.</p>
      </div>
      <ul className="doors">
        <li><a href="/docs"><code>omni acp</code><span>Start Omni from any ACP client <ArrowRight aria-hidden size={14} /></span></a></li>
        <li><a href="/power-users#integrations"><code>omni.listModels()</code><span>Connect with the SDK <ArrowRight aria-hidden size={14} /></span></a></li>
      </ul>
    </section>

    <section className="stratum sessions" id="layer-sessions">
      <Seam id="layers-sessions" seed={1187} />
      <div className="words">
        <h3>Turns settle into sessions</h3>
        <p>Each turn rests on the ones below it. Change the model and the next one gets everything underneath. Fork a session and two directions stand on the same ground.</p>
        <a href="/power-users#activity">See what carries over <ArrowRight aria-hidden size={15} /></a>
        <a href="/power-users#fork">Fork a session <ArrowRight aria-hidden size={15} /></a>
      </div>
      <figure className="bed">
        <ol reversed aria-label="Session checkout"><li data-model="Neon">Neon</li><li data-model="Astra">Astra</li><li data-model="Opus">Opus</li><li data-model="Opus">Opus</li><li data-model="Opus">Opus</li></ol>
        <ol reversed aria-label="Fork checkout-alt"><li data-model="Sonnet">Sonnet</li><li data-model="Opus">Opus</li><li data-model="Opus">Opus</li><li data-model="Opus">Opus</li></ol>
        <figcaption>Example: one session, forked after its third turn.</figcaption>
      </figure>
    </section>

    <section className="stratum routing" id="layer-routing">
      <Seam id="layers-routing" seed={52} />
      <div className="words">
        <h3>Routes branch by the work</h3>
        <p>Name a kind of work and Omni follows its root. The thickest part is the first choice. If your accounts can’t run that model, it goes one further down.</p>
        <a href="/routing">Try the routing workbench <ArrowRight aria-hidden size={15} /></a>
      </div>
      <div className="roots">{routes.map(({ id, label, models }) => <div key={id}>
        <h4>{label}</h4>
        <ol>{models.slice(0, 4).map(address => <li key={address}>{name(address)}</li>)}</ol>
      </div>)}</div>
      <aside className="tunnel" id="power-users">
        <Sprite rows={lamp} size={6} className="lamp" />
        <div><h3>Maintenance tunnel</h3>
          <p>Power users can rework any route by hand.</p>
          <ButtonLink href="/power-users" variant="secondary">Open the field guide</ButtonLink></div>
        <ul>
          <li><a href="/power-users#redirect">Send one model’s requests to another</a><code>{commands.replace}</code></li>
          <li><a href="/power-users#pin">Pin one account and model</a><code>{commands.pin}</code></li>
          <li><a href="/power-users#remote-login">Approve a server’s login from your laptop</a><code>{commands.remote}</code></li>
        </ul>
      </aside>
    </section>

    <section className="stratum accounts" id="layer-accounts">
      <Seam id="layers-accounts" seed={7713} />
      <div className="words">
        <h3>Accounts are the reservoirs</h3>
        <p>Omni draws from your largest plan first. When one runs dry it moves to another that has the same model, then to the fallbacks you chose. Paid API requests come last.</p>
        <a href="/power-users#fallback">Set your fallbacks <ArrowRight aria-hidden size={15} /></a>
      </div>
      <ul className="tanks">{tanks.map(([account, state, level, color], i) => <li key={account}>
        <span className="tank" style={{ "--level": level + "%", "--water": color } as React.CSSProperties} data-first={i ? undefined : ""}><i /></span>
        <b>{account}</b><span>{state}</span>
      </li>)}</ul>
      <aside className="tunnel vault" id="enterprise">
        <Sprite rows={safe} size={8} />
        <div><h3>Company vault</h3>
          <p>Credentials and session history stay on the machine that runs Omni. Keep a session on a company account, and publish plugins only your organization can see.</p>
          <ButtonLink href="/enterprise" variant="secondary">Omni for enterprise</ButtonLink></div>
      </aside>
    </section>

    <section className="stratum harnesses" id="layer-harnesses">
      <Seam id="layers-harnesses" seed={4099} />
      <div className="words">
        <h3>Harnesses do the digging</h3>
        <p>A harness gives a model its tools. Omni starts with none, and each one you add is a plugin.</p>
        <a href="/plugins">Browse the marketplace <ArrowRight aria-hidden size={15} /></a>
      </div>
      <ul className="fossils">
        {plugins.map(({ id, name }, i) => <li key={id}><a href={"/plugins/" + id}>
          <Sprite rows={fossils[i]} size={8} /><b>{name}</b><code>omni add {id}</code>
        </a></li>)}
        <li><a href="/power-users#create" className="yours"><Sprite rows={open} size={8} /><b>Yours</b><code>{commands.init}</code></a></li>
      </ul>
    </section>

    <section className="stratum models" id="layer-models">
      <Seam id="layers-models" seed={260} />
      <div className="words">
        <h3>Models answer</h3>
        <p>This is the one layer that isn’t yours. The prompt goes to the provider on your route, or to a local model, and the answer takes the same way back up.</p>
      </div>
      <dl className="address" aria-label="A model address">
        {[["claude", "Family"], ["opus", "Name"], ["latest", "Version"], ["high", "Effort"]].map(([value, label]) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}
      </dl>
      <ul className="families">{families.map(([file, label]) => <li key={file} data-family={file}><img src={`/landing/${file}.svg`} alt="" width="22" height="22" />{label}</li>)}<li>Open models</li></ul>
      <footer>
        <a className="up" href="#layer-surface"><ArrowUp aria-hidden size={18} /> Ride back up</a>
        {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}><strong>{title}</strong>
          {links.map(([label, href]) => <a key={href} href={href}>{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={12} />}</a>)}
        </nav>)}
      </footer>
      <Core />
    </section>
  </div>
}
