import type { ReactNode } from "react"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { FocusMatrix, type Plate } from "@/app/landing/illustrations/FocusMatrix"
import { categories, commands, plugins, sitemap } from "../../facts"
import { Clock } from "./Clock"
import { moon, sun } from "./sky"
import { clock } from "./time"
import "./day.css"

const accounts = {
  max: "Claude Max", pro: "Claude Pro", chatgpt: "ChatGPT Pro", company: "Company account",
}
const research = categories.find(({ id }) => id === "research")!
const title = (address: string) => { const name = address.split("/")[1]; return name[0].toUpperCase() + name.slice(1) }

function Sky({ plate, className }: { plate: Plate; className: string }) {
  return <svg className={className} viewBox="0 0 300 300" aria-hidden><FocusMatrix plate={plate} illustrated /></svg>
}

function Event({ at, until = at, account, model, name, wide, forked, children }: {
  at: number; until?: number; account: keyof typeof accounts; model: string; name: string; wide?: ReactNode; forked?: boolean; children: ReactNode
}) {
  const hours = []
  for (let hour = Math.ceil((at + 20) / 60) * 60; hour < until - 15; hour += 60) hours.push(hour)
  return <li className="event" data-minute={at} data-who={accounts[account]} data-model={model} data-account={account} data-forked={forked}>
    <i className="stop" aria-hidden />
    <div className="entry">
      <div>
        <p className="who"><time dateTime={clock(at)}>{clock(at)}</time> {accounts[account]}, {model}</p>
        <h3>{name}</h3>
        {children}
      </div>
      {wide}
    </div>
    {/* An hour is always the same length. */}
    <div className="gap" style={{ height: (until - at) * 1.9 }} aria-hidden>
      {hours.map(hour => <span key={hour} style={{ top: (hour - at) * 1.9 }}>{clock(hour)}</span>)}
    </div>
  </li>
}

function More({ href, children }: { href: string; children: ReactNode }) {
  return <a className="read-on" href={href}>{children} <ArrowRight aria-hidden size={16} /></a>
}

export default function Day() {
  return <div className="site-day">
    <div className="hours">
      <Clock />
      <div className="light">
        <header>
          <h2>One day with one agent</h2>
          <p>Scout and its schedule are an example. What Omni does along the way is how it works.</p>
          <Sky plate={sun()} className="sun" />
        </header>
        <ol>
          <Event at={420} until={581} account="max" model="Opus" name="Scout starts work">
            <p>Scout runs in Claude Code and asks Omni for Opus. Two accounts could run it. Omni picks Claude Max, the larger plan.</p>
          </Event>
          <Event at={581} until={675} account="pro" model="Opus" name="Claude Max reaches its limit">
            <p>Claude Pro can run Opus too, so the work moves there. Scout stays in the same session.</p>
            <More href="/power-users#fallback">Choose what comes next</More>
          </Event>
          <Event at={675} until={860} account="chatgpt" model="Astra" name="You change the model"
            wide={<dl className="talk">
              <div><dt>Opus</dt><dd>The total is read before the discount is saved.</dd></div>
              <div><dt>You</dt><dd>Let Astra fix it.</dd></div>
              <div><dt>Astra</dt><dd>I have the notes above. Starting with the save.</dd></div>
            </dl>}>
            <p>Between turns, any connected model can take over. Omni gives it the conversation so far.</p>
            <More href="/power-users#activity">See what carries over</More>
          </Event>
          <Event at={860} until={862} account="chatgpt" model="Astra" name="Scout asks for research, not a model"
            wide={<ol className="list">{research.models.slice(0, 4).map(model => <li key={model}>{title(model)}</li>)}</ol>}>
            <p>Omni keeps a list for each kind of work and goes down it until your accounts can run one. Today that is the first.</p>
            <More href="/routing">Try the routing workbench</More>
          </Event>
          <Event at={862} until={965} account="chatgpt" model="Astra" name="One session becomes two" forked>
            <p>There are two ways to do this. Fork the session and try both. Each has the same history up to here.</p>
            <code>{commands.fork}</code>
          </Event>
          <Event at={965} until={1030} account="chatgpt" model="Astra" name="The second one works">
            <p>Carry on with the copy. The original is still there.</p>
          </Event>
          <Event at={1030} account="chatgpt" model="Astra" name="Another project, another harness"
            wide={<ul className="plugins">
              {plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}>{name}</a></li>)}
              <li><a href="/power-users#create">Your own</a></li>
            </ul>}>
            <p>Each harness is a plugin. Add the ones you use and they share the same accounts and the same order.</p>
            <More href="/plugins">Browse the marketplace</More>
          </Event>
        </ol>
      </div>
      <div className="dusk gap" aria-hidden>{[1080, 1140, 1200].map(hour => <span key={hour} style={{ top: `${(hour - 1030) / 2.1}%` }}>{clock(hour)}</span>)}</div>
      <div className="night">
        <ol>
          <Event at={1240} until={1335} account="company" model="Astra" name="The company server takes the late shift"
            wide={<ButtonLink href="/enterprise" variant="secondary">Omni for enterprise</ButtonLink>}>
            <p>Omni also runs on machines your company owns. History and credentials stay there, and a pinned session never leaves the company account.</p>
          </Event>
          <Event at={1335} until={1440} account="max" model="Opus" name="Power users are still awake"
            wide={<ul className="commands">
              <li><a href="/power-users#redirect">Send Opus requests to Neon</a><code>{commands.replace}</code></li>
              <li><a href="/power-users#remote-login">Sign in on a server</a><code>{commands.remote}</code></li>
              <li><a href="/power-users#create">Start a plugin</a><code>{commands.init}</code></li>
            </ul>}>
            <p>Claude Max has reset, and every default can be changed.</p>
            <More href="/power-users">Open the field guide</More>
          </Event>
          <Event at={1440} account="max" model="Opus" name="Scout stops" wide={<Sky plate={moon()} className="moon" />}>
            <p>The session is saved on this computer, ready for tomorrow.</p>
            <div className="start">
              <ButtonLink href="#get-started">Start your own day</ButtonLink>
              <ButtonLink href="/docs" variant="secondary">Read the docs</ButtonLink>
            </div>
          </Event>
        </ol>
      </div>
    </div>
    <footer>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
        <strong>{title}</strong>{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
      </nav>)}
    </footer>
  </div>
}
