import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Orchestra } from "./Orchestra"
import { Standby } from "./Standby"
import "./score.css"

const cues = [
  ["integrations", "For your Silicon", "Connect your agent once. It can ask Omni for a model by name or by task, like writing code or doing research.", "Connect an agent"],
  ["activity", "Between turns", "Switch models in the middle of a session. Omni brings the relevant conversation history to the new provider so your agent can build on earlier work.", "Switch models"],
  ["accounts", "In one dashboard", "Follow tool calls and the thinking summaries your harness shares. Compare usage, account limits and reset times when providers report them.", "Check usage"],
  ["remote-login", "On a server", "Start remote login where your agent runs and approve the request from your laptop. Each plugin offers its own sign-in methods.", "Sign in remotely"],
  ["create", "With your tools", "A harness lets a model work with tools. Connect your own harness through a plugin and use it alongside the ones you already have.", "Build a plugin"],
  ["subscription", "Inside your app", "Let people sign in with their own subscription. Omni tells your app which sign-in methods each plugin supports.", "Add sign-in"],
] as const

export function Score() {
  return <article className="score">
    <Orchestra />
    <Standby />
    <section className="directions">
      <h2>Where Omni <span className="accent">fits in.</span></h2>
      {cues.map(([id, title, body, label]) =>
        <div key={id} id={id}>
          <h3>{title}</h3><p>{body}</p><a href={"/power-users#" + id} className="read-on">{label} <ArrowRight aria-hidden /></a>
        </div>)}
      <ButtonLink href="#get-started">Connect your agent</ButtonLink>
    </section>
  </article>
}
