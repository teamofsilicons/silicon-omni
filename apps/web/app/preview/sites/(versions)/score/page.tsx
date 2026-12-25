import type { ReactNode } from "react"
import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Copy } from "@/app/landing/Copy"
import { categories, commands, plugins, sitemap } from "../../facts"
import { Heads, staveTop, Staves, height, type Bar } from "./notation"
import { Scroller } from "./Scroller"
import "./score.css"

const players = [["Claude Max", "Opus"], ["Claude Pro", "Opus"], ["ChatGPT Pro", "Astra"], ["This computer", "Qwen"]]

type Movement = { id: string; mark: string; title: string; alt: string; plays: number[][]; bar: Bar; words: ReactNode }
const more = (label: string, href: string) => <a className="read-on" href={href}>{label} <ArrowRight aria-hidden size={16} /></a>

const music: Movement[] = [
  { id: "limit", mark: "Limits", title: "One account rests. Another plays on.",
    alt: "The first stave plays, then rests. The second stave picks the tune up on the next beat.",
    plays: [[0, 0, .46], [1, .46, 1]],
    bar: { width: 1080, staves: [
      [{ say: [4, "with energy"] }, { beam: [[5, 2], [10, 4], [15, 5], [20, 7]] }, { beam: [[27, 6], [32, 4]] }, { note: [39, 5] }, { rest: [50, 96] }, { say: [50, "at its limit"] }],
      [{ pause: 20 }, { say: [50, "takes over"] }, { beam: [[52, 3], [57, 5], [62, 6], [67, 8]] }, { beam: [[75, 7], [80, 5]] }, { held: [90, 6] }],
      [{ pause: 25 }, { pause: 75 }], [{ pause: 25 }, { pause: 75 }],
    ] },
    words: <><p>Claude Max reaches its limit, so Claude Pro takes the part. It runs the same model, and the work doesn’t stop for a new sign-in.</p>{more("See how accounts take turns", "/power-users#accounts")}</> },
  { id: "fallback", mark: "Fallbacks", title: "Then your list decides who enters.",
    alt: "The second stave rests too, and the third stave enters.",
    plays: [[1, 0, .3], [2, .3, 1]],
    bar: { width: 980, staves: [
      [{ rest: [4, 96] }],
      [{ beam: [[5, 5], [10, 3], [15, 4]] }, { note: [23, 2] }, { rest: [36, 96] }, { say: [36, "at its limit"] }],
      [{ pause: 16 }, { say: [19, "next on the list"] }, { beam: [[36, 1], [42, 3], [48, 4], [54, 6]] }, { beam: [[63, 7], [69, 6], [75, 4], [81, 5]] }, { held: [91, 3] }],
      [{ pause: 25 }, { pause: 75 }],
    ] },
    words: <><p>When no account can run Opus, Omni goes back to the top of your list and takes the first model that’s free. Here that is Astra.</p>{more("Write your list", "/power-users#fallback")}</> },
  { id: "change", mark: "Changes", title: "Change the model and hold the note.",
    alt: "A long slur carries one phrase from the third stave up to the first.",
    plays: [[2, 0, .44], [0, .44, 1]],
    bar: { width: 1080, slurs: [[37, 2, 6, 52, 0, 3]], staves: [
      [{ pause: 20 }, { say: [57, "same conversation"] }, { held: [52, 3] }, { beam: [[62, 5], [67, 6], [72, 8], [77, 7]] }, { beam: [[84, 5], [89, 6]] }, { note: [95, 4] }],
      [{ pause: 25 }, { pause: 75 }],
      [{ beam: [[5, 2], [10, 4], [15, 3], [20, 5]] }, { note: [28, 4] }, { held: [37, 6] }, { pause: 75 }],
      [{ pause: 25 }, { pause: 75 }],
    ] },
    words: <><p>Switch between any two turns. The next model gets the conversation and the tool results. Private reasoning stays behind.</p>{more("See what carries over", "/power-users#activity")}</> },
  { id: "work", mark: "Kinds of work", title: "Name the work and the players are set.",
    alt: "Four chords, one for each kind of work, spread over the staves in order.",
    plays: [[2, 0, .25], [0, .25, .5], [2, .5, .75], [0, .75, 1]],
    bar: { width: 1120, staves: [
      [{ chord: [36, [2, 4, 6]] }, { chord: [84, [1, 3, 5]] }, { say: [6, "code"] }, { say: [30, "design"] }, { say: [54, "research"] }, { say: [78, "writing"] }, { pause: 12 }, { pause: 60 }],
      [{ chord: [18, [3, 5]] }, { chord: [42, [2, 4]] }, { chord: [66, [3, 5]] }, { chord: [90, [2, 4]] }],
      [{ chord: [12, [2, 4, 6]] }, { chord: [60, [3, 5, 7]] }, { pause: 36 }, { pause: 84 }],
      [{ pause: 25 }, { pause: 75 }],
    ] },
    words: <><dl>{categories.slice(0, 4).map(({ id, label, models }) => <div key={id}>
      <dt>{label}</dt><dd>{models.slice(0, 3).map(model => model.split("/")[1]).join(", ")}</dd></div>)}</dl>
      <p>Omni tries each list in order. You can rewrite any of them.</p>{more("Try the routing workbench", "/routing")}</> },
  { id: "harness", mark: "Harnesses", title: "Any harness can join in.",
    alt: "All four staves enter one after another until everyone plays together.",
    plays: [[0, 0, 1], [1, .16, 1], [2, .32, 1], [3, .48, 1]],
    bar: { width: 1080, staves: [
      [{ say: [4, "all together"] }, { beam: [[5, 4], [10, 5], [15, 6], [20, 4]] }, { beam: [[28, 5], [33, 7], [38, 6]] }, { beam: [[56, 4], [61, 6], [66, 8]] }, { beam: [[76, 7], [81, 5], [86, 6]] }, { held: [94, 4] }],
      [{ beam: [[20, 2], [25, 3], [30, 5]] }, { beam: [[40, 4], [45, 2]] }, { beam: [[56, 3], [61, 4], [66, 5]] }, { note: [76, 4] }, { held: [94, 2] }],
      [{ beam: [[36, 6], [41, 4], [46, 5], [51, 3]] }, { beam: [[61, 4], [66, 2]] }, { beam: [[76, 3], [81, 5], [86, 4]] }, { held: [94, 6] }],
      [{ note: [52, 1] }, { note: [61, 3] }, { beam: [[71, 2], [76, 4], [81, 3], [86, 1]] }, { held: [94, 2] }],
    ] },
    words: <><p>Each one connects through a plugin. Omni conducts. The harnesses play.</p>
      <ul>{plugins.map(({ id, name }) => <li key={id}><a href={"/plugins/" + id}>{name}</a></li>)}<li><a href="/power-users#create">Yours</a></li></ul>
      {more("Browse the marketplace", "/plugins")}</> },
  { id: "solo", mark: "Enterprise", title: "Company work can stay a solo.",
    alt: "Only the second stave plays. The others rest for the whole bar.",
    plays: [[1, 0, 1]],
    bar: { width: 980, staves: [
      [{ rest: [4, 96] }],
      [{ say: [4, "solo"] }, { beam: [[5, 5], [11, 7], [17, 6]] }, { held: [27, 6] }, { beam: [[39, 7], [45, 5], [51, 6], [57, 4]] }, { note: [67, 5] }, { beam: [[76, 3], [82, 4]] }, { held: [92, 2] }],
      [{ rest: [4, 96] }], [{ rest: [4, 96] }],
    ] },
    words: <><p>Pin a session to one company account and it has nowhere else to go. Run Omni on machines you choose, and keep your own plugins inside the organization.</p>
      <ButtonLink href="/enterprise">Omni for enterprise</ButtonLink></> },
  { id: "adlib", mark: "Power users", title: "Play it twice, two different ways.",
    alt: "The same phrase has a first ending and a second ending, marked with brackets.",
    plays: [[2, 0, .48], [3, .48, 1]],
    bar: { width: 1080, endings: [[36, 63, "1."], [66, 96, "2."]], staves: [
      [{ pause: 18 }, { pause: 50 }, { pause: 81 }], [{ pause: 18 }, { pause: 50 }, { pause: 81 }],
      [{ say: [4, "ad lib."] }, { beam: [[5, 5], [10, 7], [15, 6], [20, 8]] }, { note: [28, 4] }, { beam: [[39, 5], [44, 7], [49, 6]] }, { held: [58, 4] }, { pause: 81 }],
      [{ pause: 18 }, { pause: 50 }, { beam: [[69, 3], [74, 1], [79, 2], [84, 4]] }, { held: [91, 3] }],
    ] },
    words: <><p>Fork a session and take it in two directions. Send one model’s requests to another. Approve a server’s login from your laptop. The field guide has every command.</p>
      <ButtonLink href="/power-users">Open the field guide</ButtonLink></> },
]

export default function Score() {
  return <div className="site-score">
    <Heads />
    <Scroller marks={<header>
      <h2>One piece of work, played by whoever is free</h2>
      <nav className="marks" aria-label="Bars">{music.map(({ id, mark }, i) => <a key={id} href={"#score-" + id}><b>{"ABCDEFG"[i]}</b>{mark}</a>)}</nav>
    </header>}>
      <ul className="players" aria-label="Players">{players.map(([account, model], i) => <li key={account} style={{ top: `calc(var(--tall) * ${((staveTop(i) + 32) / height).toFixed(4)})` }}>
        <span>{account}</span><span>{model}</span>
      </li>)}</ul>
      {music.map(({ id, title, alt, plays, bar, words }, i) => <section key={id} id={"score-" + id} className="bar" data-plays={JSON.stringify(plays)} aria-labelledby={`score-${id}-title`}>
        <Staves bar={bar} label={alt} last={i === music.length - 1} />
        <div className="words"><h3 id={`score-${id}-title`}><b aria-hidden>{"ABCDEFG"[i]}</b>{title}</h3>{words}</div>
      </section>)}
      <div className="tail" aria-hidden><svg viewBox="0 0 60 60" width="54" height="54"><path d="M30 2v56M2 30h56" stroke="currentColor" strokeWidth="2.5" /><ellipse cx="30" cy="30" rx="14" ry="19" fill="none" stroke="currentColor" strokeWidth="4.5" /></svg>to the coda</div>
    </Scroller>

    <section className="coda" aria-labelledby="score-coda">
      <svg viewBox="0 0 60 60" width="60" height="60" aria-hidden focusable="false"><path d="M30 2v56M2 30h56" stroke="currentColor" strokeWidth="2.5" /><ellipse cx="30" cy="30" rx="14" ry="19" fill="none" stroke="currentColor" strokeWidth="4.5" /></svg>
      <h2 id="score-coda">Bring one account and begin.</h2>
      <ol>{([["Add a harness", commands.add], ["Name an account", commands.create], ["Sign in", commands.login]] as const).map(([step, command], i) => <li key={command}>
        <span>{step}</span><code id={"score-step-" + i} tabIndex={-1}>{command}</code><Copy text={command} name={"Copy: " + step} target={"score-step-" + i} />
      </li>)}</ol>
      <div><ButtonLink href="#get-started">Get started</ButtonLink><ButtonLink href="/docs" variant="secondary">Read the docs</ButtonLink></div>
    </section>

    <footer>{sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
      <strong>{title}</strong>
      <span>{links.map(([label, href]) => <a key={href} href={href}>{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={13} />}</a>)}</span>
    </nav>)}</footer>
  </div>
}
