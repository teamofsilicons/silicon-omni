"use client"

import { useState } from "react"
import { ArrowCounterClockwise, ArrowRight } from "@phosphor-icons/react"
import "./tide.css"
import { Title } from "./shared"

const voyage = [
  "Scout starts with Claude on Work.",
  "Work hit its limit. Scout continues with Claude on Studio.",
  "Both Claude accounts hit their limits. Scout switches to GPT.",
]

function Sloop() {
  return <svg viewBox="0 0 234 202" aria-hidden>
    <path d="M-106 184Q43 183 199 176L126 190ZM-9 199L133 190L212 193Z" fill="#d7faff" opacity=".9"/>
    <path d="M107 15L192 158H25Z" fill="none" stroke="#201942" strokeWidth="2"/>
    <path d="M108 10V168" stroke="#201942" strokeWidth="4"/>
    <path d="M106 13L62 17L106 27Z" fill="#f44821"/>
    <path d="M103 29Q75 112 22 146L100 151Z" fill="#fc6323"/>
    <path d="M103 29Q94 84 100 151L44 146Q87 94 103 29Z" fill="#ffeaa0"/>
    <path d="M115 39Q174 94 189 142L116 152Z" fill="#fffce3"/>
    <path d="M115 39Q153 102 148 147L116 152Z" fill="#ffbb3e"/>
    <path d="M116 53L116 85L158 118L139 89Z" fill="#ef571c"/>
    <path d="M45 168V153H113L138 165Z" fill="#fbf4b2"/>
    <path d="M55 157H69V165H55ZM75 157H92V165H75Z" fill="#151a4a"/>
    <path d="M11 162Q135 169 218 151L181 183H33Z" fill="#1a2151"/>
    <path d="M14 165Q153 171 217 152L207 161L20 175Z" fill="#ff562a"/>
    <path d="M18 185Q143 176 208 180L194 184Z" fill="white"/>
  </svg>
}

export function Tide() {
  const [stage, set] = useState(0)
  const end = stage === 2
  return <div className="tide-scene" data-sky={stage}>
    <div className="tide-water" aria-hidden>
      {voyage.map((_,i) => <div className="tide-view" key={i} style={{ opacity: i <= stage ? 1 : 0 }}>
        <img src={"/heroes/art/tide-" + i + ".webp"} alt="" width="2280" height="1200"/>
      </div>)}
      <div className="tide-boat"><Sloop /></div>
    </div>
    <div className="tide-copy">
      <Title />
      <p className="hero-lede">When an account runs out, Silicon Omni can try another account, then a backup model you chose.</p>
      <button className="rv-action" data-js="" onClick={() => set((stage + 1) % voyage.length)}>
        {end ? <><ArrowCounterClockwise aria-hidden /> Replay</> : <>Simulate a limit <ArrowRight weight="bold" aria-hidden /></>}
      </button>
      <div role="status" className="tide-status"><span key={stage}>{voyage[stage]}</span></div>
    </div>
  </div>
}
