"use client"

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
