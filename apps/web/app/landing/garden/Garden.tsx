import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { FieldGuide } from "./FieldGuide"
import "./garden.css"

export function Garden() {
  return <article className="garden">
    <FieldGuide />
    <section className="garden-letter">
      <h2>As the work grows, <span className="accent">what stays the same?</span></h2>
      <p>The agent we call Scout might begin with a single account on our laptop. Later, Scout can work on a server while we <a href="/power-users#remote-login" id="remote-login">sign in remotely</a>.</p>
      <p>As we connect more accounts, Omni uses <a href="/power-users#accounts">round-robin</a> to share new sessions across accounts on the same tier. If one hits a limit, Scout can keep working with <a href="/power-users#fallback">the next available option</a>.</p>
      <p>We can even <a href="/power-users#activity">change the model</a> midway through a session. Omni passes along the relevant history, so we can return to the conversation we began with Scout.</p>
      <p className="garden-extra">Use <a href="/power-users#activity">one dashboard</a> to follow usage, tool calls and any thinking summaries your harness shares. If you’re building an app, you can also let people <a href="/power-users#subscription">sign in with their own subscription</a> through a supported plugin.</p>
      <ButtonLink href="#get-started">Connect your agent <ArrowRight aria-hidden /></ButtonLink>
    </section>
  </article>
}
