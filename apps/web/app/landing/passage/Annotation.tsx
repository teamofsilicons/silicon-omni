"use client"

import { useState, type ReactNode } from "react"

const examples = {
  scout: "our coding agent",
  idea: "idea for a garden",
  conversation: "garden plan",
  code: "checkout tests",
  omni: "Silicon Omni’s routing tools",
}

export function Annotation({ kind, text, children }: {
  kind: keyof typeof examples; text: string; children: ReactNode
}) {
  const [active, set] = useState(false)
  return <button type="button" className={"with-mini passage-link" + (kind === "omni" ? " accent" : "")}
    data-ink="" aria-pressed={active} onClick={() => set(!active)} onKeyDown={e => { if (e.key === "Escape") set(false) }}
    aria-label={(active ? examples[kind] : text) + (active ? " — restore the sentence" : " — show an example")}>
    {active ? examples[kind] : text}<span className="mini-holder">{children}</span>
  </button>
}
