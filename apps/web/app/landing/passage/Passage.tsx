import { Fragment, type CSSProperties, type ReactNode } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { Models, Terminal, Thoughts, Token } from "./Minis"
import { Reading } from "./Reading"
import { Annotation } from "./Annotation"
import { Session } from "./Session"
import "./passage.css"

function Ink({ children }: { children: string }) {
  return children.split(" ").map((word, i) => <Fragment key={i}>{i ? " " : ""}<span data-ink="">{word}</span></Fragment>)
}

// The 640px opening has the same smoothed corners as the Accounts artwork.
// Clip the inner half of each stroke so all eight bands grow outwards.
const opening = "M640 180c84.85 0 127.28 0 153.64 26.36c26.36 26.36 26.36 68.79 26.36 153.64L820 640c0 84.85 0 127.28 -26.36 153.64c-26.36 26.36 -68.79 26.36 -153.64 26.36L360 820c-84.85 0 -127.28 0 -153.64 -26.36c-26.36 -26.36 -26.36 -68.79 -26.36 -153.64L180 360c0 -84.85 0 -127.28 26.36 -153.64c26.36 -26.36 68.79 -26.36 153.64 -26.36Z"
const bands = 8

function Portal() {
  return <svg className="passage-rings" width="1000" height="1000" viewBox="0 0 1000 1000" aria-hidden>
    <defs>
      <path id="omni-opening" d={opening} />
      <clipPath id="omni-rim"><path clipRule="evenodd" d={"M0 0H1000V1000H0Z" + opening} /></clipPath>
    </defs>
    <g clipPath="url(#omni-rim)" fill="none">
      {Array.from({ length: bands }, (_, i) =>
        <use key={i} href="#omni-opening" strokeWidth={360 * (1 - i / bands)} style={{ "--i": i } as CSSProperties} />)}
    </g>
  </svg>
}

const notes = [
  ["agents", "How does Omni power a Silicon?", "Your agent sends requests to Omni. Omni finds a model and account you’ve approved and calls a harness through its plugin. The harness gives the model tools to do the work.", "/power-users#integrations", "Connect your agent"],
  ["routing", "What happens when an account reaches a limit?", "Omni tries another available account for the same model. If you’ve chosen fallback models, it can try those next. Scout can keep working for as long as there’s a match. If every option runs out, Omni stops and tells you.", "/power-users#fallback", "Choose what comes next"],
  ["accounts", "Can I spread work across subscriptions?", "Yes. When two accounts on the same tier can run the same model, Omni gives each a turn at starting new sessions. This is called round-robin. An active session stays on its account unless you switch or the account fails.", "/power-users#accounts", "Connect another account"],
  ["activity", "Can I follow Scout’s thinking?", "The dashboard brings sessions, tool calls and usage together. Open a turn to read the thinking summary if the harness provides one. You can also see the limits and reset times each provider reports.", "/power-users#activity", "See what your agent is doing"],
  ["change", "Can I switch models in the middle of a session?", "Choose a new model between turns. Omni keeps the transcript on the machine running your agent and shares relevant conversation history with the next provider. Private reasoning stays out of that handoff.", "/power-users#activity", "Change the model"],
  ["plugins", "What if I built my own harness?", "Write a plugin to connect it to Omni. Your Silicon can use it alongside Claude Code, Codex, Antigravity, OpenCode, Pi and other harnesses from the marketplace.", "/power-users#create", "Create a plugin"],
  ["remote-login", "What if my Silicon runs on a server?", "Start remote login on the server and approve the request in your own browser. The dashboard can stay private. Each plugin offers its own sign-in methods.", "/power-users#remote-login", "Follow the remote login guide"],
  ["subscription", "Can people use their own subscription in my app?", "Yes, when the plugin supports subscription sign-in. Your app asks Omni which methods are available and guides each person through their provider’s sign-in.", "/power-users#subscription", "Add sign-in to an app"],
  ["categories", "Can Scout choose a model by task?", "Give categories like code or research their own order of models. Ask for a category and Omni finds a match among the accounts you’ve connected.", "/power-users#categories", "Route by task"],
  ["forks", "Can we take an idea in two directions?", "Fork a session where you want to try something different. Both sessions start from the same history. You and your Silicon can follow each approach independently.", "/power-users#fork", "Try a session fork"],
] as const

export function Passage({ children, hero }: { children?: ReactNode; hero?: ReactNode }) {
  return <article className="passage">
    <Reading>
      {children ?? <div className="passage-text">
        <p>
          Your <Annotation lead accent text="agent"><img className="mini scout" src="/prints/scout.webp" width="432" height="432" alt="" /></Annotation>{" "}
          has spent the last hour tracking down a bug in your <Annotation lead text="code"><Terminal /></Annotation>.{" "}
          <Ink>It finds the problem, writes a fix and starts running the tests. With one test left, your account hits its limit. Can you switch to another subscription in the middle of a</Ink>{" "}
          <Annotation text="conversation"><Thoughts /></Annotation>{" "}
          <Ink>and let your agent finish without explaining the problem all over again?</Ink>
        </p>
        <p>
          <Annotation accent text="Silicon Omni"><Token /></Annotation>{" "}
          <Ink>powers your agent with the</Ink>{" "}
          <Annotation text="models"><Models /></Annotation>{" "}
          <Ink>and subscriptions you choose. It can switch accounts automatically when one hits its limit. You can change models, too. Omni passes along the relevant history so your agent can get back to that last test.</Ink>
        </p>
      </div>}
      {hero ?? <div className="passage-reveal">
        <div className="passage-stage">
          <div className="passage-scene">
            <div className="passage-title">
              <h1><span>One agent.</span><br /><span className="accent">Many models.</span></h1>
              <p className="intro">Switch models mid-conversation. See which tools your agent called and how many tokens it used on each turn.</p>
            </div>
            <div className="pond" aria-hidden>
              <img className="koi warm" src="/prints/saffron.webp" alt="" width="1208" height="768" />
              <img className="koi cool" src="/prints/indigo.webp" alt="" width="1208" height="768" />
              <div className="pearl"><i /><i /><i /></div>
              <svg className="bubbles" viewBox="0 0 900 360" fill="none">
                {[[380,103,7],[363,70,10],[409,133,4],[540,105,5],[554,74,11],[543,48,3],[437,270,4],[481,292,9],[469,317,4]].map(([cx,cy,r],i) =>
                  <circle key={i} cx={cx} cy={cy} r={r} stroke={i < 3 ? "#ff934c" : "#478aff"} strokeWidth="1.8" />)}
              </svg>
              <canvas className="pond-bloom" width="264" height="116" />
            </div>
          </div>
          <Portal />
        </div>
      </div>}
    </Reading>
    <Session />
    <section className="passage-notes">
      <h2>A few questions.</h2>
      {notes.map(([id, title, body, link, label]) => <details key={id} id={id} open={id === "agents"}>
        <summary>{title}</summary>
        <p>{body}</p>
        {id === "remote-login" && <p>For a Codex account named devbox, start with <code>omni auth login devbox --slot openai --method device_code</code>.</p>}
        <a href={link} className="read-on">{label} <ArrowRight size={16} aria-hidden /></a>
      </details>)}
      <div><ButtonLink href="#get-started">Connect your agent</ButtonLink>
        <a href="#for-agents" className="read-on">Ask your agent <ArrowRight size={16} aria-hidden /></a></div>
    </section>
  </article>
}
