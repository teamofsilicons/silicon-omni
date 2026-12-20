"use client"

import { useLayoutEffect, useRef } from "react"
import { useMotion } from "../Edition"
import { imagePath, type Illustration } from "./index"
import { bindPrint } from "./playback"

type Props = { id: Illustration; alt: string; paired: boolean }
const colors = ["#3460f0", "#7165eb", "#a16bdb", "#cd72c3", "#eb7da0", "#ff8f7a", "#ffab98", "#ffd0c0"]

export function MovingPrint({ id, alt, paired }: Props) {
  const motion = useMotion()
  const ref = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  useLayoutEffect(() => {
    if (!motion || !ref.current) return
    const play = !opened.current && location.hash === "#play"
    opened.current = true
    return bindPrint(ref.current, id, paired, play)
  }, [motion, paired, id])

  return <div className="print-track" id="play" ref={ref} data-scroll={paired && motion || undefined}>
    <div className="print-stage">
      <div className="print-sheet">
        <div className="print-copy">
          <h1><span>One Silicon.</span><br /><span className="accent">Many models.</span></h1>
          <p className="intro">Silicon Omni lets your agent switch models and carry on the same conversation.</p>
        </div>
        <div className="print-picture">
          <img src={imagePath(id)} width={1983} height={793} alt={alt} fetchPriority="high" />
          <canvas width={1200} height={480} aria-hidden />
        </div>
      </div>
      <svg className="print-rim" width={400} height={400} viewBox="0 0 400 400" fill="none" aria-hidden>
        {colors.map((color, i) => {
          const inset = 4.5 + i * 9
          const side = 400 - inset * 2
          return <rect key={color} x={inset} y={inset} width={side} height={side} rx={108 - inset}
            stroke={color} strokeWidth={9.6} />
        })}
      </svg>
    </div>
  </div>
}
