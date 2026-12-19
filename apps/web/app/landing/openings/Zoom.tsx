"use client"

import { useState } from "react"
import { Minus, Plus } from "@phosphor-icons/react"
import "./zoom.css"

const readings = [
  ["Your agent can", "outgrow its model."],
  ["The agent we work with today should be able to use", "the models we discover tomorrow."],
  ["A project can last for years. In that time, we’ll discover new models, try different tools and change the way we work.",
    "We built Silicon Omni so our agents can grow with us."],
  ["Imagine an agent we call Scout. In our first week together, we ask Scout to draw a floor plan. Six months later, we’re ready to build.",
    "By then, we may have a better model for working out how much timber we need. Silicon Omni lets us change models in the same session and brings the relevant history along.",
    "We can start with the plan we drew together."],
]
const counts = readings.map(text => text.join(" ").split(/\s+/).length)

export function Zoom() {
  const [level, change] = useState(0)
  return <div className="zoom-story" data-level={level}>
    <div className="zoom-words" aria-live="polite" aria-atomic="true">
      <div key={level}>
        {readings[level].map((part, i) =>
          <p key={i} style={{ animationDelay: i * 70 + "ms" }}>{part}</p>)}
      </div>
    </div>
    <div className="zoom-lens" data-js="">
      <div className="zoom-rule">
        <button aria-label="Shorter version" disabled={level === 0} onClick={() => change(level - 1)}><Minus aria-hidden /></button>
        <div className="zoom-ticks">
          {counts.map((count, i) => <button key={i} aria-label={"Read " + count + " words"} aria-pressed={level === i}
            onClick={() => change(i)}><span>{count}</span></button>)}
        </div>
        <button aria-label="Longer version" disabled={level === readings.length - 1} onClick={() => change(level + 1)}><Plus aria-hidden /></button>
      </div>
      <p>Silicon Omni in <strong>{counts[level]} words</strong></p>
    </div>
    <noscript>{readings[3].join(" ")}</noscript>
  </div>
}
