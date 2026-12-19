"use client"

import { useState } from "react"
import { ArrowCounterClockwise, ArrowRight, ChartBar, TerminalWindow } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Mark } from "../../mark"

const turns = [
  {
    model: "Opus", harness: "Claude Code", print: "saffron",
    summary: "The Help link still points to the old address. I’ll check where the guide moved.",
    tool: "Read Footer.tsx", usage: "812 in · 114 out",
  },
  {
    model: "Astra", harness: "Codex", print: "indigo",
    summary: "The guide now lives at /docs. I’ll update the link I found in the footer.",
    tool: "Edit Footer.tsx", usage: "938 in · 126 out",
  },
] as const

export function Session() {
  const [index, setIndex] = useState(0)
  const turn = turns[index]
  return <section className="passage-session" aria-label="Example session with Scout">
    <h2>What changes <span className="accent">between turns?</span></h2>
    <p className="intro">Scout is fixing a broken link. <span className="try-switch">Switch models in this example to see how Omni carries the work forward.</span></p>
    <div aria-live="polite" aria-atomic="true">
      <ol className="model-path" aria-label="How the request travels">
        <li>
          <span><img src="/prints/scout.webp" width="432" height="432" loading="lazy" alt="" /></span>
          <strong>Scout</strong>Your Silicon
        </li>
        <li>
          <span><Mark h={24} ramp /></span>
          <strong>Omni</strong>Same session
        </li>
        <li key={turn.model}>
          <span><img src={"/prints/" + turn.print + ".webp"} width="1208" height="768" loading="lazy" alt="" /></span>
          <strong>{turn.model}</strong>via {turn.harness}
        </li>
      </ol>
      <div className="activity" key={turn.model}>
        <span>Turn {index + 1} of 2 · Thinking summary</span>
        <p>“{turn.summary}”</p>
        <div>
          <span><TerminalWindow aria-label="Tool" size={17} />{turn.tool}</span>
          <span><ChartBar aria-hidden size={17} />Tokens · {turn.usage}</span>
        </div>
      </div>
    </div>
    <noscript><p className="intro">On the next turn, we choose Astra through Codex. Scout uses the address found with Opus to update the footer in the same session.</p></noscript>
    <Button onClick={() => setIndex(index ? 0 : 1)}>{index
      ? <><ArrowCounterClockwise aria-hidden />Replay example</>
      : <>Switch to Astra <ArrowRight aria-hidden /></>}</Button>
  </section>
}
