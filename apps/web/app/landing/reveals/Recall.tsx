"use client"

import { useState } from "react"
import { ArrowRight, ArrowCounterClockwise, PencilSimple } from "@phosphor-icons/react"
import { models, Title } from "./shared"
import "./recall.css"

const prompts = ["Let’s name the project", "What did we call the project?", "Use that name in a welcome message."]

export function Recall() {
  const [name, setName] = useState("Marigold")
  const [turn, set] = useState(0)
  const model = models[turn]
  const next = (turn + 1) % models.length
  const project = name.trim()
  return <div className="rv-spread recall-layout">
    <div className="rv-copy">
      <Title />
      <p className="hero-lede">Tell Scout the name of a project. Silicon Omni can pass that detail to the next model, so you only have to say it once.</p>
    </div>
    <form className="recall-chat" onSubmit={event => {
      event.preventDefault()
      if (project) set(next)
    }}>
      <div className="recall-you">
        {prompts[turn]}{" "}
        {turn === 0 && <label>
          <input type="text" maxLength={22} required size={10} value={name}
            aria-label="Project name" onFocus={e => e.target.select()} onChange={e => setName(e.currentTarget.value)} />
          <PencilSimple weight="bold" aria-hidden />
        </label>}
      </div>
      <div className="recall-scout">
        <img src="/prints/scout.webp" alt="" width="432" height="432"/>
        <div role="status" aria-atomic="true">
          <span>Scout with {model.name}</span>
          <div key={turn} className="hero-arrive">
            {turn===0 ? "Got it. I’ll use that name." : turn===1 ? <>We called it <strong>{project}</strong>.</> : <>Welcome to <strong>{project}</strong>!</>}
          </div>
        </div>
      </div>
      <div className="recall-action" data-js="">
        <button type="submit" className="rv-action" disabled={!project}>
          {next ? <>Switch to {models[next].name} <ArrowRight aria-hidden weight="bold" /></>
            : <><ArrowCounterClockwise aria-hidden weight="bold" /> Try another name</>}
        </button>
        <span>Local example · Turn {turn + 1} of 3</span>
      </div>
    </form>
  </div>
}
