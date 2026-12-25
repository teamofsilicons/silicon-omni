"use client"

import { useState } from "react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { categories } from "../../facts"
import { title } from "./patch"

const models = [["Opus", "#e2392c"], ["Astra", "#1f9fd0"], ["Neon", "#f0b400"]] as const

export function Recorder() {
  const [turns, setTurns] = useState([0, 0, 0, 1])
  const [dial, setDial] = useState(1)
  const used = new Set(turns).size
  return <div className="recorder">
    <ol aria-label="Turns on the tape">
      {turns.slice(-8).map((model, i) => {
        const turn = Math.max(0, turns.length - 8) + i + 1
        return <li key={turn} style={{ color: models[model][1] }}><b>{turn}</b><span>{models[model][0]}</span></li>
      })}
      {Array.from({ length: Math.max(0, 8 - turns.length) }, (_, i) => <li key={"blank" + i} aria-hidden className="blank" />)}
    </ol>
    <fieldset style={{ "--turn": `${(dial - 1) * 58}deg` } as React.CSSProperties}>
      <legend>Next turn runs on</legend>
      {models.map(([name], i) => <label key={name}><input type="radio" name="patchbay-model" checked={dial === i} onChange={() => setDial(i)} />{name}</label>)}
      <i className="knob" />
    </fieldset>
    <div>
      <Button variant="secondary" onClick={() => setTurns([...turns, dial])}><i className="rec" /> Take a turn</Button>
      <p aria-live="polite">{turns.length} turns, {used} {used === 1 ? "model" : "models"}, one conversation.</p>
    </div>
  </div>
}

export function Selector() {
  const [at, setAt] = useState(0)
  return <div className="worklist">
    <ol aria-live="polite" aria-label={categories[at].label + " list"}>
      {categories[at].models.slice(0, 5).map((address, i) => {
        const [, name, , effort] = address.split("/")
        return <li key={i}><b>{title(name)}</b><span>{effort}</span></li>
      })}
    </ol>
    <fieldset>
      <legend>Kind of work</legend>
      {categories.map(({ id, label }, i) => <label key={id}>
        <input type="radio" name="patchbay-work" checked={at === i} onChange={() => setAt(i)} /><i />{label}
      </label>)}
    </fieldset>
  </div>
}
