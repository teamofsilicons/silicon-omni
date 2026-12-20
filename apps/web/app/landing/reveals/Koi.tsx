"use client"

import { useState, type CSSProperties } from "react"
import { ArrowRight, ArrowsClockwise } from "@phosphor-icons/react"
import { models, Title } from "./shared"
import "./koi.css"

export function Koi() {
  const [turn, change] = useState(0)
  const current = models[turn % 2]
  const next = models[(turn + 1) % 2]
  const swap = () => change(n => n + 1)
  return <div className="rv-spread koi-spread">
    <div className="rv-copy">
      <Title />
      <p className="hero-lede">Switch models between turns. Silicon Omni brings the conversation along so your agent can pick up where you left off.</p>
      <div className="koi-choice">
        <span aria-live="polite"><img src="/prints/scout.webp" alt="" width="32" height="32" />
          Scout with <b style={{ color: turn % 2 ? "var(--blue)" : "#b64211" }}>{current.name}</b></span>
        <button className="rv-action" data-js="" onClick={swap}>Switch to {next.name} <ArrowRight weight="bold" aria-hidden /></button>
      </div>
    </div>
    <button className="koi-pool" onClick={swap} aria-label={"Pass the conversation to " + next.name}
      style={{ "--spin": turn * 180 + "deg", "--tint": current.ink } as CSSProperties}>
      <svg viewBox="0 0 600 600" fill="none" aria-hidden>
        <defs><radialGradient id="pool-edge">
          <stop stopColor="#ddf7ff"/><stop offset=".66" stopColor="#caeaff" stopOpacity=".63"/>
          <stop offset="1" stopColor="#eaffff" stopOpacity="0"/>
        </radialGradient></defs>
        <circle cx="300" cy="300" r="380" fill="url(#pool-edge)" />
        {[93,105,167,176,214,228,255,270,293,312].map((r, i) =>
          <circle key={r} cx={300 + i % 3 * 6} cy={300 - i % 3 * 3} r={r} opacity={.84 - i * .055}
            stroke={i%2 ? "#fff" : "#87bbe5"} strokeWidth={i%2 ? 2.5 : 1} strokeDasharray={i === 6 ? "1 6" : undefined} />)}
        {[[56,262],[505,71],[450,468],[242,174],[96,527],[546,305],[390,311]].map(([x,y],i)=>
          <g key={x} transform={"translate("+x+" "+y+") rotate("+(i*63)+")"} stroke="#94c7ef">
            <circle r="8" fill="#fff8"/><circle cx="2" cy="2" r="4" stroke="white" strokeWidth="2"/>
            <circle r="3.5" cx="-18" cy="3" fill="white"/>
          </g>)}
        {[[117,109],[139,87],[82,149],[551,401],[511,490],[378,535],[149,459],[296,56],[568,371]].map(([x,y],i)=>
          <path key={x} d="M0 0Q-15 -1 -19 -19L-12 -17L-13 -24Q4 -17 0 0" transform={"translate("+x+" "+y+") rotate("+(i*115)+")"}
            fill={i%2 ? "#ff895b" : "#ffbd63"} />)}
      </svg>
      <span className="koi-pair" aria-hidden>
        {["saffron", "indigo"].map(fish => <span key={fish}><img src={"/prints/" + fish + ".webp"} alt="" width="1208" height="768" /></span>)}
      </span>
      <span className="koi-drop" aria-hidden><ArrowsClockwise weight="bold" /></span>
    </button>
  </div>
}
