import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { AtlasScene } from "./AtlasScene"
import "./atlas.css"

export function Atlas() {
  return <article className="atlas">
    <AtlasScene intro={
      <div className="atlas-intro">
        <h1>Your agent, <span className="accent">anywhere.</span></h1>
        <p className="intro">Power your agent with the subscriptions you already have. Sign in from your laptop while your Silicon works on a server.</p>
      </div>
    }>
      <section className="atlas-login" id="remote-login">
        <h2>Two machines. <br /><span className="accent">One sign-in.</span></h2>
        <p>Our Silicon, Scout, runs on a server without a browser. Here’s how we give Scout access to a Codex account over SSH.</p>
        <ol>
          <li><strong>On the server</strong>Start device login in the terminal and leave it open.</li>
          <li><strong>On your laptop</strong>Check the provider’s address, then enter the code and approve your request.</li>
          <li><strong>Back on the server</strong>Check which models Scout can use. Other plugins may offer different sign-in methods.</li>
        </ol>
        <a className="read-on" href="/power-users#remote-login">Follow the remote login guide <ArrowRight aria-hidden /></a>
      </section>
    </AtlasScene>
    <section className="atlas-after">
      <svg className="latitude" viewBox="0 0 132 54" fill="none" aria-hidden>
        <path d="M6 44Q66 -27 126 44" stroke="currentColor" strokeDasharray="3 5" strokeWidth="2" />
        <circle cx="6" cy="44" r="5.5" fill="currentColor" /><circle cx="126" cy="44" r="5.5" fill="currentColor" />
      </svg>
      <h2>While we’re <span className="accent">away.</span></h2>
      <ol className="itinerary">
        <li>
          <h3>Scout starts work.</h3>
          <p>We’ve asked Scout to review a change overnight. Omni uses round-robin to spread new sessions across eligible accounts on the same tier. We can <a href="/power-users#pin">choose a specific account</a> for sensitive work.</p>
        </li>
        <li>
          <h3>An account hits a limit.</h3>
          <p>Omni looks for another account that can run the same model, then tries our <a href="/power-users#fallback">chosen fallbacks</a>. If a match is available, Scout can continue in the same session.</p>
        </li>
        <li>
          <h3>We check in.</h3>
          <p>In <a href="/power-users#activity">one dashboard</a> we can see usage, tool calls and any thinking summaries the harness shares. We can change models between turns. Omni passes the relevant history to the next provider.</p>
        </li>
      </ol>
    </section>
    <section className="destinations">
      <h2>Where will you <span className="accent">use Omni?</span></h2>
      <p className="intro">Connect your agent to Claude Code, Codex or <a href="/power-users#create">your own harness</a> through a plugin. If you’re building an app, let people <a href="/power-users#subscription">sign in with their own subscription</a> where supported.</p>
      <ButtonLink href="#get-started">Set up Omni <ArrowRight aria-hidden /></ButtonLink>
    </section>
  </article>
}
