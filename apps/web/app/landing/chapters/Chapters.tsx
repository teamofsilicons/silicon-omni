import type { ReactNode } from "react"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Print, PrintArt } from "../illustrations/PrintArt"
import { greenhouse } from "../illustrations/prints/greenhouse"
import { lanterns } from "../illustrations/prints/lanterns"
import { perch } from "../illustrations/prints/perch"
import { plugins } from "../product"
import { Accounts } from "./Accounts"
import { Unfold } from "./Unfold"
import { Work } from "./Work"
import "./chapters.css"

type Copy = { id: string; label?: string; title: [string, string]; body: string; link?: [string, string]; action?: [string, string] }

function Chapter({ id, label, title, body, link, action, children }: Copy & { children: ReactNode }) {
  return <section id={id} className="chapter" aria-labelledby={id + "-title"}>
    <div className="chapter-copy">
      {label && <p className="chapter-label">{label}</p>}
      <h2 id={id + "-title"}><span>{title[0]}</span>{" "}<span className="accent">{title[1]}</span></h2>
      <p className="intro">{body}</p>
      {link && <a className="read-on" href={link[1]}>{link[0]} <ArrowRight aria-hidden size={16} /></a>}
      {action && <ButtonLink href={action[1]}>{action[0]} <ArrowRight aria-hidden size={16} /></ButtonLink>}
    </div>
    {children}
  </section>
}

const commands = [
  ["Send one model’s requests to another", 'omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"', "redirect"],
  ["Take a session in two directions", "omni session fork checkout --new-id checkout-alt", "fork"],
  ["Approve a server’s login from your laptop", "omni auth login devbox --slot openai --method device_code", "remote-login"],
  ["Connect a harness you built", "omni init my-plugin", "create"],
] as const

export function Greenhouse() {
  return <Print scene="greenhouse" drawing={greenhouse()}
    alt="Three Silicons grow in terracotta pots inside a glass greenhouse, with a vine climbing one side." />
}

export function Chapters() {
  return <div className="chapters">
    <Chapter id="accounts" title={["One account runs out.", "The work carries on."]}
      body="A single usage limit shouldn’t bring your agent to a halt. Omni moves to the next account that can run the same model, then to the fallbacks you chose."
      link={["Choose what comes next", "/power-users#fallback"]}>
      <Accounts><Print scene="lanterns" drawing={lanterns()}
        alt="A Silicon reads beneath three paper lanterns. When one goes out, the next one lights the page." /></Accounts>
    </Chapter>

    <Chapter id="models" title={["Change the model.", "Keep the conversation."]}
      body="Each model has its own strengths, and good work often needs more than one. Switch between turns and Omni gives the next model the story so far."
      link={["See what carries over", "/power-users#activity"]}>
      <Unfold><PrintArt scene="songbirds" /></Unfold>
    </Chapter>

    <Chapter id="work" title={["Name the work.", "Omni finds the model."]}
      body="Ask for a kind of work instead of a model. Omni goes down the list until it reaches one your accounts can run. Put the list in any order you like."
      link={["Try the routing workbench", "/routing"]}>
      <Work />
    </Chapter>

    <Chapter id="harnesses" title={["Bring any harness.", "Even your own."]}
      body="A harness gives a model its tools. Omni connects to each one through a plugin, and there’s always room for another."
      link={["Browse the marketplace", "/plugins"]}>
      <div className="perch">
        <Unfold><Print scene="perch" drawing={perch()}
          alt="Five songbirds of different colors sit on a wire. A sixth place is sketched in blue stitches." /></Unfold>
        <ul>
          {plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}>{name}</a></li>)}
          <li><a href="/power-users#create" className="accent">Yours</a></li>
        </ul>
      </div>
    </Chapter>

    <Chapter id="enterprise" label="Enterprise" title={["Your company’s agents,", "on your company’s ground."]}
      body="Omni runs on the machines you choose. Credentials and session history stay there, and you can keep your own plugins private to your organization."
      action={["Omni for enterprise", "/enterprise"]}>
      <Unfold><Greenhouse /></Unfold>
    </Chapter>

    <Chapter id="power-users" label="Power users" title={["Every default", "is yours to change."]}
      body="Omni comes with a sensible order for models and accounts. When you want more say in it, the field guide has the commands."
      action={["Open the field guide", "/power-users"]}>
      <ul className="commands">
        {commands.map(([title, command, anchor]) => <li key={anchor}>
          <a href={"/power-users#" + anchor}>{title}<code>{command}</code><ArrowRight aria-hidden size={18} /></a>
        </li>)}
      </ul>
    </Chapter>
  </div>
}
