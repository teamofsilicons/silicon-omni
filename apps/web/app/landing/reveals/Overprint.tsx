"use client"

import { useState, type CSSProperties } from "react"
import { ArrowsOutLineHorizontal, ArrowsInLineHorizontal } from "@phosphor-icons/react"
import { sample } from "@/lib/ramp"
import { models, Title } from "./shared"
import "./overprint.css"

export function Overprint() {
  const [spread, separate] = useState(false)
  const [index, choose] = useState(0)
  return <div className="overprint-page" data-split={spread}>
    <Title />
    <div className="overprint-strip" role="group" aria-label="Choose a model for Scout">
      {["Scout", ...models.map(item => item.name)].map((name,i) =>
        <button key={name} style={{ "--offset": i - 1.5, "--paint": sample(i/3), "--angle": 15 + i * 27 + "deg" } as CSSProperties}
          onClick={() => i ? choose(i-1) : separate(!spread)} aria-pressed={i ? index === i-1 : spread}
          aria-label={i ? "Use " + name : "Separate the inks"}>
          <i aria-hidden /><span>{name}</span>
        </button>)}
    </div>
    <div className="overprint-info">
      <p className="hero-lede">Connect your models to Silicon Omni. Choose which one powers Scout’s next turn.</p>
      <div role="status" className="overprint-active"><span>Now with Scout</span><strong key={index}>{models[index].name} via {models[index].via}</strong></div>
      <button className="overprint-switch" data-js="" onClick={() => separate(!spread)}>
        {spread ? <><ArrowsInLineHorizontal aria-hidden/> Overlay inks</> : <><ArrowsOutLineHorizontal aria-hidden/> Separate inks</>}
      </button>
    </div>
  </div>
}
