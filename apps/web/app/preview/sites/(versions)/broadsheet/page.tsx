import type { ReactNode } from "react"
import { CloudRain, CloudSun, House, Sun } from "@phosphor-icons/react/dist/ssr"
import { Print, PrintArt } from "@/app/landing/illustrations/PrintArt"
import { lanterns } from "@/app/landing/illustrations/prints/lanterns"
import { CATEGORIES_UPDATED_AT, PLUGINS_REGISTRY } from "@/lib/omni-data"
import { categories, commands, sitemap } from "../../facts"
import "./broadsheet.css"

const date = new Intl.DateTimeFormat("en-US", { dateStyle: "long", timeZone: "UTC" }).format(new Date(CATEGORIES_UPDATED_AT))
const odd: Record<string, string> = { "k-pro": "Kimi K Pro", v4: "DeepSeek V4", glm: "GLM" }
const model = (address: string) => { const name = address.split("/")[1]; return odd[name] ?? name[0].toUpperCase() + name.slice(1) }

// The two editions share one page. Radio buttons choose which words show.
function Edition({ morning, evening }: { morning: ReactNode; evening: ReactNode }) {
  return <><span className="am">{morning}</span><span className="pm">{evening}</span></>
}

const forecast = [
  ["Claude Max", <Edition key="a" morning={<CloudRain aria-hidden />} evening={<Sun aria-hidden />} />, <Edition key="b" morning="At its limit. Clears at the reset." evening="Clear again. Takes new work first." />],
  ["Claude Pro", <Sun key="a" aria-hidden />, <Edition key="b" morning="Clear. Carrying today’s work." evening="Clear. Next in line." />],
  ["ChatGPT Pro", <CloudSun key="a" aria-hidden />, "Fair. Waiting as a fallback."],
  ["Local models", <House key="a" aria-hidden />, "Indoors. No weather to speak of."],
] as const

const offers: Record<string, string> = {
  "claude-code": "Runs Fable, Opus, Sonnet and Haiku. Keeps each Claude account in its own room.",
  codex: "Drives Astra, Sol, Terra and Luna. Effort and fast tiers on request.",
  antigravity: "Brings Gemini 4 and the Anthropic models offered in Antigravity.",
  opencode: "Speaks to many providers, OpenRouter and local models already installed.",
  pi: "Light on its feet. Contributes every model set up on your Pi profiles.",
}

const notices = [
  ["Redirected.", "Requests for one model can be sent to another by rule.", commands.replace, "redirect"],
  ["Pinned.", "A session with one account and no fallbacks stays where it is.", commands.pin, "pin"],
  ["Signed in from afar.", "Start a login on a server and approve it on your laptop.", commands.remote, "remote-login"],
]

export default function Broadsheet() {
  return <div className="site-broadsheet" lang="en">
    <header>
      <p className="ear">Routing lists revised<br />{date}</p>
      <h2>The Omni Courier</h2>
      <fieldset className="ear">
        <legend>Choose an edition</legend>
        <input type="radio" name="edition" id="morning-edition" defaultChecked /><label htmlFor="morning-edition">Morning</label>
        <input type="radio" name="edition" id="evening-edition" /><label htmlFor="evening-edition">Evening</label>
      </fieldset>
      <nav aria-label="In this paper">
        {[["Accounts", "lead"], ["Sessions", "sessions"], ["Listings", "listings"], ["Classifieds", "classifieds"], ["Company", "company"], ["Power users", "notices"]].map(([label, id]) =>
          <a key={id} href={"#paper-" + id}>{label}</a>)}
      </nav>
    </header>

    <div className="front">
      <article id="paper-lead">
        <h3><Edition morning="Claude Max reaches its limit; the work carries on" evening="Claude Max is back, and takes the next session" /></h3>
        <figure>
          <Print scene="lanterns" drawing={lanterns()} alt="A Silicon reads beneath three paper lanterns, one of them lit." />
          <figcaption><Edition morning="One lantern goes out and the next is lit. The reader does not look up." evening="The first lantern is lit again. The reader is still on the same page." /> <i>Dot print</i></figcaption>
        </figure>
        <p className="byline">Accounts desk <span>An example of an ordinary day</span></p>
        <div className="columns">
          <p>An agent was halfway through a checkout fix when its Claude Max account reached a usage limit. The next message went out on Claude Pro, which runs the same model. The agent kept its harness, its files and its place in the conversation.</p>
          <p>Omni had looked first for another account with that model. Had none been free, it would have gone down the list of fallbacks its owner wrote: Astra, then a model running on the same desk.</p>
          <p>Accounts on equal plans take turns, one session each. Larger plans go first. Local models and paid API requests come last. Any of this can be reordered.</p>
          <p>Omni does not supply the agent. It keeps the accounts and picks the route, on the machine where the agent already works. <a href="/power-users#fallback">Write your own list of fallbacks</a>.</p>
        </div>
      </article>

      <aside>
        <section className="forecast" aria-labelledby="paper-forecast">
          <h3 id="paper-forecast">Account forecast</h3>
          <dl>{forecast.map(([name, icon, text]) => <div key={name}><dt>{icon}{name}</dt><dd>{text}</dd></div>)}</dl>
          <p className="small">Example accounts. Yours are at 127.0.0.1:4242, on your own machine.</p>
        </section>
        <section className="brief">
          <h3>Two directions from one session</h3>
          <p>A session can be forked. The copy takes the history with it and tries another way, while the first keeps going.</p>
          <code>{commands.fork}</code>
          <a href="/power-users#fork">How forks work</a>
        </section>
        <section className="brief">
          <h3>One door for apps</h3>
          <p>Apps speak to Omni over the Agent Client Protocol or a TypeScript SDK, so people can work on their own subscriptions.</p>
          <a href="/power-users#integrations">Connect an app</a>
        </section>
      </aside>
    </div>

    <div className="second">
      <article id="paper-sessions">
        <h3>New model joins mid‑conversation and knows the story so far</h3>
        <figure><PrintArt scene="songbirds" /></figure>
        <div className="columns">
          <p>Models may be changed between turns. Omni hands the next one the conversation and the results of its tools. Private reasoning stays behind.</p>
          <p>A plan drawn up by Opus can be built by Astra and checked by Opus again, all in one session. The transcript stays on the machine running Omni. <a href="/power-users#activity">See what carries over</a>.</p>
        </div>
      </article>
      <section id="paper-listings">
        <h3>The listings</h3>
        <p>Ask for a kind of work and Omni goes along the row until your accounts can run one.</p>
        <table>
          <thead><tr><th scope="col">Work</th><th scope="col">First</th><th scope="col">Second</th><th scope="col">Third</th></tr></thead>
          <tbody>{categories.map(({ id, label, models }) => <tr key={id}>
            <th scope="row">{label}</th>{[0, 1, 2].map(i => <td key={i}>{model(models[i])}</td>)}
          </tr>)}</tbody>
        </table>
        <p className="small">Lists can be edited in the dashboard. <a href="/routing">Try them in the routing workbench</a>.</p>
      </section>
    </div>

    <section className="classifieds" id="paper-classifieds" aria-labelledby="paper-classifieds-title">
      <h3 id="paper-classifieds-title">Classifieds <span>Harnesses offered</span></h3>
      <div>
        {PLUGINS_REGISTRY.map(({ id, name }) => <p key={id}><a href={"/plugins/" + id}>{name}</a> {offers[id]} <code>omni add {id}</code></p>)}
        <p className="wanted"><a href="/power-users#create">Wanted: yours.</a> Any harness considered. Bring it as a plugin, keep it private or publish it. <code>{commands.init}</code></p>
      </div>
      <a href="/plugins">All plugins in the marketplace</a>
    </section>

    <div className="adverts">
      <section className="company" id="paper-company">
        <p>To companies</p>
        <h3>Your agents, on your own ground</h3>
        <p>Run on machines you choose. Session history and credentials stay there. Plugins can be private to your organization.</p>
        <a href="/enterprise">Omni for enterprise</a>
      </section>
      <section className="notices" id="paper-notices">
        <h3>Notices for power users</h3>
        <dl>{notices.map(([name, body, command, anchor]) => <div key={name}>
          <dt><a href={"/power-users#" + anchor}>{name}</a></dt><dd>{body}<code>{command}</code></dd>
        </div>)}</dl>
        <a href="/power-users">Read the field guide</a>
      </section>
      <section className="coupon">
        <h3>Good for one first account</h3>
        <p>Connect a subscription you already pay for.</p>
        <a href="#get-started">Get started</a>
      </section>
    </div>

    <footer>
      <h3>Where to find it</h3>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
        <strong>{title}</strong>
        {links.map(([label, href]) => <a key={href} href={href}><span>{label}</span><i aria-hidden />{href.startsWith("http") ? "github" : href.split("#")[0].slice(1)}</a>)}
      </nav>)}
    </footer>
  </div>
}
