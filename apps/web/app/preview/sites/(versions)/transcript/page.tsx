import type { ReactNode } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { categories, plugins, sitemap } from "../../facts"
import "./transcript.css"

type Note = { id: string; topic: string; title: string; body: ReactNode }
type Line =
  | { who: "Ada"; says: ReactNode; note?: Note }
  | { who: "Scout"; on: string; moved?: boolean; says: ReactNode; note?: Note }
  | { stage: ReactNode; note?: Note }
  | { time: string }

const research = categories.find(({ id }) => id === "research")!.models.slice(0, 3)
  .map(model => model.split("/")[1]).map(name => name[0].toUpperCase() + name.slice(1))
const max = "Opus, on Claude Max", pro = "Opus, on Claude Pro", astra = "Astra, on ChatGPT Pro"

const session: Line[] = [
  { time: "Morning" },
  { who: "Ada", says: "I want to search my notes on a plane. Start by looking at how the app stores them." },
  { who: "Scout", on: max, says: "They’re Markdown files, with a small index for the titles. The index already lives on the device, so offline search only needs the text of each note added to it.",
    note: { id: "accounts", topic: "Accounts", title: "The bigger plan goes first.",
      body: <>Ada connected Claude Max, Claude Pro and ChatGPT Pro. Omni starts with the largest plan that runs the model. Two equal plans would take turns, a session each. <a href="/power-users#accounts">Connect a second account</a></> } },
  { who: "Ada", says: "Good. Don’t make the app slower to open." },
  { who: "Scout", on: max, says: "Then I’ll build the index after the first screen appears. The change is in. I’m running the tests now." },
  { stage: "Claude Max reaches its limit.",
    note: { id: "limits", topic: "Limits", title: "The work moves before anyone asks.",
      body: <>Omni found another account that runs Opus and carried on there. With both Claude accounts out, it would have followed the fallbacks Ada chose. <a href="/power-users#fallback">Choose your fallbacks</a></> } },
  { who: "Scout", on: pro, moved: true, says: "The tests pass. One of them was checking the old index, so I updated it." },
  { who: "Ada", says: "I’d like a second pair of eyes on the ranking. Give this to Astra." },
  { stage: "Ada changes the model for the same session.",
    note: { id: "models", topic: "Changing model", title: "A new reader, already caught up.",
      body: <>Astra receives the conversation and the tool results. The private reasoning Opus did stays behind. You can change model between any two turns. <a href="/power-users#activity">See what carries over</a></> } },
  { who: "Scout", on: astra, moved: true, says: "I’ve read the thread and the change. A match in a title should count for more than a match in the text, and right now they count the same. I’d fix that first." },
  { who: "Ada", says: "Fix it. Then find out how other apps search languages that don’t put spaces between words." },
  { who: "Scout", on: astra, says: "Done. The second part is research, so I’ll ask for research and not for a model by name.",
    note: { id: "work", topic: "Kinds of work", title: "Ask for the work.",
      body: <>Research is a list. It starts with {research[0]}, then {research[1]}, then {research[2]}. Omni takes the first one these accounts can run. You can reorder the list or write your own. <a href="/routing">Try the routing workbench</a></> } },
  { who: "Scout", on: astra, says: "Most of them index overlapping pairs of characters. It takes more space and it misses less. The sources are in the branch notes." },
  { time: "Afternoon" },
  { who: "Ada", says: "More space or fewer results. I can’t choose without seeing both." },
  { who: "Scout", on: astra, says: "You don’t have to. I’ll fork the session and build one each way." },
  { stage: <>The session becomes two, <i>search</i> and <i>search-full</i>.</>,
    note: { id: "forks", topic: "Forks", title: "Two endings from one beginning.",
      body: <>Both sessions keep everything said so far. They share the project files unless you give the fork its own folder. <code>omni session fork search <span>--new-id</span> <span>search-full</span></code></> } },
  { who: "Ada", says: "The bigger one. It found my packing list from Osaka." },
  { who: "Scout", on: astra, says: "Keeping that one." },
  { who: "Ada", says: "At work we have a coding agent of our own. I want it in here too." },
  { who: "Scout", on: astra, says: "It needs a plugin. I’ll start one from the template, and you can try it on this machine before anyone else sees it.",
    note: { id: "plugins", topic: "Plugins", title: "Any harness, including yours.",
      body: <>{plugins.map(({ id, name }, i) => <span key={id}>{i === plugins.length - 1 ? " and " : i ? ", " : ""}<a href={"/plugins/" + id}>{name}</a></span>)} have plugins already. A new one starts as a single Python file to edit. <a href="/plugins">Browse the marketplace</a> or <a href="/power-users#create">create a plugin</a></> } },
  { who: "Ada", says: "The nightly build runs on a server with no browser. It needs an account as well." },
  { who: "Scout", on: astra, says: "The server is showing a one-time code. Open the provider’s page on your laptop, check the address, and enter it there.",
    note: { id: "remote", topic: "Remote login", title: "Start there, approve here.",
      body: <>The login begins on the server and Ada approves it from a laptop. The credentials stay on the server. <a href="/power-users#remote-login">Follow the remote login guide</a></> } },
  { time: "Evening" },
  { who: "Ada", says: "Let’s ship it tomorrow." },
  { who: "Scout", on: astra, says: "It’s all saved here. We’ll start from this line.",
    note: { id: "storage", topic: "Storage", title: "Kept on this machine.",
      body: <>The session is a file in <code>~/.omni</code>, readable only by the person running Omni. The prompts went to the providers that answered them. <a href="/docs">Read the docs</a></> } },
  { stage: "End of session." },
]
const notes = session.flatMap(line => "note" in line && line.note ? [line.note] : [])

export default function Transcript() {
  return <div className="site-transcript">
    <header>
      <h2>A working session, with notes</h2>
      <div>
        <p>Ada is adding offline search to a notes app. Scout is the agent. Omni says nothing, so its part is written in the margin. This is an example.</p>
        <p className="contents">In the margin: {notes.map(({ id, topic }, i) => <span key={id}><a href={"#transcript-" + id}>{topic}</a>{i < notes.length - 1 ? ", " : "."}</span>)} At the end: <a href="#transcript-company">companies</a> and <a href="#transcript-power">power users</a>.</p>
      </div>
      <fieldset><legend>Read</legend>
        <label><input type="radio" name="transcript-view" defaultChecked />Everything</label>
        <label><input type="radio" name="transcript-view" id="transcript-notes" />Only the notes</label>
      </fieldset>
    </header>

    <div className="play">
      {session.map((line, i) => {
        if ("time" in line) return <p key={i} className="time">{line.time}</p>
        const margin = line.note && <aside id={"transcript-" + line.note.id}>
          <p>{line.note.topic}</p><h3>{line.note.title}</h3><p>{line.note.body}</p>
        </aside>
        if ("stage" in line) return <div key={i} className="turn stage" data-noted={line.note ? "" : undefined}><p className="said">{line.stage}</p>{margin}</div>
        return <div key={i} className="turn" data-who={line.who} data-noted={line.note ? "" : undefined}>
          <p className="who"><b>{line.who}</b>{line.who === "Scout" && <span data-moved={line.moved ? "" : undefined}>{line.on}</span>}</p>
          <p className="said">{line.says}</p>{margin}
        </div>
      })}
    </div>

    <div className="after">
      <section id="transcript-company">
        <h3>If this were a company</h3>
        <p>Ada could pin the session to a company account, and it would have nowhere else to go. The plugin for the in-house agent could be published privately, for the organization only. Omni would run on the company’s own machines, one setup at a time.</p>
        <a href="/enterprise">Omni for enterprise</a>
      </section>
      <section id="transcript-power">
        <h3>If Ada liked to tinker</h3>
        <p>There is a rule that sends every request for one model to another. There is a tier order to rearrange, a list for each kind of work, and a dashboard that shows what each account has left. The field guide walks through all of it.</p>
        <a href="/power-users">Omni for power users</a>
      </section>
      <section className="begin">
        <h3>Your session starts with one account.</h3>
        <ButtonLink href="#get-started">Get started</ButtonLink>
      </section>
    </div>

    <footer>{sitemap.map(({ title, links }) => <p key={title}><strong>{title}</strong>
      <span>{links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}</span></p>)}</footer>
  </div>
}
