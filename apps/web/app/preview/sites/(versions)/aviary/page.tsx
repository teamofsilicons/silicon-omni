import type { CSSProperties } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { DEFAULT_TIER_ORDER, TIER_META } from "@/lib/omni-data"
import { categories, commands, sitemap } from "../../facts"
import { Egg, Island } from "./Dots"
import { Specimen, type Callout } from "./Specimen"
import type { Species } from "./birds"
import "./aviary.css"

type Entry = { id: Species; name: string; latin: string; number: string; bird: string; note: string; box: [number, number, number, number]; callouts: Callout[] }
const species: Entry[] = [
  { id: "claude-code", name: "Claude Code", latin: "Cardinalis terminalis", number: "I", bird: "A red cardinal with a tall crest", box: [120, 0, 960, 480],
    note: "Keeps to the terminal. Several can live side by side without mixing.",
    callouts: [
      { part: "Crest", text: "Fable, Opus, Sonnet and Haiku", from: [560, 58], to: [380, 58] },
      { part: "Bib", text: "Shows its plan tier without being asked", from: [716, 300], to: [860, 262] },
      { part: "Tail", text: "A separate folder for each account", from: [348, 432], to: [300, 330] },
    ] },
  { id: "codex", name: "Codex", latin: "Alcedo codicis", number: "II", bird: "A blue kingfisher with an orange breast and a long bill", box: [110, 0, 980, 480],
    note: "Patient, then very quick.",
    callouts: [
      { part: "Bill", text: "Astra, Sol, Terra and Luna", from: [222, 174], to: [238, 0] },
      { part: "Wing", text: "Reasoning effort and fast tiers", from: [720, 262], to: [796, 190] },
      { part: "Breast", text: "A separate home for each account", from: [490, 372], to: [404, 360] },
    ] },
  { id: "antigravity", name: "Antigravity", latin: "Trochilus levis", number: "III", bird: "A green hummingbird hovering at a pink flower", box: [330, -20, 620, 520],
    note: "Rarely seen on the ground.",
    callouts: [
      { part: "Wings", text: "Gemini 4, as Neon and Hydrogen", from: [606, 90], to: [740, 40] },
      { part: "Throat", text: "The Anthropic models offered in Antigravity", from: [654, 238], to: [746, 300] },
      { part: "Tail", text: "Signs in with a Google account", from: [496, 424], to: [404, 350] },
    ] },
  { id: "opencode", name: "OpenCode", latin: "Psittacus apertus", number: "IV", bird: "A green parakeet with a yellow face and a long tail", box: [290, -40, 620, 552],
    note: "Repeats what many others say.",
    callouts: [
      { part: "Voice", text: "Many providers, OpenRouter among them", from: [470, 88], to: [390, 40] },
      { part: "Wing", text: "Local models you have already installed", from: [622, 240], to: [780, 190] },
      { part: "Tail", text: "Never downloads a model by itself", from: [640, 440], to: [780, 440] },
    ] },
  { id: "pi", name: "Pi", latin: "Noctua minima", number: "V", bird: "A small violet owl with golden eyes", box: [290, -40, 620, 552],
    note: "Small, awake and easy to keep.",
    callouts: [
      { part: "Eyes", text: "Every model on your Pi profiles", from: [676, 134], to: [800, 60] },
      { part: "Wing", text: "A light runtime", from: [452, 250], to: [360, 200] },
      { part: "Perch", text: "Subscriptions, OpenRouter or API keys", from: [760, 446], to: [820, 380] },
    ] },
]
const plate = (id: Species) => {
  const { name, latin, number, bird, note, box, callouts } = species.find(s => s.id === id)!
  return <Specimen id={id} box={box} alt={bird} callouts={callouts}>
    <h3><a href={"/plugins/" + id}>{name}</a> <em>{latin}</em></h3><span className="number">Plate {number}</span>
    <p>{note}</p><code>omni add {id}</code>
  </Specimen>
}

const families: Record<string, [string, string]> = {
  gpt: ["GPT", "#12866b"], claude: ["Claude", "#d97757"], gemini: ["Gemini", "#4479ea"], kimi: ["Kimi", "#6a4c93"], deepseek: ["DeepSeek", "#1b2f7a"], glm: ["GLM", "#e2a324"],
}
const odd: Record<string, string> = { "k-pro": "K Pro", v4: "V4", glm: "GLM" }
const model = (address: string) => { const name = address.split("/")[1]; return odd[name] ?? name[0].toUpperCase() + name.slice(1) }
const order = ["Taken first", "Then", "Then", "Then", "Then", "Taken last"]

const index = [
  ...species.map(({ id, name, number }) => ({ label: name, href: "#plate-" + id, at: "Plate " + number })),
  { label: "Yours", href: "#plate-yours", at: "Plate VI" }, { label: "Accounts", href: "#aviary-eggs", at: "Plate VIII" }, { label: "Kinds of work", href: "#aviary-ranges", at: "Plate VII" },
  { label: "Forks", href: "#aviary-habits", at: "Habits" }, { label: "Get started", href: "#get-started", at: "" },
  ...sitemap.flatMap(({ title, links }) => links.map(([label, href]) => ({ label, href, at: title }))),
].sort((a, b) => a.label.localeCompare(b.label))

export default function Aviary() {
  return <div className="site-aviary"><div className="sheet">
    <header>
      <h2>A field guide to the harnesses</h2>
      <p>A harness gives a model its tools. Each one below reaches Omni through a plugin. Omni installs with none of them, so you keep only the ones you use.</p>
      <p className="key"><svg viewBox="0 0 60 12" aria-hidden="true"><circle cx="5" cy="6" r="4" /><path d="M9 6H60" /></svg>Lines point to what sets each one apart. Commands add the plugin.</p>
    </header>

    <div className="plates">
      {plate("claude-code")}{plate("codex")}
      {plate("antigravity")}{plate("opencode")}{plate("pi")}
      <Specimen id="yours" box={[250, 40, 640, 440]} alt="An empty plate with the outline of a bird in blue stitches" callouts={[
        { part: "Song", text: "Lists its models and answers a prompt", from: [812, 206], to: [780, 110] },
        { part: "Ring", text: "Private, or published for others", from: [660, 442], to: [780, 380] },
      ]}>
        <h3><a href="/power-users#create">Yours</a> <em>Species nova</em></h3><span className="number">Plate VI</span>
        <p>This plate is left open for a harness you have built.</p><code>{commands.init}</code>
      </Specimen>
      <section className="ranges" id="aviary-ranges">
        <div className="caption"><h3>Where each kind of work is found</h3><span className="number">Plate VII</span>
          <p>Ask for the work. Omni starts at the middle of its island and moves toward the shore until your accounts can run a model.</p></div>
        <ul>{categories.map(({ id, label, models }, i) => <li key={id}>
          <Island seed={i + 2} colors={models.slice(0, 3).map(m => families[m.split("/")[0]][1])} />
          <b>{label}</b><span>{models.slice(0, 3).map(model).join(", ")}</span>
        </li>)}</ul>
        <p className="families">{Object.values(families).map(([name, color]) => <span key={name} style={{ "--ink": color } as CSSProperties}>{name}</span>)} <a href="/routing">Try the routing workbench</a></p>
      </section>
    </div>

    <section className="eggs" id="aviary-eggs">
      <div className="caption"><h3>Accounts, by size</h3><span className="number">Plate VIII</span>
        <p>Omni takes the largest plan first. Accounts of equal size take turns, one session each. You can change the order.</p></div>
      <ol>{DEFAULT_TIER_ORDER.map((tier, i) => <li key={tier}>
        <Egg size={28 - i * 3} shell={i} /><b>{TIER_META[tier].label}</b><span>{order[i]}</span>
      </li>)}</ol>
    </section>

    <section className="habits" id="aviary-habits">
      <h3>Habits</h3>
      <div><h4>Feeding</h4><p>When one account reaches its limit, Omni finds another that runs the same model. After that it follows the fallbacks you chose.</p><a href="/power-users#fallback">Set your fallbacks</a></div>
      <div><h4>Song</h4><p>A session can change models between turns. The next one picks up the tune, because Omni gives it the conversation so far.</p><a href="/power-users#activity">See what carries over</a></div>
      <div><h4>Pairing</h4><p>Fork a session to try two directions. Both remember everything up to the branch.</p><a href="/power-users#fork">Fork a session</a></div>
    </section>

    <div className="grounds">
      <section className="reserve">
        <h3>The reserve</h3>
        <p>For companies that keep their agents on their own ground. Omni runs on the machines you choose. Session history and credentials stay there, and a plugin can be private to your organization.</p>
        <ButtonLink href="/enterprise">Omni for enterprise</ButtonLink>
      </section>
      <section className="expedition">
        <h3>Longer expeditions</h3>
        <dl>
          <div><dt><a href="/power-users#redirect">Redirect a model</a></dt><dd><code>{commands.replace}</code></dd></div>
          <div><dt><a href="/power-users#pin">Stay with one account</a></dt><dd><code>{commands.pin}</code></dd></div>
          <div><dt><a href="/power-users#remote-login">Sign in on a server</a></dt><dd><code>{commands.remote}</code></dd></div>
        </dl>
        <ButtonLink href="/power-users" variant="secondary">For power users</ButtonLink>
      </section>
    </div>

    <section className="sighting">
      <h3>Record your first sighting</h3>
      <p>One harness and one account are enough.</p>
      <ButtonLink href="#get-started">Get started</ButtonLink>
    </section>

    <footer>
      <h3>Index</h3>
      <ul>{index.map(({ label, href, at }, i) => <li key={label + at} data-letter={label[0] !== index[i - 1]?.label[0] ? label[0] : undefined}>
        <a href={href}>{label}</a> <em>{at}</em>
      </li>)}</ul>
    </footer>
  </div></div>
}
