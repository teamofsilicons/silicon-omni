"use client"

import { memo, useEffect, useRef, useState } from "react"
import { ArrowRight, Pause, Play } from "@phosphor-icons/react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Copy } from "@/app/landing/Copy"
import { useMotion } from "@/app/landing/Edition"
import { Mark } from "@/app/mark"
import { line, lines, steps, tabs, type Row } from "./schedule"

const drum = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

// React draws the first text. After that the flaps are turned by hand, a few letters at a time.
const Flaps = memo(function Flaps({ text, animate }: { text: string; animate: boolean }) {
  const [first] = useState(text)
  const root = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const cells = [...root.current!.querySelectorAll("i")]
    const turning = cells.flatMap((cell, i) => cell.textContent === text[i] ? [] : [{ cell, to: text[i], ends: 3 + (i % 25) / 3 + (i * 7) % 4 }])
    const land = ({ cell, to }: typeof turning[number]) => { cell.textContent = to; cell.removeAttribute("data-turning") }
    if (!animate) return turning.forEach(land)
    let tick = 0
    const timer = setInterval(() => {
      tick++
      turning.forEach((flap, i) => {
        if (tick < flap.ends) {
          flap.cell.textContent = drum[(tick * 5 + i * 11) % drum.length]
          flap.cell.toggleAttribute("data-turning", tick % 2 === 1)
        } else if (tick < flap.ends + 1) land(flap)
      })
      if (tick > 16) clearInterval(timer)
    }, 46)
    return () => { clearInterval(timer); turning.forEach(land) }
  }, [text, animate])
  return <span ref={root} className="flaps" aria-hidden>
    {[0, 25].map(from => <span key={from}>{[...first.slice(from, from + 25)].map((letter, i) => <i key={i}>{letter}</i>)}</span>)}
  </span>
})

function Pass({ row, columns, cells = row.cells }: { row: Row; columns: [string, number][]; cells?: string[] }) {
  return <article className="pass" id={"pass-" + row.id}>
    <div>
      <p className="carrier"><Mark h={12} ramp /> Boarding pass</p>
      <h3>{row.title}</h3>
      <p>{row.body}</p>
      <dl aria-live="off">{columns.map(([name], i) => <div key={name}><dt>{name}</dt><dd>{cells[i]}</dd></div>)}</dl>
    </div>
    <div className="stub">
      {row.code && <div className="cut"><code id={"departures-" + row.id} tabIndex={-1}>{row.code}</code><Copy text={row.code} name="Copy the command" target={"departures-" + row.id} /></div>}
      <ButtonLink href={row.link[1]}>{row.link[0]} <ArrowRight aria-hidden size={15} /></ButtonLink>
      <span className="bars" aria-hidden>{[...line(columns, row.cells)].map((letter, i) => <i key={i} style={{ flexGrow: letter.charCodeAt(0) % 4 + 1 }} />)}</span>
    </div>
  </article>
}

export function Board() {
  const animate = useMotion()
  const [live, setLive] = useState(false)
  const [at, setAt] = useState(0)
  const [picked, setPicked] = useState("review")
  const [step, setStep] = useState(0)
  const [paused, setPaused] = useState(false)
  const [clock, setClock] = useState("--:--")
  const board = useRef<HTMLDivElement>(null)
  const tab = tabs[at]
  const shown = (row: Row) => at ? row : { ...row, ...steps[step][row.id] }

  useEffect(() => {
    setLive(true)
    const tell = () => setClock(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }))
    tell()
    const timer = setInterval(tell, 5000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!animate || paused || at) return
    let timer = 0
    const seen = new IntersectionObserver(([entry]) => {
      clearInterval(timer)
      if (entry.isIntersecting) timer = window.setInterval(() => setStep(now => (now + 1) % steps.length), 3800)
    }, { threshold: .4 })
    seen.observe(board.current!)
    return () => { seen.disconnect(); clearInterval(timer) }
  }, [animate, paused, at])

  function open(next: number) {
    setAt(next)
    setPicked(tabs[next].rows[next ? 0 : 1].id)
  }
  function arrows(e: React.KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!by) return
    e.preventDefault()
    const next = (at + by + tabs.length) % tabs.length
    open(next)
    document.getElementById("departures-tab-" + tabs[next].id)!.focus()
  }

  return <>
    <div className="board" ref={board}>
      <div className="top">
        <div role={live ? "tablist" : undefined} aria-label="Departures" className="tabs" onKeyDown={live ? arrows : undefined}>
          {tabs.map(({ id, name }, i) => <a key={id} id={"departures-tab-" + id} href={"#gate-" + id} role={live ? "tab" : undefined}
            aria-selected={live ? at === i : undefined} aria-controls={live ? "departures-rows" : undefined} tabIndex={live && at !== i ? -1 : undefined}
            onClick={e => { e.preventDefault(); open(i) }} data-on={at === i || undefined}
            onKeyDown={e => { if (e.key === " ") { e.preventDefault(); open(i) } }}>{name}</a>)}
        </div>
        <button type="button" onClick={() => setPaused(!paused)} hidden={!animate || at > 0}>
          {paused ? <Play aria-hidden weight="fill" size={13} /> : <Pause aria-hidden weight="fill" size={13} />}{paused ? "Resume" : "Pause"}
        </button>
        <time aria-hidden>{clock}</time>
      </div>
      <div id="departures-rows" role={live ? "tabpanel" : undefined} aria-labelledby={live ? "departures-tab-" + tab.id : undefined}>
        <div className="columns" aria-hidden>{tab.columns.map(([name, width], i) => <span key={name + i} style={{ "--w": width } as React.CSSProperties}>{name}</span>)}</div>
        <ul>{Array.from({ length: lines }, (_, i) => {
          const row = tab.rows[i]
          const now = row && shown(row)
          const flaps = <Flaps text={line(tab.columns, now?.cells ?? [])} animate={animate} />
          return <li key={i} data-tone={now?.tone} data-status={at ? undefined : ""}>{row
            ? <a href={"#pass-" + row.id} aria-label={now.cells.join(", ")} aria-current={live && picked === row.id ? "true" : undefined}
              onClick={e => { e.preventDefault(); setPicked(row.id) }}>{flaps}</a>
            : <span>{flaps}</span>}</li>
        })}</ul>
      </div>
    </div>
    <div className="passes" aria-live="polite">
      {live ? tab.rows.filter(({ id }) => id === picked).map(row => <Pass key={row.id} row={row} columns={tab.columns} cells={shown(row).cells} />)
        : tabs.map(({ id, name, rows, columns }) => <section key={id} id={"gate-" + id}><h3>{name}</h3>
          {rows.map(row => <Pass key={row.id} row={row} columns={columns} />)}</section>)}
    </div>
  </>
}
