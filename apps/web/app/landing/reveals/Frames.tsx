"use client"

import { useState, type CSSProperties } from "react"
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react"
import { Title, models } from "./shared"
import "./frames.css"

const takes = [
  ["noon", "Draw a lighthouse with two red stripes."],
  ["dusk", "Make it sunset. Keep the same view."],
  ["night", "Now turn on the light."],
] as const

export function Frames() {
  const [active, set] = useState(1)
  return <div className="frames-page">
    <div className="frames-top">
      <Title />
      <p className="hero-lede">One brief, three models. Silicon Omni gives each model the details it needs from your earlier turns with Scout.</p>
    </div>
    <div className="frames-film" style={{ "--frame": 1-active } as CSSProperties}>
      <div className="frames-reel" role="group" aria-label="Explore the three turns">
        {takes.map(([print],i) =>
          <button key={print} aria-pressed={i===active} aria-label={"Turn " + (i+1) + " with "+models[i].name}
            onClick={() => set(i)}>
            <img src={"/prints/"+print+".webp"} alt={"The same red and white lighthouse at "+print} width="1024" height="680" />
            <span>0{i+1} <b>▶</b> {models[i].name}</span>
          </button>)}
      </div>
    </div>
    <div className="frames-bottom">
      <button data-js="" aria-label="Previous turn" onClick={()=>set((active+2)%3)}><ArrowLeft aria-hidden/></button>
      <div role="status" aria-atomic="true">
        <div key={active} className="hero-arrive">
          <span>Turn {active+1} · Scout with {models[active].name}</span>
          <p>“{takes[active][1]}”</p>
        </div>
      </div>
      <button data-js="" aria-label="Next turn" onClick={()=>set((active+1)%3)}><ArrowRight aria-hidden /></button>
    </div>
  </div>
}
