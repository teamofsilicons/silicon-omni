"use client"

import { useState } from "react"
import { Headland, Moonrise } from "./ForkArt"
import { reveal } from "./reveal"
import "./fork.css"

const paths = [
  { name: "To the lighthouse", Art: Headland, ending: "“By morning, the keeper had set a second place at the table.”" },
  { name: "After the moon", Art: Moonrise, ending: "“When the sun came up, the boat had a pocket full of stars.”" },
]

export function Fork() {
  const [selected, choose] = useState<number | null>(null)
  return <div className="fork">
    <p className="fork-prompt">Our agent, Scout, has written the first line of a story.</p>
    <h2>“A little boat slipped out of the harbour.”</h2>
    <div className="story-tree">
      <svg viewBox="0 0 600 70" fill="none" aria-hidden className="fork-lines" preserveAspectRatio="none">
        {[0,1].map(i => <path key={i} d="M300 4C300 45 150 8 150 68" pathLength="1"
          transform={i ? "translate(600) scale(-1 1)" : ""} data-lit={i === selected} />)}
        <circle cx="300" cy="4" r="3" fill="#3460f0" />
      </svg>
      <div className="fork-choices" role="group" aria-label="Choose an ending">
        {paths.map(({ Art, name }, i) =>
          <button key={name} aria-pressed={i === selected} className="fork-path"
            aria-controls="story-ending" onClick={() => { choose(i === selected ? null : i); reveal("story-ending") }}>
            <Art /><span>{name}</span>
          </button>)}
      </div>
    </div>
    <div id="story-ending" className="fork-payoff" aria-live="polite">
      {selected === null ? <p data-js="" key="choose">Where should the boat go?</p> :
        <p key={selected} className="show-copy">{paths[selected].ending}</p>}
    </div>
    <p className="fork-explain">With Silicon Omni, we can follow both paths. Fork the conversation and let Scout try a different model for each ending.</p>
    <noscript>{paths.map(p => <p key={p.name}>{p.ending}</p>)}</noscript>
  </div>
}
