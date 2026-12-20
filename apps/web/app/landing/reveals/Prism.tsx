"use client"

import { useState, type CSSProperties } from "react"
import { ArrowUpRight } from "@phosphor-icons/react"
import { models, Title } from "./shared"
import "./prism.css"

const spectrum = ["#ff7848", "#64e8bb", "#6e9dff"]

function Glass({ active }: { active: number }) {
  return <svg viewBox="0 0 1000 350" aria-hidden fill="none">
    <defs>
      <linearGradient id="glass-front" x1="0" y1="0" x2=".79" y2=".94">
        <stop stopColor="#daf8ff" stopOpacity=".95"/><stop offset=".34" stopColor="#9bbeeb" stopOpacity=".38" />
        <stop offset=".57" stopColor="#090a12" stopOpacity=".13"/><stop offset=".82" stopColor="#7680bb" stopOpacity=".23"/>
        <stop offset="1" stopColor="#abb8ef" stopOpacity=".62"/>
      </linearGradient>
      <linearGradient id="glass-edge" x2=".15" y2="1">
        <stop stopColor="#e8eaff"/><stop offset=".26" stopColor="#596483"/><stop offset=".67" stopColor="#172046"/>
        <stop offset="1" stopColor="#e6fbff"/>
      </linearGradient>
      <radialGradient id="glass-light">
        <stop stopColor="white"/><stop offset=".15" stopColor="#ccf7ff" stopOpacity=".64"/>
        <stop offset="1" stopColor="#c7ebff" stopOpacity="0" />
      </radialGradient>
    </defs>
    <g className="prism-light">
      <path d="M-1400 201L325 182" stroke="#99cdff" strokeWidth="10" opacity=".65" className="ray-glow"/>
      <path d="M-1400 201L325 182" stroke="#fff" strokeWidth="2.7" />
      {[...spectrum].reverse().map((color,i) =>
        <g key={color} opacity=".24" stroke={color}>
          <path d={"M326 182L"+(420+i*15)+" 227L"+(618-i*32)+" 318"} />
        </g>)}
    </g>
    <g strokeLinejoin="round">
      <path d="M265 284L431 26L472 18L630 290L588 316Z" stroke="#d8faff" strokeWidth="1.5" fill="url(#glass-front)" />
      <path d="M265 284L308 268L630 290L588 316Z" fill="url(#glass-edge)" opacity=".62" stroke="white" />
      <path d="M319 181L472 18L308 268L265 284Z" fill="#a9c2e9" opacity=".25"/>
      <path d="M431 26L472 18L630 290L588 316Z" fill="url(#glass-edge)" stroke="#ecedff" strokeWidth="1.5" />
      <path d="M431 26L588 316L265 284Z" fill="url(#glass-front)" stroke="#c5ebff" strokeWidth="2.2" />
      <path d="M430 31L581 311L272 282Z" stroke="#e3fcff" opacity=".72"/>
      <path d="M469 22L622 287L592 303L436 29Z" stroke="#e3edff" opacity=".72"/>
      <path d="M265 284L326 182L573 303Z" fill="url(#glass-front)" opacity=".5"/>
      <path d="M429 30L433 54L571 287Z" fill="#d0e6ff" opacity=".65"/>
      <path d="M271 284L326 182L314 219Z" fill="white" opacity=".72"/>
      <path d="M428 28L438 30L470 19Z" fill="white"/>
    </g>
    <g className="prism-light" style={{ mixBlendMode: "screen" }}>
      {spectrum.map((color, i) => {
        const y = 140 + i*32
        const target = 61 + i*115
        const x = 491 + 17*i
        return <g key={color} className="prism-ray" data-lit={active === i} opacity={active === i ? 1 : .52}>
          <path d={"M326 182L"+x+" "+y+"L846 "+target} stroke={color} strokeWidth={active===i ? 26 : 13} className="ray-glow"/>
          {Array.from({length: 12}, (_,j) => <path key={j} d={"M326 182L"+(x + j*.8)+" "+(y+j*1.42-7)+"L846 "+(target+j*.7-4)}
            stroke={j === 5 && active === i ? "white" : color} opacity={j%3 === 0 ? .42 : .9} strokeWidth={j === 5 ? 1.7 : .85} />)}
          <circle cx={x} cy={y} r="19" fill="url(#glass-light)" />
          <circle cx="846" cy={target} r="4" fill={color} />
        </g>
      })}
      <circle cx="326" cy="182" r="52" fill="url(#glass-light)" />
      <circle cx="431" cy="26" r="18" fill="url(#glass-light)" />
    </g>
  </svg>
}

export function Prism() {
  const [active, select] = useState(0)
  return <div className="prism-scene rv-inline">
    <Title />
    <p className="hero-lede">Pick a model for Scout’s next turn. Silicon Omni connects it to the same conversation.</p>
    <div className="prism-art" role="group" aria-label="Choose a model for Scout">
      <Glass active={active} />
      {models.map(({ name }, i) =>
        <button key={name} style={{ top: (61+i*115)/3.5+"%", "--beam": spectrum[i] } as CSSProperties}
          aria-pressed={i===active} onClick={() => select(i)}>{name}<ArrowUpRight weight="bold" aria-hidden /></button>)}
    </div>
    <div className="prism-status" role="status" aria-atomic="true">
      Scout uses <span style={{ color: spectrum[active] }}>{models[active].name}</span> via {models[active].via}
    </div>
  </div>
}
