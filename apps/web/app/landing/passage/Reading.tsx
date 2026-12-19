"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useMotion } from "../Edition"

const unit = (x: number) => Math.min(1, Math.max(0, x))

export function Reading({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const animate = useMotion()

  useEffect(() => {
    if (!animate || !root.current) return
    const area = root.current
    const viewport = area.closest<HTMLElement>(".reading-window")
    const scrollY = () => viewport?.scrollTop ?? window.scrollY
    const container = viewport ?? window
    const words = Array.from(area.querySelectorAll<HTMLElement>("[data-ink]"))
    const essay = area.querySelector<HTMLElement>(".passage-text, .opening")
    const track = area.querySelector<HTMLElement>(".passage-reveal")
    const stage = area.querySelector<HTMLElement>(".passage-stage")
    if (!essay) return
    const rings = Array.from(stage?.querySelectorAll<HTMLElement>(".passage-rings i") ?? [])
    let frame = 0
    let height = 0
    let top = 0
    let extent = 0
    let start = 0
    let steps: number[] = []
    let last = -1
    let size = 0

    // Read positions once after the font or viewport changes. Native scrolling is
    // never captured and only the handful of words on the reading line repaint.
    const measure = () => {
      height = viewport?.clientHeight ?? window.innerHeight
      const bounds = essay.getBoundingClientRect()
      start = bounds.top + scrollY()
      if (track && stage) {
        top = track.getBoundingClientRect().top + scrollY()
        extent = Math.max(1, track.offsetHeight - stage.offsetHeight)
        size = Math.hypot(window.innerWidth, stage.offsetHeight) / 300
      }
      steps = words.map(w => {
        const box = w.getBoundingClientRect()
        return box.top - bounds.top + (box.left - bounds.left) * (box.height * 1.18 / bounds.width)
      })
      last = -1
      schedule()
    }
    const paint = () => {
      frame = 0
      const y = scrollY()
      const line = y - start + height * .405
      if (line < essay.offsetHeight + height || last < 0) {
        steps.forEach((pos, i) => {
          const ink = unit((line - pos) / 72)
          if (last < 0 || ink !== unit((last - pos) / 72)) words[i].style.setProperty("--inked", ink.toFixed(3))
        })
      }
      last = line
      if (!stage) return
      const progress = unit((y - top + height * .74) / (extent + height * .74))
      stage.style.setProperty("--seed", (unit(progress * 10) * unit((.58 - progress) * 7)).toFixed(3))
      stage.style.setProperty("--appeared", unit((progress - .42) / .5).toFixed(4))
      rings.forEach((el, i) => {
        const r = unit((progress - .023 * i) / .80)
        el.style.transform = "scale(" + (Math.pow(r, 2.35) * size * 1.42).toFixed(4) + ")"
      })
      stage.dataset.clear = String(progress >= .98)
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(paint) }
    const observer = new ResizeObserver(measure)
    observer.observe(essay)
    if (track) observer.observe(track)
    if (viewport) observer.observe(viewport)
    measure()
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", measure)
      cancelAnimationFrame(frame)
      words.forEach(w => w.style.removeProperty("--inked"))
    }
  }, [animate])

  return <div ref={root} data-reading={animate ? "on" : "off"}>{children}</div>
}
