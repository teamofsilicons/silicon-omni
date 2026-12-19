"use client"

import { useState, type CSSProperties } from "react"
import { ArrowsOutLineHorizontal, ArrowRight, ArrowsInLineHorizontal } from "@phosphor-icons/react"
import "./cabin.css"

export function Cabin() {
  const [split, change] = useState(52)
  const stage = split === 100 ? "plan" : split === 0 ? "colour" : "both"
  return <div className="cabin-layout">
    <div className="cabin-copy">
      <h1>Two models.<br /><em>One brief.</em></h1>
      <p className="hero-lede">We asked our agent, Scout, for a cabin with a round window. Then we switched models and asked for autumn colours.</p>
      <p className="hero-lede">Silicon Omni brings the relevant history along. We only had to ask for the window once.</p>
      <div className="cabin-actions" data-js="">
        <button onClick={() => change(stage === "both" ? 100 : stage === "plan" ? 0 : 52)}>
          {stage === "both" ? "See the first turn" : stage === "plan" ? "Switch to the next model" : "Compare both turns"}
          {stage === "colour" ? <ArrowsInLineHorizontal aria-hidden /> : <ArrowRight aria-hidden />}
        </button>
      </div>
    </div>
    <figure className="cabin-figure">
      <div className="cabin-slide" style={{ "--split": split + "%" } as CSSProperties}>
        <img src="/heroes/art/cabin.webp" width="1200" height="1200" alt="Scout’s cabin in autumn, with a round attic window." />
        <img src="/heroes/art/drawing.webp" width="1200" height="1200" alt="The matching blueprint from the first turn." />
        <div data-js="" className="cabin-grip"><ArrowsOutLineHorizontal size={21} weight="bold" aria-hidden /></div>
        <input data-js="" type="range" min="0" max="100" step="1" value={split} aria-label="Compare the two turns"
          aria-valuetext={split + "% of the blueprint, " + (100 - split) + "% in colour"} onChange={e => change(e.currentTarget.valueAsNumber)} />
      </div>
      <figcaption>
        <button aria-pressed={stage==="plan"} onClick={()=>change(stage==="plan" ? 52 : 100)}>1　Scout with Claude</button>
        <button aria-pressed={stage==="colour"} onClick={()=>change(stage==="colour" ? 52 : 0)}>2　Scout with GPT</button>
      </figcaption>
    </figure>
  </div>
}
