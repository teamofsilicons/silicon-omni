import type { ReactNode } from "react"
import type { Hero } from "./index"
import "./core.css"

export function Scene({ id, children }: { id: Hero; children: ReactNode }) {
  return <section id="hero" className="omni-hero" data-hero={id} tabIndex={-1} aria-label="Silicon Omni">{children}</section>
}
