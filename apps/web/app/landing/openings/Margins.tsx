"use client"

import { useState } from "react"
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react"
import { Thoughts } from "../passage/Minis"
import { reveal } from "./reveal"
import "./margins.css"

const entries = [
  ["The agent", "We call an AI agent a Silicon. Scout is the one we come back to when we want to pick up a project.", "scout"],
  ["The model", "A model helps Scout reason about a problem. We can choose one to review a plan and another to turn it into code.", "indigo"],
  ["The tools", "A harness gives Scout tools to act on a plan. A plugin connects that harness to Omni. We can even build our own.", "poppy"],
  ["The conversation", "Omni keeps a transcript on the machine running Scout. When we switch, it shares the relevant history with the next provider.", "thoughts"],
]

function Initial() {
  return <span className="print-initial">S<svg viewBox="0 0 88 96" aria-hidden fill="none" stroke="currentColor" strokeWidth="1">
    <rect x="2" y="2" width="84" height="92" /><rect x="5" y="5" width="78" height="86" strokeWidth=".5" />
    <path d="M12 79Q3 66 12 48T16 18Q23 8 40 9M73 14Q84 26 76 41T69 79Q62 86 47 86" />
    {[0, 180].map(a => <g key={a} transform={"rotate(" + a + " 44 48)"} fill="currentColor">
      <path d="M13 44Q17 29 12 22Q8 36 13 44M17 22Q19 11 25 10Q24 18 17 22M9 62Q13 49 17 50Q16 57 9 62" />
      <path d="M72 17l1-6 2 6 6 1-6 2-2 6-1-6-6-2Z" />
      <circle cx="12" cy="12" r="2" />
    </g>)}
  </svg></span>
}

export function Margins() {
  const [index, select] = useState(0)
  const [title, text, art] = entries[index]
  const next = (index + 1) % entries.length
  function term(n: number, phrase: string) {
    return <button aria-pressed={index === n} aria-controls="margin-note"
      onClick={() => { select(n); reveal("margin-note") }}>
      {phrase}<sup>{n+1}</sup>
    </button>
  }
  return <div className="margins">
    <div className="folio"><span>On working with Silicons</span><span>Notes on Omni</span></div>
    <div className="printed-essay">
      <p><Initial />ome of the projects we begin with {term(0, "an agent")} will outlive the first {term(1, "model")} we choose for it.</p>
      <p>We want our agent, Scout, to use new {term(2, "tools")} and build on what we’ve already figured out together.</p>
      <p>We built Silicon Omni so {term(3, "the conversation")} can continue as the models behind Scout change.</p>
    </div>
    <aside aria-label="Margin notes">
      <button className="specimen-print" aria-label="Show the next illustration" onClick={() => select(next)}>
        {art === "thoughts" ? <Thoughts /> :
          <img key={art} alt="" src={"/prints/" + art + ".webp"} className={"figure-" + art} />}
      </button>
      <div id="margin-note" aria-live="polite" aria-atomic="true">
        <div key={index} className="show-copy">
          <h3><span>{index + 1}</span> {title}</h3>
          <p>{text}</p>
        </div>
      </div>
      <div data-js="" className="note-browse">
        <button aria-label="Previous margin note" onClick={() => select((index + entries.length - 1) % entries.length)}><ArrowLeft aria-hidden /></button>
        <span>{index + 1} / {entries.length}</span>
        <button aria-label="Next margin note" onClick={() => select(next)}><ArrowRight aria-hidden /></button>
      </div>
    </aside>
    <noscript>{entries.slice(1).map(([label, note]) => <p key={label}><strong>{label}.</strong> {note}</p>)}</noscript>
  </div>
}
