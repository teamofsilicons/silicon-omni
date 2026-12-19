"use client"

import { useState, type CSSProperties } from "react"
import { ArrowsClockwise } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import "./kites.css"

const flyers = [
  { name: "Claude", via: "Claude Code", x: 16, y: 22, angle: -21, ink: ["#ffaf39", "#ff6527", "#ee352b", "#a91e3d"] },
  { name: "GPT", via: "Codex", x: 70, y: 52, angle: 13, ink: ["#fefb69", "#ffcd18", "#ff8f05", "#ff5c13"] },
  { name: "Gemini", via: "Antigravity", x: 85, y: 16, angle: 18, ink: ["#7cebf0", "#47aaff", "#3266f1", "#2729b0"] },
]

function Kite({ i }: { i: number }) {
  const { ink } = flyers[i]
  return <svg viewBox="0 0 140 177" fill="none" aria-hidden>
    <g className="kite-tail">
      <path d="M70 173c-12 34 15 71-14 96s-18 47-22 60" stroke={ink[3]} strokeWidth="1.2" />
      {[[67,192,15],[68,221,-12],[67,253,30],[43,283,35],[34,312,-14]].map(([x,y,tilt], j) =>
        <path key={x+y} d="M-13 -7L0 -2L12 -7V7L0 2L-13 7Z" transform={"translate("+x+" "+y+") rotate("+tilt+") scale("+(1-j*.082)+")"} fill={ink[j%3+1]} />)}
    </g>
    <path d="M70 2L139 65L70 175L1 65Z" fill={ink[1]} />
    <path d="M70 2V54L1 65Z" fill={ink[0]} />
    <path d="M70 54V175L1 65Z" fill={ink[2]} />
    <path d="M70 54V175L139 65Z" fill={ink[3]} />
    <path d="M12 55L70 105L128 55L139 65L70 128L1 65Z" fill="#fff4ca" opacity=".86" />
    <path d="M70 2V175M1 65Q70 46 139 65" stroke="#783d28" opacity=".48" strokeWidth="1.6" />
    <path d="M70 2L139 65L70 175L1 65Z" fill="url(#kite-print)" />
    <circle cx="70" cy="55" r="3.5" fill="#fff5cc"/>
  </svg>
}

export function Kites() {
  const [active, select] = useState(0)
  const next = (active+1)%flyers.length
  const { name, via } = flyers[active]
  return <div className="kite-sky">
    <div className="kite-copy">
      <h1>Change models.<br /><em>Keep your agent.</em></h1>
      <p className="hero-lede">Silicon Omni carries the conversation from one model to the next, so your agent can pick up where you left off.</p>
      <div className="kite-demo">
        <span key={name} className="hero-arrive" aria-live="polite">Scout uses <b>{name}</b> via {via}</span>
        <Button size="sm" variant="secondary" data-js="" onClick={() => select(next)}><ArrowsClockwise size={16} aria-hidden />Switch model</Button>
      </div>
    </div>
    <div className="kite-world" role="group" aria-label="Choose a model for Scout">
      <img src="/heroes/art/meadow.webp" alt="" className="kite-fields" width={2520} height={520} />
      <svg className="kite-lines" aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">
        <defs><pattern id="kite-print" width="4" height="4" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1.3" fill="#fff" opacity=".18" />
        </pattern></defs>
        {["wide","mid","phone"].map(view => flyers.map((kite, i) => {
          const x = i === 1 && view !== "wide" ? (view === "phone" ? 65 : 75) : kite.x
          const y = i === 1 && view === "phone" ? 40 : kite.y
          return <path key={view + i} data-view={view} d={"M50 " + (view === "phone" ? 85 : 87) + "Q" + (.27*x+36.5)+" "+(y+43)+" "+x+" "+y}
            stroke={active===i?kite.ink[2]:"#879ca9"} strokeWidth={active===i?1.65:1} opacity={active===i?.95:.62} vectorEffect="non-scaling-stroke" />
        }))}
      </svg>
      <svg className="kite-birds" viewBox="0 0 260 131" fill="none" stroke="#296784" strokeWidth="3" strokeLinecap="round" aria-hidden>
        <path d="M24 36q16-6 23 5q5-15 23-13M171 69q11-7 20 4q0-9 15-15M89 100q20-10 27 4q1-14 15-21"/>
      </svg>
      {flyers.map(({name,via,x,y,angle},i)=><button key={name}
        className="kite-button" style={{"--x": x+"%","--y":y+"%","--tilt":angle+"deg","--lag":-2.3*i+"s"} as CSSProperties}
        aria-pressed={active===i} aria-label={name+" via "+via+(active===i?", switch to "+flyers[next].name:"")}
        onClick={()=>select(i===active?next:i)}>
        <Kite i={i} /><span>{name}</span>
      </button>)}
      <button className="kite-scout" onClick={()=>select(next)} aria-label={"Switch Scout to "+flyers[next].name}>
        <img draggable={false} alt="" src="/prints/scout.webp" width="432" height="432" />
      </button>
    </div>
  </div>
}
