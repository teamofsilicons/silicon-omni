"use client"

import type { PointerEvent, ReactNode } from "react"
import { useMotion } from "../Edition"

function followPointer({ currentTarget, pointerType, clientX, clientY }: PointerEvent<HTMLButtonElement>) {
  if (pointerType === "touch") return
  const box = currentTarget.getBoundingClientRect()
  currentTarget.style.setProperty("--look-x", String((clientX - box.left) / box.width - .5))
  currentTarget.style.setProperty("--look-y", String((clientY - box.top) / box.height - .5))
}

function centerGaze({ currentTarget }: PointerEvent<HTMLButtonElement>) {
  currentTarget.style.removeProperty("--look-x")
  currentTarget.style.removeProperty("--look-y")
}

type IllustrationProps = { label: string; description?: string; children: ReactNode; trackPointer?: boolean }

// Keep the hit area still. Only the picture inside it moves, and it always
// returns to its resting pose. The adjacent word remains ordinary selectable text.
export function Illustration({ label, description, children, trackPointer }: IllustrationProps) {
  const motion = useMotion()
  if (!motion) return <span className="passage-link">
    <span className="mini-holder" role={description ? "img" : undefined} aria-label={description}>{children}</span>
  </span>
  return <button type="button" className="passage-link" aria-label={"Animate " + label}
    aria-description={description}
    onPointerMove={trackPointer ? followPointer : undefined}
    onPointerLeave={trackPointer ? centerGaze : undefined}
    onPointerCancel={trackPointer ? centerGaze : undefined}
    onClick={e => {
      const icon = e.currentTarget
      // A second tap during a reaction leaves it running. Hover is independent.
      delete icon.dataset.revealing
      icon.dataset.playing = ""
    }}
    onAnimationEnd={e => {
      if (e.target === e.currentTarget.firstElementChild) delete e.currentTarget.dataset.playing
    }}>
    <span className="mini-holder" aria-hidden>{children}</span>
  </button>
}

export function Annotation({ accent, lead, text, punctuation, ...picture }: Omit<IllustrationProps, "label"> & {
  accent?: boolean; lead?: boolean; text: string; punctuation?: string
}) {
  return <span className={"with-mini" + (accent ? " accent" : "")} data-ink={lead ? undefined : ""}>
    {text}<Illustration label={text} {...picture} />{punctuation}
  </span>
}
