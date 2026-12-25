"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useMotion } from "../Edition"
import { bindDuet } from "../illustrations/duet"
import { unit } from "../motion"

// The hero’s bloom, shimmer and hover for a print further down the page.
// Every frame is a function of scroll position, so scrolling back retraces it.
export function Unfold({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const animate = useMotion()
  useEffect(() => {
    if (!animate) return
    const art = root.current!
    const controller = new AbortController()
    const { signal } = controller
    const bloom = bindDuet(art, signal)
    let frame = 0
    function paint() {
      frame = 0
      const { top, bottom } = art.getBoundingClientRect()
      const height = window.innerHeight
      const away = document.hidden || bottom < 0 || top > height * 1.2
      bloom(away ? -1 : unit((height - top) / (height * .38)))
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(paint) }
    paint()
    window.addEventListener("scroll", schedule, { passive: true, signal })
    window.addEventListener("resize", schedule, { signal })
    document.addEventListener("visibilitychange", paint, { signal })
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
      bloom(-1)
    }
  }, [animate])
  return <div ref={root} className="chapter-art">{children}</div>
}
