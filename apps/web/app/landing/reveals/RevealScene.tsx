"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useMotion } from "../Edition"
import type { Reveal } from "./index"
import "../heroes/core.css"
import "./reveal.css"

// Each artwork interprets the same distance from the top of the reading area.
// Render the settled composition for readers without animation or JavaScript.
export function RevealScene({ id, children }: { id: Reveal; children: ReactNode }) {
  const scene = useRef<HTMLElement>(null)
  const animate = useMotion()
  useEffect(() => {
    const el = scene.current
    const frame = el?.closest<HTMLElement>(".reading-window")
    if (!animate || !el || !frame) return
    let tick = 0
    let last = -1
    const paint = () => {
      tick = 0
      const t = Math.max(0, Math.min(1, (el.getBoundingClientRect().top / frame.clientHeight - .16) / .82))
      if (t === last) return
      last = t
      el.style.setProperty("--fold", (t * t * (3 - 2 * t)).toFixed(4))
    }
    const queue = () => { if (!tick) tick = requestAnimationFrame(paint) }
    const observer = new ResizeObserver(queue)
    observer.observe(frame)
    const opening = frame.querySelector(".opening, .passage-text")
    if (opening) observer.observe(opening)
    frame.addEventListener("scroll", queue, { passive: true })
    paint()
    return () => {
      frame.removeEventListener("scroll", queue)
      cancelAnimationFrame(tick)
      observer.disconnect()
      el.style.removeProperty("--fold")
    }
  }, [animate])

  return <section id="hero" ref={scene} className="omni-hero reveal" data-hero={id} tabIndex={-1} aria-label="Silicon Omni">
    {children}
  </section>
}
