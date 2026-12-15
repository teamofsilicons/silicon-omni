"use client"

import type { ReactNode } from "react"

// The matching form control lives in the transcript below the illustration.
// Activate it without scrolling away from the reel the visitor just tapped.
export function Reel({ agent, children }: { agent: "claude" | "codex"; children: ReactNode }) {
  return <label className={"reel " + agent} htmlFor={"turn-" + agent} aria-hidden="true"
    onClick={(event) => {
      const radio = event.currentTarget.control
      if (radio) {
        event.preventDefault()
        radio.click()
      }
    }}>
    <span>{children}<small>Fixes it next</small></span>
  </label>
}
