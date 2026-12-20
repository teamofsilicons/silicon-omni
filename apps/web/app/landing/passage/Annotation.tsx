"use client"

import type { ReactNode } from "react"
import { useMotion } from "../Edition"

// Keep the hit area still. Only the picture inside it moves, and it always
// returns to its resting pose. The adjacent word remains ordinary selectable text.
export function Illustration({ label, children }: { label: string; children: ReactNode }) {
  const motion = useMotion()
  const picture = <span className="mini-holder" aria-hidden>{children}</span>
  if (!motion) return <span className="passage-link">{picture}</span>
  return <button type="button" className="passage-link" aria-label={"Animate " + label}
    onClick={e => { e.currentTarget.dataset.playing = "" }}
    onAnimationEnd={e => {
      if (e.animationName === "picture-pop") delete e.currentTarget.dataset.playing
    }}>
    {picture}
  </button>
}

export function Annotation({ accent, lead, text, children }: {
  accent?: boolean; lead?: boolean; text: string; children: ReactNode
}) {
  return <span className={"with-mini" + (accent ? " accent" : "")} data-ink={lead ? undefined : ""}>
    {text}<Illustration label={text}>{children}</Illustration>
  </span>
}
