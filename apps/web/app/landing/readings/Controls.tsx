"use client"

import { useRef, type CSSProperties, type PointerEvent, type ReactNode } from "react"
import { Minus, Plus } from "@phosphor-icons/react"
import { Slider } from "@teamofsilicons/silicon-ui/slider"

export type LengthControl = { counts: number[]; value: number; change: (level: number) => void }
export function Step({ counts, value, change, by }: LengthControl & { by: -1 | 1 }) {
  const next = value + by
  const label = by < 0 ? "Shorter" : "Longer"
  const Icon = by < 0 ? Minus : Plus
  return <button type="button" className="zoom-step" disabled={!counts[next]} onClick={() => change(next)}
    onKeyDown={e => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      e.preventDefault()
      const target = value + (e.key === "ArrowLeft" ? -1 : 1)
      if (counts[target]) change(target)
    }}
    aria-label={label + (counts[next] ? ", " + counts[next] + " words" : "")}>
    <Icon size={17} weight="bold" aria-hidden />
  </button>
}

export function Ruler(props: LengthControl) {
  const { counts, value, change } = props
  return <div className="zoom-control zoom-track" data-js="">
    <Slider label="Silicon Omni in" className="zoom-control-slider" value={value} min={0} max={counts.length - 1}
      marks={counts.map((_, i) => i)} step={1} onValueChange={change} format={i => counts[i] + " words"}
      start={<Step {...props} by={-1} />} end={<Step {...props} by={1} />} />
  </div>
}

type Mode = "circle" | "arc" | "drum"

// Store continuous motion outside React. Only detents change the sentence.
// A circular gesture follows the pointer, an arc uses its horizontal position,
// and the drum can be pulled from the centre or tapped on a visible number.
export function Turner({ mode = "circle", children, counts, value, change, className, label = "Word count" }: LengthControl & {
  mode?: Mode; label?: string; children: ReactNode; className: string
}) {
  const start = useRef({ y: 0, value: 0, moved: false })
  const last = counts.length - 1
  const clamp = (v: number) => Math.max(0, Math.min(last, v))
  function point(e: PointerEvent<HTMLDivElement>, release = false) {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    const x = (e.clientX - left) / width
    const y = (e.clientY - top) / height
    let next: number
    if (mode === "drum") {
      const delta = start.current.y - e.clientY
      if (Math.abs(delta) > 4) start.current.moved = true
      if (!start.current.moved && !release) return
      next = start.current.value + (start.current.moved ? delta / (height * .17) : (y - .5) / .205)
    } else if (mode === "arc") {
      next = last * Math.acos(Math.min(1, Math.max(-1, (.5 - x) / .45))) / Math.PI
    } else {
      if (Math.hypot(x - .5, y - .5) < .1) return
      const angle = Math.atan2(x - .5, .5 - y) * 180 / Math.PI
      if (Math.abs(angle) > 153) return
      next = last * (angle + 135) / 270
    }
    next = clamp(next)
    e.currentTarget.style.setProperty("--drag", String(next / last))
    change(Math.round(next))
  }
  return <div className={className} role="slider" tabIndex={0} aria-label={label}
    aria-valuemin={0} aria-valuemax={last} aria-valuenow={value} aria-valuetext={counts[value] + " words"}
    aria-orientation={mode === "drum" ? "vertical" : "horizontal"}
    style={{ "--stop": value / last } as CSSProperties}
    onKeyDown={e => {
      const step: Record<string, number> = { Home: 0, End: last, ArrowUp: value + 1, ArrowRight: value + 1,
        ArrowDown: value - 1, ArrowLeft: value - 1, PageUp: value + 2, PageDown: value - 2 }
      if (Object.hasOwn(step, e.key)) {
        e.preventDefault()
        change(clamp(step[e.key]))
      }
    }}
    onPointerDown={e => {
      if (!e.isPrimary || e.button !== 0) return
      e.currentTarget.focus({ preventScroll: true })
      e.currentTarget.setPointerCapture(e.pointerId)
      start.current = { y: e.clientY, value, moved: false }
      point(e)
    }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }}
    onPointerUp={e => { if (mode === "drum" && e.currentTarget.hasPointerCapture(e.pointerId)) point(e, true) }}
    onLostPointerCapture={e => e.currentTarget.style.removeProperty("--drag")}>
    {children}
  </div>
}

export function Dial(props: LengthControl) {
  const { counts, value } = props
  const last = counts.length - 1
  return <div className="zoom-control zoom-dial" data-js="">
    <Turner {...props} className="zoom-wheel">
      <div className="zoom-scale" aria-hidden>
        {Array.from({ length: last * 8 + 1 }, (_, i) => <i key={i} data-major={i % 8 === 0} data-lit={i <= value * 8}
          style={{ transform: "rotate(" + (270 * i / (last * 8) - 135) + "deg)" }} />)}
      </div>
      <div className="zoom-face" aria-hidden>
        <span key={value}>{counts[value]}</span> words
        <div className="zoom-hand" />
      </div>
    </Turner>
    <div className="zoom-turn">
      <Step {...props} by={-1} /><Step {...props} by={1} />
    </div>
  </div>
}
