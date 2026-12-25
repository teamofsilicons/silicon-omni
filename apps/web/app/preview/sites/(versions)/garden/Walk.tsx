"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useMotion } from "@/app/landing/Edition"

// Moves the visitor’s Silicon along the path. Its place depends only on the scroll position.
export function Walk({ walker, children }: { walker: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const figure = useRef<HTMLDivElement>(null)
  const animate = useMotion()

  useEffect(() => {
    const garden = root.current!
    // The page header stands on the same ground as the garden below it.
    const header = new IntersectionObserver(([entry]) => garden.toggleAttribute("data-under-header", entry.isIntersecting), { rootMargin: "0px 0px -93% 0px" })
    header.observe(garden)
    return () => header.disconnect()
  }, [])

  useEffect(() => {
    if (!animate) return
    const garden = root.current!, silicon = figure.current!
    let stops: [number, number][] = [], frame = 0, last = 0

    // Every place draws its own piece of the path, stretched to fit, so read the shape after layout.
    function survey() {
      const from = garden.getBoundingClientRect()
      stops = Array.from(garden.querySelectorAll<SVGPathElement>("[data-path]")).flatMap(path => {
        const box = path.ownerSVGElement!.getBoundingClientRect()
        if (!box.width) return []
        const length = path.getTotalLength()
        return Array.from({ length: 25 }, (_, i) => {
          const { x, y } = path.getPointAtLength(length * i / 24)
          return [box.top - from.top + y / 100 * box.height, x / 100 * box.width] as [number, number]
        })
      })
      walk()
    }
    function walk() {
      frame = 0
      if (!stops.length) return
      // Keeps a little below the middle of the screen, then hurries over the last screenful to be at the gate.
      const tall = window.innerHeight, left = document.documentElement.scrollHeight - window.scrollY - tall
      const ahead = tall * (.6 + .4 * Math.max(0, 1 - left / tall))
      const y = Math.max(stops[0][0] + 60, Math.min(stops.at(-1)![0] - 90, ahead - garden.getBoundingClientRect().top))
      const next = Math.max(1, stops.findIndex(([at]) => at >= y))
      const [y0, x0] = stops[next - 1], [y1, x1] = stops[next]
      const x = x0 + (x1 - x0) * (y - y0) / (y1 - y0 || 1)
      if (Math.abs(x - last) > .4) silicon.toggleAttribute("data-left", x < last)
      last = x
      silicon.style.transform = `translate(${x}px, ${y - Math.abs(Math.sin(y / 17)) * 6}px)`
    }
    const schedule = () => { frame ||= requestAnimationFrame(walk) }
    const size = new ResizeObserver(survey)
    size.observe(garden)
    window.addEventListener("scroll", schedule, { passive: true })
    return () => { size.disconnect(); cancelAnimationFrame(frame); window.removeEventListener("scroll", schedule); silicon.style.transform = "" }
  }, [animate])

  return <div ref={root} className="walk">
    {children}
    <div ref={figure} className="walker" aria-hidden>{walker}</div>
  </div>
}
