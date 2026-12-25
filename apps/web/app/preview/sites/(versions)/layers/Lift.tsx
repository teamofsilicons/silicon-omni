"use client"

import { useEffect, useState } from "react"
import { useMotion } from "@/app/landing/Edition"
import { letter, silicon, Sprite } from "./pixels"

export const stops = [
  ["surface", "Your app"], ["door", "Door"], ["sessions", "Sessions"], ["routing", "Routing"],
  ["accounts", "Accounts"], ["harnesses", "Harnesses"], ["models", "Models"],
] as const

// The cabin is sticky, so it rides the shaft without a scroll handler.
export function Lift() {
  const [at, setAt] = useState<string>("surface")
  const [answered, setAnswered] = useState(false)
  const animate = useMotion()
  useEffect(() => {
    const seen = new IntersectionObserver(entries => {
      const entry = entries.find(({ isIntersecting }) => isIntersecting)
      if (!entry) return
      const id = entry.target.id.replace("layer-", "")
      setAt(id)
      if (id === "models") setAnswered(true)
      if (id === "surface") setAnswered(false)
    }, { rootMargin: "-50% 0px -49.9%" })
    for (const [id] of stops) seen.observe(document.getElementById("layer-" + id)!)
    return () => seen.disconnect()
  }, [])

  // A ride passes through every layer on the way. Any input of your own stops it.
  useEffect(() => {
    if (!animate) return
    let frame = 0
    const stop = () => cancelAnimationFrame(frame)
    function ride(e: MouseEvent) {
      const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#layer-"]')
      if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return
      e.preventDefault()
      stop()
      const target = document.querySelector<HTMLElement>(link.hash)!
      const from = window.scrollY, distance = target.getBoundingClientRect().top - 60
      const time = 500 + Math.abs(distance) * .36
      let start: number | undefined
      const step = (now: number) => {
        start ??= now
        const t = Math.min(1, (now - start) / time)
        window.scrollTo(0, from + distance * (t < .5 ? 2 * t * t : 1 - 2 * (1 - t) ** 2))
        if (t < 1) frame = requestAnimationFrame(step)
        else { target.tabIndex = -1; target.focus({ preventScroll: true }) }
      }
      frame = requestAnimationFrame(step)
    }
    document.addEventListener("click", ride)
    for (const type of ["wheel", "touchstart", "keydown"]) window.addEventListener(type, stop, { passive: true })
    return () => {
      stop()
      document.removeEventListener("click", ride)
      for (const type of ["wheel", "touchstart", "keydown"]) window.removeEventListener(type, stop)
    }
  }, [animate])
  return <div className="lift">
    <nav aria-label="Layers">
      <ol>{stops.map(([id, name]) => <li key={id}><a href={"#layer-" + id} aria-current={at === id ? "location" : undefined}>{name}</a></li>)}</ol>
    </nav>
    <div className="shaft" aria-hidden>
      <span className="returning"><i /></span>
      <div className="cabin" data-answered={answered || undefined}>
        <Sprite rows={letter} size={3} className="letter" /><Sprite rows={silicon} size={4} />
        <b>{answered ? "Answer" : "Request"}</b>
      </div>
    </div>
  </div>
}
