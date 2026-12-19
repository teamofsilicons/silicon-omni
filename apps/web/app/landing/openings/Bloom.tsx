"use client"

import { useState, type ReactNode } from "react"
import { Plus } from "@phosphor-icons/react"
import { reveal } from "./reveal"
import "./bloom.css"

const flowers = [
  { label: "Scout", print: "poppy", note: "Scout is a Silicon, our name for an AI agent. We ask Scout to help us plant a garden in the narrow strip beside our house." },
  { label: "model", print: "aster", note: "One model helps Scout plan what to plant. Later, we choose another to help write the code for a watering system." },
  { label: "Silicon Omni", print: "sun", note: "Omni shares the relevant history with the next model. Scout can use the planting plan to work out which beds need water." },
]

function Stanza({ index, lead, children }: { index: number; lead: string; children: ReactNode }) {
  const [open, show] = useState(false)
  const { label, print, note } = flowers[index]
  const id = "bloom-" + print
  return <div className={"stanza " + print}>
    <p>{lead} <button aria-expanded={open} aria-controls={id} onClick={() => { show(!open); if (!open) reveal(id) }}>
      <span>{label}</span>
      <span className="bloom-head"><img draggable={false} alt="" src={"/prints/" + print + ".webp"} width="756" height="1182" />
        <Plus size={11} weight="bold" aria-hidden />
      </span>
    </button>{children}</p>
    <div className="bloom-reply" id={id} aria-hidden={!open}>
      <div><p>{note}</p></div>
    </div>
  </div>
}

export function Bloom() {
  return <div className="bloom">
    <h2>Why give an agent <span>a name?</span></h2>
    <Stanza index={0} lead="Because we expect to meet again. A question we ask"> today might grow into a year of work together.</Stanza>
    <Stanza index={1} lead="In that year, we might change Scout’s"> a dozen times.</Stanza>
    <Stanza index={2} lead="We built"> so we can change models and carry on with the same agent, in the same conversation.</Stanza>
  </div>
}
