"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { HardDrives, Laptop } from "@phosphor-icons/react"
import { useMotion } from "../Edition"
import { earth } from "./earth"

const start = -32
const clamp = (x: number) => Math.max(0, Math.min(1, x))

export function AtlasScene({ intro, children }: { intro: ReactNode; children: ReactNode }) {
  const track = useRef<HTMLDivElement>(null)
  const globe = useRef<HTMLCanvasElement>(null)
  const [renderer, setRenderer] = useState<"pending" | "globe" | "print">("pending")
  const ready = renderer === "globe"
  const move = useMotion()

  useEffect(() => {
    const area = track.current!
    const stage = area.querySelector<HTMLElement>(".horizon")!
    const login = area.querySelector<HTMLElement>(".atlas-login")!
    const canvas = globe.current!
    let globeView: ReturnType<typeof earth>
    let angle = start
    let drag: { x: number; base: number } | undefined
    let progress = 0
    let frame = 0
    let size = 0
    let previous = NaN
    let top = 0
    let length = 0

    const paint = () => {
      frame = 0
      const t = length > 0 && move ? clamp((window.scrollY - top) / length) : 0
      progress = t * t * (3 - 2 * t)
      stage.style.setProperty("--retreat", progress.toFixed(4))
      stage.toggleAttribute("data-guide", progress >= .7)
      const current = angle + 69 * progress
      if (globeView && Math.abs(current - previous) < .025) return
      if (globeView) {
        if (canvas.width !== size) canvas.width = canvas.height = size
        globeView.draw(current)
        previous = current
      }
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(paint) }
    function measure() {
      top = area.getBoundingClientRect().top + window.scrollY
      length = area.offsetHeight - stage.offsetHeight
      size = Math.min(2304, Math.round(canvas.offsetWidth * Math.max(1.45, devicePixelRatio)))
      previous = NaN
      schedule()
    }
    function turn(next: number) {
      angle = Math.min(180, Math.max(-180, next))
      canvas.setAttribute("aria-valuenow", String(Math.round(angle)))
      schedule()
    }
    function key(e: KeyboardEvent) {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault()
        turn(angle + (e.key === "ArrowRight" ? 12 : -12))
      } else if (e.key === "Home" || e.key === "End") {
        e.preventDefault()
        turn(e.key === "Home" ? -180 : 180)
      }
    }
    function down(e: PointerEvent) {
      if (!globeView || e.button !== 0 || !e.isPrimary) return
      // Focusing this oversized surface would scroll the globe out from under
      // the pointer. Keep vertical touch scrolling native via touch-action.
      e.preventDefault()
      canvas.focus({ preventScroll: true })
      canvas.setPointerCapture(e.pointerId)
      drag = { x: e.clientX, base: angle }
    }
    function slide(e: PointerEvent) {
      if (drag) turn(drag.base - (e.clientX - drag.x) / canvas.getBoundingClientRect().width * 250)
    }
    function release() { drag = undefined }
    const land = new Image()
    function prepare() {
      globeView = earth(canvas, land)
      if (globeView) {
        measure()
        cancelAnimationFrame(frame)
        paint()
        setRenderer("globe")
      } else setRenderer("print")
    }
    function lost(e: Event) {
      e.preventDefault()
      globeView = undefined
      setRenderer("print")
    }

    const observer = new ResizeObserver(measure)
    observer.observe(area)
    observer.observe(stage)
    observer.observe(canvas)
    land.onload = prepare
    land.onerror = () => setRenderer("print")
    land.src = "/prints/land.png"
    canvas.addEventListener("pointerdown", down)
    canvas.addEventListener("pointermove", slide)
    canvas.addEventListener("lostpointercapture", release)
    canvas.addEventListener("keydown", key)
    canvas.addEventListener("webglcontextlost", lost)
    canvas.addEventListener("webglcontextrestored", prepare)
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", measure)
    // Tab navigation should reveal the step-by-step directions immediately.
    const reveal = () => {
      if (length && move && progress < .9) window.scrollTo({ top: top + length, behavior: "instant" })
    }
    login.addEventListener("focusin", reveal)
    if (location.hash === "#remote-login") { measure(); reveal() }
    return () => {
      land.onload = null
      land.onerror = null
      window.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", measure)
      login.removeEventListener("focusin", reveal)
      canvas.removeEventListener("pointerdown", down)
      canvas.removeEventListener("pointermove", slide)
      canvas.removeEventListener("lostpointercapture", release)
      canvas.removeEventListener("keydown", key)
      canvas.removeEventListener("webglcontextlost", lost)
      canvas.removeEventListener("webglcontextrestored", prepare)
      observer.disconnect()
      cancelAnimationFrame(frame)
      globeView?.destroy()
    }
  }, [move])

  return <div ref={track} className="atlas-track" data-moving={move}>
    <div className="horizon">
      {intro}
      <div className="sphere">
        <canvas ref={globe} className="world-ink" data-ready={ready} data-renderer={renderer}
          role={ready ? "slider" : "presentation"} tabIndex={ready ? 0 : undefined}
          aria-label={ready ? "Turn the globe" : undefined} aria-valuemin={ready ? -180 : undefined}
          aria-valuemax={ready ? 180 : undefined} aria-valuenow={ready ? start : undefined} />
        <div className="crossing" aria-hidden>
          <svg viewBox="0 0 1000 380" fill="none">
            <defs>
              <linearGradient id="route" x1="0" x2="1">
                <stop stopColor="#173fe8" /><stop offset=".48" stopColor="#7a54eb" /><stop offset="1" stopColor="#f45125" />
              </linearGradient>
            </defs>
            <path d="M194 214C273 -60 724 -60 806 214" stroke="#fff" strokeWidth="5" opacity=".9" />
            <path d="M194 214C273 -60 724 -60 806 214" stroke="url(#route)" strokeWidth="2.5" />
            <path className="pulse" d="M194 214C273 -60 724 -60 806 214" stroke="white" strokeWidth="3" pathLength="100" strokeDasharray="3 97" strokeLinecap="round" />
          </svg>
          <span className="site here"><b /><span><Laptop aria-hidden size={19} />Your laptop</span></span>
          <span className="site there"><b /><span><HardDrives aria-hidden size={18} />Your Silicon</span></span>
        </div>
      </div>
      {children}
    </div>
  </div>
}
