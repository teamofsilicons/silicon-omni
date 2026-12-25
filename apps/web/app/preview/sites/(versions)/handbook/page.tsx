import type { ReactNode } from "react"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { DEFAULT_TIER_ORDER, PLUGINS_REGISTRY, TIER_META } from "@/lib/omni-data"
import { categories, commands, sitemap } from "../../facts"
import { Contents, type Part } from "./Contents"
import { Reader, Specimen } from "./figures"
import "./handbook.css"

const parts: Part[] = [
  { name: "one", title: "Accounts", chapters: [["hb-connect", "Connecting an account"], ["hb-limits", "When an account runs out"], ["hb-plans", "The order of plans"]] },
  { name: "two", title: "Models", chapters: [["hb-address", "How models are named"], ["hb-work", "Asking for a kind of work"], ["hb-switch", "Changing model partway"]] },
  { name: "three", title: "Harnesses", chapters: [["hb-plugins", "Plugins"], ["hb-own", "Writing your own"], ["hb-apps", "Omni inside an app"]] },
  { name: "four", title: "Where it runs", chapters: [["hb-files", "Files on your machine"], ["hb-servers", "Servers without a browser"], ["hb-company", "Omni at a company"], ["hb-power", "For power users"]] },
]
const chosen = categories.filter(({ id }) => ["code", "design", "research", "writing", "general", "fast"].includes(id))
const title = (name: string) => name[0].toUpperCase() + name.slice(1)

const entries = [
  ["Accounts, connecting", "#hb-connect"], ["ACP", "#hb-apps"], ["Addresses", "#hb-address"], ["Categories of work", "#hb-work"], ["Conversation, carrying over", "#hb-switch"],
  ["Dashboard", "#hb-files"], ["Device codes", "#hb-servers"], ["Effort", "#hb-address"], ["Forks", "/power-users#fork"], ["Limits", "#hb-limits"], ["Order of plans", "#hb-plans"],
  ["Private plugins", "#hb-company"], ["Session files", "#hb-files"], ["Taking turns", "#hb-plans"],
  ...PLUGINS_REGISTRY.map(({ id, name }) => [name, "/plugins/" + id]),
]
const index = Object.entries(Object.groupBy(
  [...sitemap.flatMap(({ links }) => [...links]), ...entries].map(([label, href]) => [label, href]).sort(([a], [b]) => a.localeCompare(b)),
  ([label]) => label[0].toUpperCase(),
))

function Chapter({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return <section id={id} className="chapter-entry" aria-labelledby={id + "-title"}>
    <div className="prose"><h3 id={id + "-title"}>{title}</h3>{children}</div>
    {note && <aside>{note}</aside>}
  </section>
}
function Divider({ name, title }: { name: string; title: string }) {
  return <header className="part"><span>Part {name}</span><h2>{title}</h2></header>
}
function Figure({ caption, children }: { caption: ReactNode; children: ReactNode }) {
  return <figure>{children}<figcaption>{caption}</figcaption></figure>
}

export default function Handbook() {
  return <div className="site-handbook">
    <Contents parts={parts} />
    <div className="book">
      <header className="frontispiece">
        <div>
          <h2>The Omni handbook</h2>
          <p>Omni is a program that sits between your agents and the models they use. It does not provide an agent. It gives the agents you already have a way to reach every model you already have.</p>
          <p>This is all of it, in the order you will need it. Read it through, or go straight to a chapter.</p>
        </div>
        <Reader />
      </header>

      <Divider name="one" title="Accounts" />
      <Chapter id="hb-connect" title="Connecting an account" note={<Figure caption="From nothing to signed in. The account name is yours to choose.">
        <pre><code>{"omni add codex\nomni account create work \\\n  --plugin codex\nomni auth login work"}</code></pre></Figure>}>
        <p>Omni installs empty. You add a plugin for each harness you use, make an account with a name you will recognize, and sign in the way that provider expects.</p>
        <p>One plugin can hold several accounts. Each keeps its credentials in its own folder, so a personal Claude plan and a work one never meet. Subscriptions, API keys and models installed on your own machine all count as accounts.</p>
        <p><a href="#get-started">Get started</a> walks through this with the exact commands.</p>
      </Chapter>

      <Chapter id="hb-limits" title="When an account runs out" note={<Figure caption="Two accounts at their limit. The third can run the same model, so it takes the work.">
        <svg viewBox="0 0 240 96" role="img" aria-label="Three account gauges: two are empty and the third is in use.">
          {[0, 0, 5].map((full, i) => Array.from({ length: 7 }, (_, dot) =>
            <circle key={i + "-" + dot} cx={24 + 96 * i} cy={86 - dot * 12} r="4.4" fill={dot < full ? "var(--blue)" : "none"} stroke={dot < full ? "var(--blue)" : "#8d8d8d"} />))}
          <path d="M36 14Q72 -4 108 14M132 14Q168 -4 204 14" fill="none" stroke="var(--ink)" strokeWidth="1.4" /><path d="M198 8l7 7-10 2" fill="none" stroke="var(--ink)" strokeWidth="1.4" />
        </svg></Figure>}>
        <p>Subscriptions have usage limits, and agents find them. When one is reached, Omni looks for another account that can run the same model and carries on there.</p>
        <p>If no account can, it follows the fallbacks you listed, in your order. If you listed none, it stops and says so. Omni does not move you to a different model unless you have agreed to it.</p>
        <p>The guide to <a href="/power-users#fallback">setting fallbacks</a> shows how to write that list.</p>
      </Chapter>

      <Chapter id="hb-plans" title="The order of plans" note={<p>Two accounts on the same kind of plan take turns. One session goes to the first and the next goes to the second. A session stays with its account until that account fails or you move it.</p>}>
        <p>When several accounts can do the job, Omni uses the largest plan first and leaves metered requests until last. You can put the kinds in any order.</p>
        <table>
          <tbody>{DEFAULT_TIER_ORDER.map(tier => <tr key={tier}><th scope="row">{TIER_META[tier].label}</th><td>{TIER_META[tier].summary}</td></tr>)}</tbody>
        </table>
      </Chapter>

      <Divider name="two" title="Models" />
      <Chapter id="hb-address" title="How models are named" note={<p>Leave parts out and Omni fills them in. <code>claude/opus</code> means the newest Opus you can reach.</p>}>
        <p>Every plugin names its models differently, so Omni gives each of them one address with four parts.</p>
        <p className="address">{[["claude", "family"], ["opus", "name"], ["latest", "version"], ["high", "effort"]].map(([word, part]) => <span key={part}><code>{word}</code><small>{part}</small></span>)}</p>
        <p>A version can also be a range. <code>claude/opus/&gt;4.5</code> accepts any Opus newer than 4.5, which keeps working when the next one arrives.</p>
      </Chapter>

      <Chapter id="hb-work" title="Asking for a kind of work" note={<p>The lists are published by Omni and updated as models change. Edit any of them and yours is kept. Try them in the <a href="/routing">routing workbench</a>.</p>}>
        <p>You can skip addresses altogether and ask for work. Each kind has a list of models, best first, and Omni goes down it until it reaches one that your accounts can run.</p>
        <table className="work-table">
          <thead><tr><th scope="col">Ask for</th><th scope="col">First</th><th scope="col">Then</th><th scope="col">Then</th></tr></thead>
          <tbody>{chosen.map(({ id, label, models }) => <tr key={id}><th scope="row">{label}</th>{models.slice(0, 3).map(model => <td key={model}>{title(model.split("/")[1])}</td>)}</tr>)}</tbody>
        </table>
      </Chapter>

      <Chapter id="hb-switch" title="Changing model partway" note={<Figure caption="A fork keeps everything up to the split. Both branches can go on, each with its own model.">
        <svg viewBox="0 0 240 76" role="img" aria-label="One line of dots splits into two." fill="none" strokeWidth="1.4">
          <path d="M10 38H92Q112 38 122 26T152 14H230" stroke="var(--ink)" /><path d="M92 38Q112 38 122 50T152 62H230" stroke="var(--blue)" />
          {[14, 40, 66, 92].map(x => <circle key={x} cx={x} cy="38" r="4.4" fill="var(--ink)" />)}
          {[160, 190, 220].map(x => <g key={x}><circle cx={x} cy="14" r="4.4" fill="var(--ink)" /><circle cx={x} cy="62" r="4.4" fill="var(--blue)" /></g>)}
        </svg></Figure>}>
        <p>A model can be changed between any two turns. Omni hands the next one the conversation so far, so you can plan with Opus, build with Astra and come back again.</p>
        <p>When you want to compare two directions, fork the session. The original stays as it was.</p>
        <pre><code>{"omni session fork checkout \\\n  --new-id checkout-alt"}</code></pre>
      </Chapter>

      <Divider name="three" title="Harnesses" />
      <Chapter id="hb-plugins" title="Plugins" note={<Figure caption="The marketplace has plugins from Omni and from other people. Each page names its publisher."><Specimen /></Figure>}>
        <p>A harness is the program that gives a model its tools. Omni speaks to each one through a plugin, and your agents never need to know which is running.</p>
        <dl>{PLUGINS_REGISTRY.map(({ id, name, families }) => <div key={id}><dt><a href={"/plugins/" + id}>{name}</a></dt><dd>{families.map(family => family === "gpt" ? "GPT" : family === "glm" ? "GLM" : family === "deepseek" ? "DeepSeek" : title(family)).join(", ")}</dd></div>)}</dl>
        <p>Find more in the <a href="/plugins">marketplace</a>.</p>
      </Chapter>

      <Chapter id="hb-own" title="Writing your own" note={<p>A first release is public unless you add <code>--private</code>.</p>}>
        <p>If you have built a harness, or have a model that nothing else speaks to, write a plugin for it. One command gives you a working example to change.</p>
        <pre><code>{commands.init}</code></pre>
        <p>Test it on your machine for as long as you like, then publish it to the marketplace. The <a href="/docs/plugins">plugin docs</a> cover both.</p>
      </Chapter>

      <Chapter id="hb-apps" title="Omni inside an app" note={<p>ACP is the Agent Client Protocol. A client that already speaks it only has to launch <code>omni acp</code>.</p>}>
        <p>Your own software can use Omni the way an agent does. Connect over ACP, or use the TypeScript SDK to list models, start sessions and change models from code. People can then use your app with the subscription they already have.</p>
        <p>The <a href="/docs">docs</a> have the full reference.</p>
      </Chapter>

      <Divider name="four" title="Where it runs" />
      <Chapter id="hb-files" title="Files on your machine" note={<Figure caption="Everything Omni remembers.">
        <pre><code>{"~/.omni\n├ accounts/\n│ ├ work/\n│ └ studio/\n└ sessions/\n  └ checkout.jsonl"}</code></pre></Figure>}>
        <p>Omni runs where you install it. Session history and credentials are kept in one folder that only you can read, and the dashboard at <code>127.0.0.1:4242</code> answers to that machine alone unless you change its address.</p>
        <p>Prompts still travel to the provider whose model answers them. What you choose is which providers those are.</p>
      </Chapter>

      <Chapter id="hb-servers" title="Servers without a browser">
        <p>Start the login on the server. It prints a short code, which you enter on your laptop. The credentials arrive on the server and nowhere else.</p>
        <pre><code>{"omni auth login devbox \\\n  --slot openai --method device_code"}</code></pre>
        <p>There is a longer guide to <a href="/power-users#remote-login">remote login</a>.</p>
      </Chapter>

      <Chapter id="hb-company" title="Omni at a company" note={<pre><code>{"omni publish ./team-tool \\\n  --org my-team --private"}</code></pre>}>
        <p>The same program, on machines your company controls. Pin a session to a company account and it has nowhere else to go. Publish a private plugin and only your organization can find it.</p>
        <p><a className="onward" href="/enterprise">Read about Omni for enterprise <ArrowRight aria-hidden size={16} /></a></p>
      </Chapter>

      <Chapter id="hb-power" title="For power users" note={<pre><code>{'omni route replace add \\\n  "claude/opus/>4.5/x/y" \\\n  "gemini/neon/4/x/y"'}</code></pre>}>
        <p>Every default in this book can be changed: the order of plans, the lists, the models themselves. You can even have requests for one model answered by another.</p>
        <p><a className="onward" href="/power-users">Open the field guide <ArrowRight aria-hidden size={16} /></a></p>
      </Chapter>

      <nav className="turn" aria-label="Continue">
        <a href="/docs"><span>For reference</span>The docs</a>
        <a href="#get-started"><span>Next</span>Connect your first account</a>
      </nav>

      <footer>
        <h2>Index</h2>
        <div>{index.map(([letter, links]) => <section key={letter} aria-label={letter}>
          <strong aria-hidden>{letter}</strong>
          {links!.map(([label, href]) => <a key={label} href={href}>{label}</a>)}
        </section>)}</div>
      </footer>
    </div>
  </div>
}
