"use client"

import { useEffect, useRef, useState } from "react"
import { clock } from "./time"

// Reads the time at the middle of the screen. It holds still beside an entry and runs through the hours between two.
export function Clock() {
  const root = useRef<HTMLDivElement>(null)
  const [now, setNow] = useState({ minute: 420, who: "Claude Max", model: "Opus", account: "max" })
  useEffect(() => {
    const events = [...root.current!.closest(".hours")!.querySelectorAll<HTMLElement>("[data-minute]")]
    let frame = 0
    function read() {
      frame = 0
      const line = window.innerHeight * .46
      const at = Math.max(0, events.findLastIndex(event => event.getBoundingClientRect().top <= line))
      const event = events[at], next = events[at + 1]
      const start = Number(event.dataset.minute)
      const from = event.querySelector(".entry")!.getBoundingClientRect().bottom, to = next?.getBoundingClientRect().top
      const passed = to > from ? Math.min(1, Math.max(0, (line - from) / (to - from))) : 0
      const minute = next ? Math.round(start + passed * (Number(next.dataset.minute) - start)) : start
      const { who, model, account } = event.dataset
      setNow(old => old.minute === minute && old.who === who ? old : { minute, who: who!, model: model!, account: account! })
    }
    const schedule = () => { frame ||= requestAnimationFrame(read) }
    read()
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => {
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      cancelAnimationFrame(frame)
    }
  }, [])
  // Everything it says is already in the entries.
  return <div className="clock-track" aria-hidden ref={root}>
    <div className="clock" data-night={now.minute >= 1125 || undefined}>
      <b>{clock(now.minute)}</b>
      <span data-account={now.account}><i /><span>{now.who}<small>{now.model}</small></span></span>
    </div>
  </div>
}
