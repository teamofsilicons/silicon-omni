"use client"

import { useRef, useState } from "react"
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { plugins } from "../product"

const prints = [
  { src: "noon", harness: plugins[0], prompt: "Draw a red lighthouse by the sea.", note: "Scout starts with Claude Code.", alt: "A red and white lighthouse on the cliffs of a sunlit coast." },
  { src: "dusk", harness: plugins[1], prompt: "Keep the red. Make it sunset.", note: "Limit reached. Omni switches to Codex.", alt: "The same lighthouse at sunset, with a beam sweeping over the water." },
  { src: "night", harness: plugins[3], prompt: "Add a crescent moon and stars.", note: "We choose OpenCode for the last turn.", alt: "Moonlight and a shooting star above the same lighthouse at night." },
]

// Match the lighthouse and highlights to the print's original coordinates.
function Reflections({ scene }: { scene: string }) {
  const glints = [[77, 689], [354, 583], [289, 741], [168, 809], [468, 666]]
  if (scene === "night") glints.push([520, 345], [112, 133], [675, 52], [1190, 213])
  return <svg viewBox="0 0 1350 900" preserveAspectRatio="xMidYMid slice" aria-hidden>
    {glints.map(([x,y], i) => <g key={i} transform={"translate(" + x + " " + y + ")"}>
      <path className="water-glint" fill="white" style={{ animationDelay: -i * 1.27 + "s" }}
        d="M-21 0Q-2 -2 0 -19Q2 -2 21 0Q2 2 0 19Q-2 2 -21 0Z" />
    </g>)}
    {scene !== "noon" && <>
      <path className="beacon-light" d="M955 151L-30 79V216Z" fill="#fffdc3" />
      <circle className="beacon-flare" cx="955" cy="151" r="34" fill="#fffad4" />
    </>}
  </svg>
}

export function Deck() {
  const [step, choose] = useState(0)
  const [direction, setDirection] = useState(0)
  const dragStart = useRef<number | null>(null)
  const swiped = useRef(false)
  const n = prints.length
  const go = (dir: number) => {
    setDirection(dir)
    choose(current => (current + dir + n) % n)
  }

  return <figure className="postcard-demo" aria-label="An illustrated example in three turns">
    <button type="button" className="postcard-deck" aria-label="Show next postcard" data-direction={direction}
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return
        dragStart.current = e.clientX
        swiped.current = false
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerCancel={() => { dragStart.current = null }}
      onPointerUp={e => {
        if (dragStart.current === null || !e.isPrimary) return
        const distance = e.clientX - dragStart.current
        dragStart.current = null
        if (Math.abs(distance) > 36) {
          swiped.current = true
          go(distance > 0 ? -1 : 1)
        }
      }}
      onClick={e => { if (!e.detail || !swiped.current) go(1) }}
      onKeyDown={e => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault()
          go(e.key === "ArrowLeft" ? -1 : 1)
        }
      }}>
      {prints.map(({ src, alt }, index) =>
        <span key={src} className="print" data-depth={(index + n - step) % n}>
          <span className="coast">
            <img src={"/prints/" + src + ".webp"} width="1350" height="900" draggable={false} alt={alt} fetchPriority={index ? "low" : "high"} />
            {index === step && <Reflections scene={src} />}
          </span>
        </span>)}
    </button>
    <figcaption>
      <Button variant="secondary" size="sm" aria-label="Previous postcard" onClick={() => go(-1)}><ArrowLeft size={18} aria-hidden /></Button>
      <span className="postcard-byline" aria-live="polite" aria-atomic="true">
        {prints.map(({ harness, prompt, note }, index) => <span key={harness.id} aria-hidden={index !== step}>
          <span><strong>Scout</strong> · Turn {index + 1} of {n}</span>
          <span>“{prompt}”</span>
          <span className="postcard-route">{note}</span>
        </span>)}
      </span>
      <Button variant="secondary" size="sm" aria-label="Next postcard" onClick={() => go(1)}><ArrowRight size={18} aria-hidden /></Button>
    </figcaption>
    <noscript><ol>{prints.map(({ harness, prompt, note }) => <li key={harness.id}>“{prompt}” {note}</li>)}</ol></noscript>
  </figure>
}
