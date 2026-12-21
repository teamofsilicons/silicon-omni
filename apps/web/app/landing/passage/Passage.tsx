import { Fragment, type ReactNode } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Idea, ModelStack, Silicon, Subscriptions, Token } from "./Minis"
import { Reading } from "./Reading"
import { Annotation } from "./Annotation"
import { Session } from "./Session"
import "./passage.css"

function Ink({ children }: { children: string }) {
  return children.split(" ").map((word, i) => <Fragment key={i}>{i ? " " : ""}<span data-ink="">{word}</span></Fragment>)
}

function EcosystemLink() {
  return <a className="passage-link ecosystem-link" href="https://teamofsilicons.com"
    target="_blank" rel="noopener noreferrer" aria-label="Visit Team of Silicons (opens in a new tab)">
    <span className="mini-holder" aria-hidden>
      <span className="ecosystem-tile">
        <img src="/landing/tos-mark.svg" alt="" width="284" height="284" draggable={false} />
      </span>
      <span className="ecosystem-arrow"><ArrowUpRight size="100%" weight="bold" /></span>
    </span>
  </a>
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

export function Passage({ children, hero, endAtHero }: { children?: ReactNode; hero?: ReactNode; endAtHero?: boolean }) {
  return <article className="passage">
    <Reading>
      {children ?? <div className="passage-text">
        <p>
          Most of us are already subscribed to the <Annotation lead text="frontier models" punctuation=";" description="Claude, Gemini and ChatGPT"><ModelStack /></Annotation>{" "}
          products and <Annotation lead accent text="agents"><Silicon /></Annotation>{" "}
          should be able to leverage that inference instead of having to depend on <span className="phrase">expensive API calls.</span>
        </p>
        <p>
          <Annotation accent text="Silicon Omni"><Token /></Annotation>{" "}
          <Ink>provides a reliable SDK that can be used with agents and agentic products to use existing</Ink>{" "}
          <Annotation text="subscriptions" punctuation=","><Subscriptions /></Annotation>{" "}
          <span className="phrase" data-ink="">provider APIs,</span>{" "}
          <Ink>on-device models and/or custom models. With a suite of inference engines, Omni offers a powerful way to manage multiple accounts, balance usage with</Ink>{" "}
          <Annotation text="smart routing" punctuation=","><Idea /></Annotation>{" "}
          <Ink>and defining model clusters that perform best for</Ink>{" "}
          <span className="with-mini" data-ink="">your product.<EcosystemLink /></span>
        </p>
      </div>}
      {hero ?? <div className="passage-reveal">
        <div className="passage-stage">
          <div className="passage-scene">
            <div className="passage-title">
              <h1><span>One Silicon.</span><br /><span className="accent">Many models.</span></h1>
              <p className="intro">When one account reaches its limit, Omni can switch to the next and keep your agent working in the same session.</p>
            </div>
            <div className="pond" aria-hidden>
              <img className="koi warm" src="/prints/saffron.webp" alt="" width="1208" height="768" />
              <img className="koi cool" src="/prints/indigo.webp" alt="" width="1208" height="768" />
              <div className="pearl"><i /><i /><i /></div>
              <svg className="bubbles" viewBox="0 0 900 360" fill="none">
                {[[380,103,7],[363,70,10],[409,133,4],[540,105,5],[554,74,11],[543,48,3],[437,270,4],[481,292,9],[469,317,4]].map(([cx,cy,r],i) =>
                  <circle key={i} cx={cx} cy={cy} r={r} stroke={i < 3 ? "#ff934c" : "#478aff"} strokeWidth="1.8" />)}
              </svg>
            </div>
          </div>
          <svg className="passage-rings" viewBox="0 0 400 400" fill="none" aria-hidden>
            {["#3460f0","#557bec","#7389f8","#9985ef","#d981c3","#ff8e85","#ffb880","#ffdfb5"].map((color, i) =>
              <circle key={color} cx="200" cy="200" r={195.5 - i * 9} stroke={color} strokeWidth="9.5" />)}
          </svg>
        </div>
      </div>}
    </Reading>
    {!endAtHero && <Details />}
  </article>
}

function Details() {
  return <>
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
  </>
}
