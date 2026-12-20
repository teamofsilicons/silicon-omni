"use client"

import { useState, type CSSProperties } from "react"
import { ArrowRight } from "@phosphor-icons/react"
import { models, Title } from "./shared"
import "./orbit.css"

function Stars() {
  // Keep the same sky as the model changes.
  return <svg className="orbit-stars" viewBox="0 0 1200 680" preserveAspectRatio="xMidYMid slice" aria-hidden>
    {Array.from({length: 9}, (_,i) => <g key={i} opacity={.2 + i * .085}>
      {Array.from({length: 59}, (_,j) => {
        const n = i*59 + j
        return <circle key={j} cx={n*137%1193} cy={n*n*103%683} r={n%4 * .27 + .24} fill={n%3 ? "#f3f7ff" : "#7bbefd"} />
      })}
    </g>)}
    {[[368,133],[786,67],[1180,340],[98,289],[636,570],[357,515],[873,213],[765,463],[1059,578]].map(([x,y],i)=>
      <path key={x} transform={"translate("+x+" "+y+") scale("+ (i%3 + 1)*.42 +")"} d="M0 -11Q0 0 8 0Q0 0 0 11Q0 0 -8 0Q0 0 0 -11" fill="#fff6d1"/>)}
  </svg>
}

export function Orbit() {
  const [active,set] = useState(0)
  const next = (active + 1) % 3
  return <div className="orbit-field">
    <Stars />
    <div className="orbit-track">
      <svg viewBox="0 0 1200 680" fill="none" preserveAspectRatio="none" aria-hidden>
        {[0,1,2].map(i=><ellipse key={i} cx="600" cy="340" rx={522+i*56} ry={255+i*50}
          transform="rotate(-10 600 340)" stroke="#a2b7f5" opacity={.48-i*.12} strokeWidth="1" strokeDasharray={i===1 ? "2 6" : undefined}/>)}
      </svg>
      {models.map(({name},i) => <button key={name} className="orbit-planet" data-planet={i} data-spot={(3+i-active)%3}
        aria-pressed={active === i} aria-label={active===i ? name+" selected. Switch to "+models[next].name : "Switch to "+name}
        onClick={()=>set(active === i ? next : i)} style={{"--tilt":[23,-21,31][i]+"deg"} as CSSProperties}>
        <img alt="" src={"/heroes/art/orbit-"+i+".webp"} width="800" height="800" />
        <span>{name}</span>
      </button>)}
    </div>
    <div className="orbit-copy">
      <Title />
      <p className="hero-lede">Models come and go. Silicon Omni keeps your agent and its conversation in one place.</p>
      <button className="rv-action" data-js="" onClick={()=>set(next)}>Switch to {models[next].name} <ArrowRight aria-hidden weight="bold" /></button>
    </div>
  </div>
}
