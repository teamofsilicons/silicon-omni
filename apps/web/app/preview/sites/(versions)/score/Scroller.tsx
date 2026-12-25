"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useMotion } from "@/app/landing/Edition"
import { unit } from "@/app/landing/motion"

// Scrolling down moves the music left past a fixed line. Without motion, or on
// a narrow screen, the same strip is scrolled by hand.
export function Scroller({ children, marks, pace = .8 }: { children: ReactNode; marks: ReactNode; pace?: number }) {
  const root = useRef<HTMLDivElement>(null)
  const animate = useMotion()
  useEffect(() => {
    if (!animate) return
    const stage = root.current!, pane = stage.firstElementChild as HTMLElement, strip = stage.querySelector<HTMLElement>(".strip")!
    const bars = [...stage.querySelectorAll<HTMLElement>(".bar")]
    const players = [...stage.querySelectorAll<HTMLElement>(".players li")]
    const wide = matchMedia("(min-width: 900px) and (min-height: 620px)")
    const controller = new AbortController(), { signal } = controller
    let travel = 0, frame = 0, top = 0
    const line = () => strip.clientWidth * .34
    const topOf = (bar: HTMLElement) => stage.getBoundingClientRect().top + scrollY - top + unit((bar.offsetLeft - line() + 40) / travel) * travel * pace

    function paint() {
      frame = 0
      if (!wide.matches) return
      const gone = unit((top - stage.getBoundingClientRect().top) / (travel * pace))
      strip.scrollLeft = gone * travel
      const x = strip.scrollLeft + line()
      const now = bars.findLast(bar => bar.offsetLeft <= x) ?? bars[0]
      const part = (x - now.offsetLeft) / now.offsetWidth
      for (const bar of bars) bar.toggleAttribute("data-now", bar === now)
      for (const mark of stage.querySelectorAll(".marks a")) {
        if (mark.getAttribute("href") === "#" + now.id) mark.setAttribute("aria-current", "true")
        else mark.removeAttribute("aria-current")
      }
      const plays: number[][] = JSON.parse(now.dataset.plays!)
      players.forEach((player, i) => player.toggleAttribute("data-on", plays.some(([stave, from, to]) => stave === i && part >= from && part < to)))
    }
    function measure() {
      stage.toggleAttribute("data-pinned", wide.matches)
      travel = strip.scrollWidth - strip.clientWidth
      top = parseFloat(getComputedStyle(pane).top) || 0
      stage.style.height = wide.matches ? travel * pace + pane.offsetHeight + "px" : ""
      paint()
    }
    const schedule = () => { frame ||= requestAnimationFrame(paint) }
    measure()
    addEventListener("scroll", schedule, { passive: true, signal })
    addEventListener("resize", measure, { signal })
    stage.addEventListener("click", event => {
      const mark = (event.target as Element).closest<HTMLAnchorElement>(".marks a")
      if (!mark || !wide.matches || event.metaKey || event.ctrlKey) return
      event.preventDefault()
      scrollTo({ top: topOf(stage.querySelector(mark.hash)!), behavior: "smooth" })
    }, { signal })
    // Tabbing to a link brings its bar to the line.
    stage.addEventListener("focusin", event => {
      const bar = (event.target as Element).closest<HTMLElement>(".bar")
      if (bar && wide.matches && !bar.hasAttribute("data-now")) scrollTo({ top: topOf(bar) + 80 })
    }, { signal })
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
      stage.removeAttribute("data-pinned")
      stage.style.height = ""
      for (const el of [...bars, ...players]) { el.removeAttribute("data-now"); el.removeAttribute("data-on") }
    }
  }, [animate, pace])
  return <div ref={root} className="stage"><div className="frame">
    {marks}
    <div className="strip" tabIndex={0} role="region" aria-label="The score, bar by bar">{children}</div>
    <span className="veil" aria-hidden /><span className="line" aria-hidden />
  </div></div>
}
