"use client"

import { useEffect, useRef, useState, type CSSProperties } from "react"
import { useMotion } from "../Edition"
import { reveal } from "./reveal"
import "./thread.css"

const story = [
  { title: "“Hide a butterfly on every page.”", text: "We’re making a picture book with our agent, Scout. That’s the first thing we ask.",
    detail: "Our brief", quote: "“It should be blue, small enough to miss on the first read.”" },
  { title: "We switch models.", text: "Silicon Omni passes the parts of the conversation we need to the next model.",
    detail: "Our next request", quote: "“Scout, could we think about the cover now?”" },
  { title: "“Should I hide one on the cover too?”", text: "It’s still Scout. We pick up the story where we left it.",
    detail: "Scout’s suggestion", quote: "“The blue in the author’s name could be a pair of wings.”" },
]
// Every stop is the midpoint of a row. The middle loop is decorative.
const trail = ["M42 100 C172 106 190 239 83 233 C4 228 75 155 111 215 Q135 256 158 300",
  "M158 300 C205 399 68 361 106 331 C156 292 218 459 42 500"]

function Flight({ stop }: { stop: number }) {
  const curve = useRef<SVGSVGElement>(null)
  const fly = useRef<HTMLSpanElement>(null)
  const current = useRef(0)
  const motion = useMotion()
  useEffect(() => {
    const paths = curve.current!.querySelectorAll("path")
    const middle = paths[0].getTotalLength()
    const total = middle + paths[1].getTotalLength()
    const start = performance.now()
    const origin = current.current
    const target = stop === 1 ? middle : stop === 2 ? total : 0
    let raf = 0
    function frame(t: number) {
      const elapsed = motion && origin !== target ? Math.min(1, Math.max(0,(t - start) / 920)) : 1
      const distance = origin + (target - origin) * (.5 - .5 * Math.cos(Math.PI * elapsed))
      current.current = distance
      const point = distance <= middle ? paths[0].getPointAtLength(distance) : paths[1].getPointAtLength(distance - middle)
      const el = fly.current!
      el.style.left = point.x / 2 + "%"
      el.style.top = point.y / 6 + "%"
      if (elapsed < 1) raf = requestAnimationFrame(frame)
    }
    frame(start)
    return () => cancelAnimationFrame(raf)
  }, [stop, motion])
  return <div className="flight" aria-hidden>
    <svg ref={curve} viewBox="0 0 200 600" width="100%" height="100%" preserveAspectRatio="none" fill="none">
      {trail.map(d => <path key={d} d={d} vectorEffect="non-scaling-stroke" stroke="#6d89eb" strokeWidth="1.65"
        strokeDasharray="2 7" strokeLinecap="round" />)}
    </svg>
    <span ref={fly} className="paper-fly">
      <i /><i />
      <svg viewBox="0 0 130 84" fill="#121952">
        <path d="M62 29Q62 19 53 12M68 29Q69 20 77 12" stroke="#141354" strokeWidth="1.5" fill="none" />
        <circle cx="53" cy="12" r="2" /><circle cx="77" cy="12" r="2" />
        <circle cx="65" cy="33" r="5" /><ellipse cx="65" cy="49" rx="4" ry="17" />
      </svg>
    </span>
  </div>
}

export function Thread() {
  const [open, read] = useState<number | null>(null)
  const [stop, land] = useState(0)
  return <div className="thread-story">
    <Flight stop={stop} />
    {story.map(({title, text, quote, detail}, i) =>
      <div className="thread-part" key={title} data-side={i === 1 ? "right" : "left"} data-landed={i === stop} style={{ "--n": i } as CSSProperties}>
        <button aria-expanded={open === i} aria-controls={"thread-note-" + i}
          onClick={() => { land(i); read(open === i ? null : i); reveal("thread-note-" + i) }}>
          <span aria-hidden className="stitch">{i + 1}</span><span className="stitch-title">{title}</span>
        </button>
        <div className="thread-note" id={"thread-note-" + i} aria-live="polite">
          {open === i ? <p key="detail" className="show-copy"><strong>{detail}</strong> {quote}</p> : <p key="story" className="show-copy">{text}</p>}
        </div>
        <noscript><p>{quote}</p></noscript>
      </div>
    )}
  </div>
}
