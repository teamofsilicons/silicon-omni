"use client"

import { useRef, useState, type CSSProperties, type PointerEvent } from "react"
import { ArrowDown, ArrowUp, ArrowUpRight } from "@phosphor-icons/react"
import { plugins } from "../product"
import "./reel.css"

const tools = [
  ...plugins.map(plugin => ({ name: plugin.name, link: "/plugins/" + plugin.id })),
  { name: "Any plugin", link: "/plugins" },
]
const uses = [
  "With Claude Code, Scout can read a codebase and make edits with the Claude account we connect.",
  "With Codex, Scout can run tests using our ChatGPT subscription, even when Scout works on a server.",
  "With Antigravity, Scout can work with Gemini through a Google account we’ve connected.",
  "With OpenCode, Scout can work with a provider we’ve chosen, including Ollama on our own machine.",
  "With Pi, Scout has tools to read, write and edit files and run shell commands.",
  "If we build our own harness, we can give Scout those tools by writing a plugin for Omni.",
]
const wrap = (n: number) => (n % tools.length + tools.length) % tools.length

export function Reel() {
  const [current, select] = useState(0)
  const start = useRef<{ y: number; first: number; moved: boolean } | null>(null)
  const surface = useRef<HTMLDivElement>(null)
  function move(e: PointerEvent<HTMLDivElement>) {
    const drag = start.current
    if (!drag || !e.isPrimary) return
    const distance = drag.y - e.clientY
    if (Math.abs(distance) > 7 && !drag.moved) {
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.moved = true
    }
    if (drag.moved) {
      const step = e.currentTarget.clientHeight / 5
      select(wrap(drag.first + Math.round(distance / step)))
    }
  }
  function turn(increment: number) {
    select(value => wrap(value + increment))
  }
  return <div className="reel">
    <div className="reel-stage">
      <h2>Scout uses</h2>
      <div className="reel-type" ref={surface} role="group" aria-label="Choose a harness"
        onPointerDown={e => {
          if (e.isPrimary && !e.button) start.current = { y: e.clientY, first: current, moved: false }
        }}
        onPointerMove={move}
        onPointerCancel={() => { start.current = null }}
        onPointerUp={() => { start.current = null }}
        onKeyDown={e => {
          if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return
          e.preventDefault()
          const next = e.key === "Home" ? 0 : e.key === "End" ? tools.length - 1 : wrap(current + (e.key === "ArrowUp" ? -1 : 1))
          select(next)
          surface.current?.focus({ preventScroll: true })
        }} tabIndex={0}>
        {tools.map(({name, link}, i) => {
          const place = wrap(i - current + 3) - 3
          const distance = Math.abs(place)
          return <a key={name} href={link} draggable={false} tabIndex={distance ? -1 : 0}
            aria-hidden={distance === 3} aria-current={!distance ? "true" : undefined}
            aria-label={distance ? "Show " + name : name + " in the marketplace"}
            style={{ "--row": place, "--away": distance } as CSSProperties}
            onClick={e => {
              if (distance) {
                e.preventDefault()
                select(i)
                surface.current?.focus({ preventScroll: true })
              }
            }}>
            {name}{!distance && <ArrowUpRight weight="bold" aria-hidden />}
          </a>
        })}
      </div>
      <div data-js="" className="reel-step">
        <button aria-label="Previous harness" onClick={() => turn(-1)}><ArrowUp aria-hidden /></button>
        <button aria-label="Next harness" onClick={() => turn(1)}><ArrowDown aria-hidden /></button>
      </div>
    </div>
    <div className="reel-text" aria-live="polite" aria-atomic="true">
      <p>A harness gives our agent tools. Silicon Omni lets us choose which one Scout uses. <span className="show-copy" key={current}>{uses[current]}</span></p>
      {current === tools.length - 1 && <a className="read-on" href="/power-users#create">Connect your harness <ArrowUpRight aria-hidden /></a>}
    </div>
  </div>
}
