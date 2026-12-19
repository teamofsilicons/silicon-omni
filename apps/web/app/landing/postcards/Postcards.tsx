import { ArrowDown, ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Deck } from "./Deck"
import { Stamps, Postmark } from "./Stamps"
import { plugins } from "../product"
import "./postcards.css"

const dispatches = [
  ["history", "The same conversation", "Scout is our Silicon. We can change the model behind Scout between turns. Omni shares the relevant history with the next provider, right down to our request to keep the lighthouse red.", "/power-users#activity", "Switch models mid-session"],
  ["delivery", "A second way through", "With round-robin, accounts on the same tier take turns starting new sessions. If an account hits a limit, Omni tries the next available account or a fallback model we’ve chosen.", "/routing", "Try a route"],
  ["remote-login", "A few miles away", "Scout can work on a server while we sign in from a laptop. With a plugin that supports remote login, we approve the request in our browser and leave the server’s dashboard private.", "/power-users#remote-login", "Set up remote login"],
] as const

export function Postcards() {
  return <article className="postcards">
    <section className="postcards-cover">
      <div className="postcards-letter">
        <h1>Same agent. <br /><span className="accent">New model.</span></h1>
        <p className="intro">We’re drawing a postcard with Scout, our AI agent. At sunset we hit a limit. Omni switches to our next model so Scout can finish the scene.</p>
        <div>
          <ButtonLink href="#postage">How it works <ArrowDown aria-hidden size={16} /></ButtonLink>
          <a className="read-on" href="#get-started">Connect your agent <ArrowRight aria-hidden /></a>
        </div>
      </div>
      <Deck />
    </section>
    <section className="postage" id="postage">
      <h2>From one turn <span className="accent">to the next.</span></h2>
      <div className="stamp-row">
        {dispatches.map(([id, title, body, href, action], i) =>
          <section key={id} id={id}>
            <Stamps index={i} />
            <h3>{title}</h3><p>{body}</p>
            <a className="read-on" href={href}>{action} <ArrowRight size={15} aria-hidden /></a>
          </section>)}
      </div>
    </section>
    <section className="mailing">
      <Postmark />
      <h2>What powers <span className="accent">your agent?</span></h2>
      <p className="intro">Each plugin connects a harness to Omni. Choose {plugins.map(({ name, id }) =>
        <span key={id}><a href={"/plugins/" + id}>{name}</a>, </span>)}or <a href="/power-users#create">connect your own harness</a>.</p>
      <ButtonLink href="/plugins">Browse the marketplace <ArrowRight aria-hidden /></ButtonLink>
    </section>
    <aside className="postscript" aria-label="More ways to use Omni">
      <p><strong>P.S.</strong> You can also use Omni as <a href="/power-users#activity">one dashboard</a> for your accounts, usage, tool calls and the thinking summaries your harness shares.</p>
      <p><strong>P.P.S.</strong> Making an app? Let people <a href="/power-users#subscription">sign in with their own subscription</a> through a supported plugin.</p>
    </aside>
  </article>
}
