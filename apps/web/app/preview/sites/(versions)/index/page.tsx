import type { ReactNode } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Copy } from "@/app/landing/Copy"
import { categories, commands, plugins, sitemap } from "../../facts"
import { Follow } from "./Follow"
import "./index.css"

const names: Record<string, string> = { "k-pro": "K Pro", v4: "DeepSeek V4", glm: "GLM" }
const word = (address: string) => { const name = address.split("/")[1]; return names[name] ?? name[0].toUpperCase() + name.slice(1) }

// Two crossed rows of dots. The upright one goes when the line is open.
function Cross() {
  return <svg className="cross" viewBox="0 0 5 5" aria-hidden>
    <path d="M.5 2.5h4.01" /><path d="M2.5 .5v4.01" />
  </svg>
}

function Line({ id, name, says, color, children }: { id: string; name: string; says: string; color: string; children: ReactNode }) {
  // A line can be opened before React arrives.
  return <details suppressHydrationWarning name="omni-index" id={"index-" + id} style={{ "--open": `var(--${color})` } as React.CSSProperties}>
    <summary><h2>{name}</h2><span>{says}</span><Cross /></summary>
    <div className="inside">{children}</div>
  </details>
}

function Command({ id, text }: { id: string; text: string }) {
  return <span className="line-command"><code id={"index-" + id + "-command"} tabIndex={-1}>{text}</code>
    <Copy compact text={text} name={"Copy " + text} target={"index-" + id + "-command"} /></span>
}

export default function Index() {
  return <div className="site-index">
    <Follow />
    <Line id="accounts" name="Accounts" says="One reaches its limit, the next takes over" color="tone-sky">
      <ol className="relay">
        <li><b>Claude Max</b>At its limit</li><li><b>Claude Pro</b>Runs the same model</li><li><b>ChatGPT Pro</b>Your fallback</li>
      </ol>
      <p>Omni looks for the same model on another account before it uses a fallback. Accounts on equal plans take turns, one session each. <a href="/power-users#fallback">Set your fallbacks</a></p>
    </Line>
    <Line id="models" name="Models" says="Change them in the middle of a conversation" color="tone-yellow">
      <p className="aloud">Opus wrote the test. Astra read it and fixed the bug. Neon can draw the chart.</p>
      <p>An example of one session. Each model gets the conversation so far when it takes its turn. <a href="/power-users#activity">See what carries over</a></p>
    </Line>
    <Line id="work" name="Kinds of work" says="Name the job and Omni finds the model" color="tone-apricot">
      <dl className="kinds">
        {categories.map(({ id, label, models }) => <div key={id}><dt>{label}</dt><dd>{models.slice(0, 3).map(word).join(", ")}</dd></div>)}
      </dl>
      <p>Omni goes down each list until your accounts can run one. <a href="/routing">Try the routing workbench</a></p>
    </Line>
    <Line id="harnesses" name="Harnesses" says="Five to start with, or bring your own" color="tone-rose">
      <ul className="names">
        {plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}>{name}</a></li>)}
        <li><a href="/power-users#create">Yours</a></li>
      </ul>
      <p>Each one is a plugin. Omni installs with none, so you add only what you use. <a href="/plugins">Browse the marketplace</a></p>
    </Line>
    <Line id="sessions" name="Sessions" says="Fork one and try two directions" color="tone-blue">
      <svg className="branches" viewBox="0 0 560 120" role="img" aria-label="One session splits in two after four messages">
        <path d="M10 60H210Q240 60 262 38T320 20H550M210 60Q240 60 262 82T320 100H550" />
        {[10, 76, 142, 208].map(x => <circle key={x} cx={x} cy="60" r="8" />)}
        {[330, 440, 550].flatMap(x => [20, 100].map(y => <circle key={x + "-" + y} cx={x} cy={y} r="8" />))}
      </svg>
      <div><p>Both copies keep the history up to the fork. The original stays as it was.</p><Command id="fork" text={commands.fork} /></div>
    </Line>
    <Line id="apps" name="Apps" says="Give yours the same accounts and models" color="tone-sky">
      <div><h3>Any ACP client</h3><p>Point it at Omni the way you would at any agent.</p><Command id="acp" text="omni acp" /></div>
      <div><h3>TypeScript</h3><p>List models, start sessions and change models from your own code. <a href="/docs">Read the docs</a></p><Command id="sdk" text="omni.listModels()" /></div>
    </Line>
    <Line id="enterprise" name="Enterprise" says="On machines and accounts your company owns" color="tone-yellow">
      <ul className="facts">
        <li>History and credentials stay on the machine that runs Omni.</li>
        <li>A pinned session never moves to another account.</li>
        <li>Private plugins are visible only to your organization and the people you invite.</li>
      </ul>
      <ButtonLink href="/enterprise">Omni for enterprise</ButtonLink>
    </Line>
    <Line id="power" name="Power users" says="Every default is yours to change" color="tone-apricot">
      <dl className="recipes-list">
        <div><dt><a href="/power-users#redirect">Send one model’s requests to another</a></dt><dd><Command id="replace" text={commands.replace} /></dd></div>
        <div><dt><a href="/power-users#remote-login">Sign in on a server with no browser</a></dt><dd><Command id="remote" text={commands.remote} /></dd></div>
        <div><dt><a href="/power-users#create">Build a plugin</a></dt><dd><Command id="init" text={commands.init} /></dd></div>
      </dl>
      <ButtonLink href="/power-users">Open the field guide</ButtonLink>
    </Line>
    <Line id="start" name="Get started" says="Add a harness, name an account, sign in" color="tone-rose">
      <ol className="steps">
        {([["add", commands.add], ["create", commands.create], ["login", commands.login]] as const).map(([id, text]) => <li key={id}><Command id={id} text={text} /></li>)}
      </ol>
      <ButtonLink href="#get-started">Install Omni</ButtonLink>
    </Line>
    <footer>
      <nav aria-label="Site">{sitemap.flatMap(({ links }) => links.map(([label, href]) => <a key={href} href={href}>{label}</a>))}</nav>
    </footer>
  </div>
}
