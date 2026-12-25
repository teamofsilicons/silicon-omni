"use client"

import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useMotion } from "@/app/landing/Edition"
import { output } from "./outputs"

const session = ["about", "accounts", "route code", "session", "harnesses", "enterprise", "power"]
const suggestions = ["help", "route design", "route research", "accounts", "docs", "start", "clear"]

export function Terminal() {
  const [ran, setRan] = useState(session.map((command, id) => ({ id, command })))
  const [text, setText] = useState("")
  const recall = useRef(0), typing = useRef(0), count = useRef(session.length)
  const root = useRef<HTMLDivElement>(null), form = useRef<HTMLFormElement>(null)
  const animate = useMotion()

  // The page header sits on top of the terminal, so it goes dark with it.
  useEffect(() => {
    const header = new IntersectionObserver(([entry]) => root.current?.toggleAttribute("data-under-header", entry.isIntersecting), { rootMargin: "0px 0px -99% 0px" })
    header.observe(root.current!.parentElement!)
    return () => { header.disconnect(); clearInterval(typing.current) }
  }, [])
  useEffect(() => {
    if (count.current > session.length) form.current?.scrollIntoView({ block: "end" })
  }, [ran])

  function run(command: string) {
    clearInterval(typing.current)
    typing.current = 0
    setText("")
    recall.current = 0
    if (!command.trim()) return
    const id = count.current++
    setRan(ran => command.trim() === "clear" ? [] : [...ran, { id, command }])
  }
  function suggest(command: string) {
    if (typing.current) return
    if (!animate) return run(command)
    let length = 0
    typing.current = window.setInterval(() => {
      if (length === command.length) return run(command)
      setText(command.slice(0, ++length))
    }, 34)
  }
  function older(event: KeyboardEvent) {
    const step = event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0
    if (!step) return
    event.preventDefault()
    recall.current = Math.max(0, Math.min(ran.length, recall.current + step))
    setText(recall.current ? ran.at(-recall.current)!.command : "")
  }

  return <div ref={root} className="screen">
    <div role="log" aria-label="Terminal">
      {ran.map(({ id, command }) => <article key={id}>
        <p className="line"><span aria-hidden>~ %</span> {command}</p>
        <div className="output">{output(command)}</div>
      </article>)}
    </div>
    <form ref={form} onSubmit={event => { event.preventDefault(); run(text) }}>
      <label className="line"><span aria-hidden>~ %</span>
        <input value={text} onChange={event => setText(event.target.value)} onKeyDown={older} aria-label="Type a command" placeholder="type help, or choose one below" autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} />
      </label>
      <p className="suggestions">{suggestions.map(command => <button key={command} type="button" onClick={() => suggest(command)}>{command}</button>)}</p>
    </form>
  </div>
}
