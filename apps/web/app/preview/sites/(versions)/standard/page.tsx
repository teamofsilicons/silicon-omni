import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Accounts } from "@/app/landing/chapters/Accounts"
import { Unfold } from "@/app/landing/chapters/Unfold"
import { Work } from "@/app/landing/chapters/Work"
import { Copy } from "@/app/landing/Copy"
import { Print, PrintArt } from "@/app/landing/illustrations/PrintArt"
import { lanterns } from "@/app/landing/illustrations/prints/lanterns"
import { Mark } from "@/app/mark"
import { plugins, sitemap } from "../../facts"
import "@/app/landing/chapters/chapters.css"
import "./standard.css"

const audiences = [
  { id: "enterprise", title: "For your company", body: "Run Omni on machines you control and decide which accounts it may use.",
    points: ["Session history and credentials stay on the machine", "Pin a session to a company account", "Publish plugins only your organization can see"],
    action: ["Omni for enterprise", "/enterprise"] },
  { id: "power-users", title: "For power users", body: "Every default can be changed from the command line or the dashboard.",
    points: ["Send one model’s requests to another", "Fork a session and try two directions", "Approve a server’s login from your laptop"],
    action: ["Open the field guide", "/power-users"] },
] as const

export default function Standard() {
  return <div className="site-standard">
    <section className="lead">
      <h2>Your agents keep their harness. Omni handles the accounts and models behind it.</h2>
      <p>Connect the subscriptions you already pay for, add API keys or local models, and give every agent and app the same way in.</p>
    </section>

    <section className="feature" aria-labelledby="failover">
      <div>
        <h3 id="failover">Work moves to the next account</h3>
        <p>When one account reaches its limit, Omni finds another that can run the same model. After that it follows the fallbacks you chose.</p>
        <dl>
          <div><dt>Equal plans</dt><dd>New sessions take turns between them</dd></div>
          <div><dt>Subscriptions</dt><dd>Used before paid API requests</dd></div>
          <div><dt>Your order</dt><dd>Change it in the dashboard or the CLI</dd></div>
        </dl>
        <a className="read-on" href="/power-users#fallback">Set your fallbacks <ArrowRight aria-hidden size={16} /></a>
      </div>
      <div className="panel"><Accounts><Print scene="lanterns" drawing={lanterns()}
        alt="A Silicon reads beneath three paper lanterns. When one goes out, the next one lights the page." /></Accounts></div>
    </section>

    <section className="pair">
      <article>
        <div className="panel"><Unfold><PrintArt scene="songbirds" /></Unfold></div>
        <h3>Change models mid-session</h3>
        <p>Switch between turns. Omni gives the next model the conversation so far.</p>
        <a className="read-on" href="/power-users#activity">See what carries over <ArrowRight aria-hidden size={16} /></a>
      </article>
      <article>
        <div className="panel"><Work /></div>
        <h3>Ask for the work, not the model</h3>
        <p>Name a category and Omni goes down its list until your accounts can run one.</p>
        <a className="read-on" href="/routing">Try the routing workbench <ArrowRight aria-hidden size={16} /></a>
      </article>
    </section>

    <section className="harnesses" aria-labelledby="harnesses">
      <header>
        <h3 id="harnesses">Works with the harness you use</h3>
        <a className="read-on" href="/plugins">Browse the marketplace <ArrowRight aria-hidden size={16} /></a>
      </header>
      <ul>
        {plugins.map(({ id, name }) => <li key={id}>
          <a href={"/plugins/" + id}>{name}</a><code id={"add-" + id}>omni add {id}</code>
          <Copy text={"omni add " + id} name={"Copy the command for " + name} target={"add-" + id} />
        </li>)}
        <li><a href="/power-users#create" className="accent">Yours</a><code id="add-yours">omni init my-plugin</code>
          <Copy text="omni init my-plugin" name="Copy the command for your plugin" target="add-yours" /></li>
      </ul>
    </section>

    <section className="audiences">
      {audiences.map(({ id, title, body, points, action }) => <article key={id} id={id}>
        <h3>{title}</h3>
        <p>{body}</p>
        <ul>{points.map(point => <li key={point}>{point}</li>)}</ul>
        <ButtonLink href={action[1]} variant="secondary">{action[0]}</ButtonLink>
      </article>)}
    </section>

    <section className="close">
      <h2>Start with the account you already have.</h2>
      <div>
        <ButtonLink href="#get-started">Get started</ButtonLink>
        <ButtonLink href="/docs" variant="secondary">Read the docs</ButtonLink>
      </div>
    </section>

    <footer>
      <a className="home" href="#start"><Mark h={14} ramp /> Silicon Omni</a>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
        <strong>{title}</strong>
        {links.map(([label, href]) => <a key={href} href={href}>{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={13} />}</a>)}
      </nav>)}
    </footer>
  </div>
}
