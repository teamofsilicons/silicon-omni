"use client"

import { useRef, type CSSProperties, type PointerEvent } from "react"
import { Minus, Plus } from "@phosphor-icons/react"
import { Slider } from "@teamofsilicons/silicon-ui/slider"

type Props = { counts: number[]; value: number; change: (level: number) => void }
function Step({ counts, value, change, by }: Props & { by: -1 | 1 }) {
  const next = value + by
  const label = by < 0 ? "Shorter" : "Longer"
  const Icon = by < 0 ? Minus : Plus
  return <button type="button" className="zoom-step" disabled={!counts[next]} onClick={() => change(next)}
    onKeyDown={e => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      e.preventDefault()
      change(value + (e.key === "ArrowLeft" ? -1 : 1))
    }}
    aria-label={label + (counts[next] ? ", " + counts[next] + " words" : "")}>
    <Icon size={17} weight="bold" aria-hidden />
  </button>
}

export function Ruler(props: Props) {
  const { counts, value, change } = props
  return <div className="zoom-control zoom-track" data-js="">
    <Slider label="Silicon Omni in" className="zoom-control-slider" value={value} min={0} max={counts.length - 1}
      marks={counts.map((_, i) => i)} step={1} onValueChange={change} format={i => counts[i] + " words"}
      start={<Step {...props} by={-1} />} end={<Step {...props} by={1} />} />
  </div>
}

// A 270° scale leaves room for two ordinary step buttons. Track an unrounded
// angle during a drag, then settle on the nearest complete sentence.
export function Dial(props: Props) {
  const { value, counts, change } = props
  const hand = useRef<HTMLDivElement>(null)
  const last = counts.length - 1
  const angle = (v: number) => 270 * v / last - 135
  const point = (e: PointerEvent<HTMLDivElement>) => {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    const x = e.clientX - left - width / 2
    const y = e.clientY - top - height / 2
    if (Math.hypot(x, y) < width * .12) return
    let degrees = Math.atan2(x, -y) * 180 / Math.PI
    if (Math.abs(degrees) > 152) degrees = value < last / 2 ? -135 : 135
    degrees = Math.max(-135, Math.min(135, degrees))
    hand.current?.style.setProperty("--drag", degrees + "deg")
    change(Math.round((degrees + 135) / 270 * last))
  }
  return <div className="zoom-control zoom-dial" data-js="">
    <div className="zoom-wheel" role="slider" tabIndex={0} aria-label="Silicon Omni in" aria-valuemin={0}
      aria-valuemax={last} aria-valuenow={value} aria-valuetext={counts[value] + " words"}
      onKeyDown={e => {
        const step: Record<string, number> = { Home: 0, End: last, ArrowUp: value + 1, ArrowRight: value + 1,
          ArrowDown: value - 1, ArrowLeft: value - 1, PageUp: value + 2, PageDown: value - 2 }
        if (Object.hasOwn(step, e.key)) {
          e.preventDefault()
          change(Math.min(last, Math.max(0, step[e.key])))
        }
      }}
      onPointerDown={e => {
        if (!e.isPrimary || e.button !== 0) return
        e.currentTarget.focus({ preventScroll: true })
        e.currentTarget.setPointerCapture(e.pointerId)
        point(e)
      }}
      onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }}
      onLostPointerCapture={() => hand.current?.style.removeProperty("--drag")}>
      <div className="zoom-scale" aria-hidden>
        {Array.from({ length: last * 8 + 1 }, (_, i) => <i key={i} data-major={i % 8 === 0} data-lit={i <= value * 8}
          style={{ transform: "rotate(" + angle(i / 8) + "deg)" }} />)}
      </div>
      <div className="zoom-face" aria-hidden>
        <span key={value}>{counts[value]}</span> words
        <div ref={hand} className="zoom-hand" style={{ "--angle": angle(value) + "deg" } as CSSProperties} />
      </div>
    </div>
    <div className="zoom-turn">
      <Step {...props} by={-1} /><Step {...props} by={1} />
    </div>
  </div>
}
