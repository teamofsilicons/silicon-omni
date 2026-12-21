"use client"

import type { ReactNode } from "react"
import { useMotion } from "../Edition"

// Keep the hit area still. Only the picture inside it moves, and it always
// returns to its resting pose. The adjacent word remains ordinary selectable text.
export function Illustration({ label, description, children }: { label: string; description?: string; children: ReactNode }) {
  const motion = useMotion()
  if (!motion) return <span className="passage-link">
    <span className="mini-holder" role={description ? "img" : undefined} aria-label={description}>{children}</span>
  </span>
  return <button type="button" className="passage-link" aria-label={"Animate " + label}
    aria-description={description}
    onClick={e => {
      const icon = e.currentTarget
      // A tap takes over from scroll and hover, even with the pointer still on the icon.
      delete icon.dataset.revealing
      icon.dataset.resting = ""
      icon.toggleAttribute("data-playing")
    }}
    onPointerLeave={e => { delete e.currentTarget.dataset.resting }}
    onBlur={e => { delete e.currentTarget.dataset.resting }}
    onAnimationEnd={e => {
      if (e.target === e.currentTarget.firstElementChild) delete e.currentTarget.dataset.playing
    }}>
    <span className="mini-holder" aria-hidden>{children}</span>
  </button>
}

export function Annotation({ accent, lead, text, punctuation, description, children }: {
  accent?: boolean; lead?: boolean; text: string; punctuation?: string; description?: string; children: ReactNode
}) {
  return <span className={"with-mini" + (accent ? " accent" : "")} data-ink={lead ? undefined : ""}>
    {text}<Illustration label={text} description={description}>{children}</Illustration>{punctuation}
  </span>
}
