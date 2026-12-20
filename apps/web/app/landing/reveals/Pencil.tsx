"use client"

import { useState, type CSSProperties } from "react"
import { ArrowRight, ArrowCounterClockwise } from "@phosphor-icons/react"
import { models, Title } from "./shared"
import "./pencil.css"

const lines = ["Paper wings", "caught a", "real breeze."]

export function Pencil() {
  const [line, set] = useState(0)
  const next = (line + 1) % lines.length
  return <div className="rv-spread pencil-desk">
    <div className="rv-copy">
      <Title />
      <p className="hero-lede">Ask Scout for a six-word story. Switch models every two words and see how Silicon Omni keeps the story going.</p>
      <button className="rv-action" data-js="" onClick={() => set(next)}>
        {next ? <>Continue with {models[next].name} <ArrowRight aria-hidden weight="bold" /></>
          : <><ArrowCounterClockwise aria-hidden weight="bold" /> Start again</>}
      </button>
    </div>
    <div className="pencil-sheet">
      <div className="pencil-binding" aria-hidden />
      <div className="pencil-paper">
        <header><img src="/prints/scout.webp" alt="" width="32" height="32"/>Scout <span>Draft {line + 1} / 3</span></header>
        <div className="pencil-prose" aria-live="polite" aria-atomic="true">
          {lines.map((text, i) =>
            <div key={text} style={{ color: ["#db4b1d","#2256ed","#007256"][i] }}>
              {line >= i && <><span>{text} </span><small>{models[i].name}</small></>}
            </div>)}
        </div>
        <svg className="pencil-doodle" viewBox="0 0 400 125" fill="none" aria-hidden>
          <path d="M8 107C115 139 202 5 147 11C91 17 170 143 298 64" stroke="#3168cf" strokeDasharray="7 6" strokeWidth="2.5" strokeLinecap="round"/>
          <g fill="#517ff7" stroke="#214fac" strokeWidth="2.4" strokeLinejoin="round" transform="rotate(-8,322,52)">
            <path d="M269 30L390 12L330 93L315 69L305 86L298 54Z" fill="#fafbff" />
            <path d="M305 86L298 54L390 12L312 63Z"/>
            <path d="M305 86L330 51L312 63Z" fill="#17389c"/>
            <path d="M390 12L312 63L330 93Z" fill="#afd7ff"/>
          </g>
        </svg>
      </div>
      <div className="pencil-stick" aria-hidden style={{ "--paint": models[line].ink, "--turn": line } as CSSProperties}>
        <span>Silicon Omni</span><i />
      </div>
    </div>
  </div>
}
