"use client"

import { useRef, useState, type PointerEvent } from "react"
import { ArrowsClockwise } from "@phosphor-icons/react"
import { useMotion } from "../Edition"
import "./portrait.css"

const models = [
  ["Claude", "Claude Code"], ["GPT", "Codex"], ["Gemini", "Antigravity"],
]

function Face({ mood }: { mood: number }) {
  return <div className="scout-head">
    <img src="/heroes/art/portrait.webp" width="1024" height="1024" alt="" />
    <svg viewBox="0 0 512 512" className="scout-glass" aria-hidden>
      <defs>
        <pattern id="scout-matrix" width="5" height="5" patternUnits="userSpaceOnUse">
          <circle cx="2.5" cy="2.5" r="2.28" fill="#ddffff" />
        </pattern>
      </defs>
      <g className="scout-look">
        <g key={mood} className="scout-blink" fill="url(#scout-matrix)">
          {mood === 1 ? <path d="M189 278q8-43 31 0M296 278q14-43 31 0" fill="none" stroke="url(#scout-matrix)" strokeWidth="15" strokeLinecap="round"/> :
            <><rect x="186" y="239" width="31" height="58" rx="16" /><rect x="296" y="239" width="31" height="58" rx="16" /></>}
        </g>
        {mood === 2 ? <ellipse cx="256" cy="305" rx="11" ry="14" fill="url(#scout-matrix)"/> :
          <path d="M239 302q17 21 34 0" stroke="url(#scout-matrix)" strokeWidth="9" strokeLinecap="round" fill="none"/>}
      </g>
    </svg>
  </div>
}

export function Portrait() {
  const [current, set] = useState(0)
  const head = useRef<HTMLButtonElement>(null)
  const motion = useMotion()
  const [name,via] = models[current]
  const next = (current+1)%models.length

  function look(event?: PointerEvent<HTMLDivElement>) {
    const node = head.current
    if (!node || !motion || event?.pointerType==="touch") return
    const box = node.getBoundingClientRect()
    const x = event ? Math.tanh((event.clientX-box.left)/box.width-.5) : 0
    const y = event ? Math.tanh((event.clientY-box.top)/box.height-.5) : 0
    node.style.setProperty("--look-x", x*6+"%")
    node.style.setProperty("--look-y", y*2.8+"%")
    node.style.setProperty("--turn", x*7+"deg")
  }

  return <div className="scout-poster" data-face={current} onPointerMove={look} onPointerLeave={() => look()}>
    <div className="scout-lockup">
      <h1><span>Still</span>{" "}<span>Scout.</span></h1>
      <button className="scout-button" ref={head} onClick={()=>set(next)} aria-label={"Switch Scout to "+models[next][0]}>
        <Face mood={current} />
      </button>
    </div>
    <p className="hero-lede">I’m your agent. You can change my model between turns. Silicon Omni brings our conversation with me.</p>
    <div className="scout-byline">
      <span aria-live="polite"><span className="hero-arrive" key={name}>I’m using <strong>{name}</strong> through {via}.</span></span>
      <button onClick={()=>set(next)} data-js=""><ArrowsClockwise weight="bold" size={17} aria-hidden/> Change model</button>
    </div>
  </div>
}
