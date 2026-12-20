"use client"

import { useState, type CSSProperties } from "react"
import { CaretUp, CheckCircle } from "@phosphor-icons/react"
import { Mark } from "../../mark"
import { models, Title } from "./shared"
import "./console.css"

const cartridgeColors = ["#ff5816","#2552ce","#018168"]
const pixels = [
  "0000000110000000","0000001111000000","0000000110000000","0000000110000000",
  "0001111111111000","0011111111111100","0111000000001110","0110011001100110",
  "1110011001100111","1110000000000111","1110001001000111","0111000110001110",
  "0011111111111100","0000111111110000",
]

export function Console() {
  const [active, set] = useState(0)
  return <div className="rv-spread console-layout">
    <div className="rv-copy">
      <Title />
      <p className="hero-lede">Silicon Omni lets your agent switch between Claude Code, Codex and Antigravity in the same session.</p>
      <span className="console-hint" data-js=""><CaretUp weight="bold" aria-hidden />Press a cartridge to switch models.</span>
    </div>
    <div className="console-shell" style={{ "--signal": cartridgeColors[active] } as CSSProperties}>
      <header><Mark h={12}/> Silicon Omni <b>OM–01</b></header>
      <div className="console-bezel">
        <div className="console-lcd" role="status" aria-atomic="true">
          <svg viewBox="0 0 16 14" fill="currentColor" shapeRendering="crispEdges" aria-hidden>
            {pixels.map((row,y)=> <g key={y}>{Array.from(row,(pixel,x) => pixel === "1" &&
              <rect key={x} x={x} y={y} width="1" height="1"/> )}</g>)}
          </svg>
          <div key={active}><span>Scout</span><strong>{models[active].name}</strong><span>via {models[active].via}</span></div>
        </div>
      </div>
      <div className="console-grille" aria-hidden />
      <div className="console-rack" role="group" aria-label="Model cartridges">
        {models.map(({ name },i)=><button key={name} aria-pressed={i===active} style={{ "--plastic": cartridgeColors[i] } as CSSProperties}
          onClick={() => set(i)}>
          <span><b>0{i+1}</b>{i===active ? <CheckCircle weight="fill" aria-hidden /> : <CaretUp weight="bold" aria-hidden />}</span>
          <strong>{name}</strong><i />
        </button>)}
      </div>
      <div className="console-base" aria-hidden><i />Session 01 <span /> <i /></div>
    </div>
  </div>
}
