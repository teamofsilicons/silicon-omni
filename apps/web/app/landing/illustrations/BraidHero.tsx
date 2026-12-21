import type { CSSProperties } from "react"
import { imagePath, silkBraid } from "./index"
import "./duet.css"

export function BraidHero() {
  return <section id="hero" tabIndex={-1} aria-label="Silicon Omni" className="duet-track">
    <div className="duet-stage">
      <svg className="duet-ribbons" width="100%" height="100%" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => <path key={i} style={{ "--i": i } as CSSProperties} />)}
      </svg>
      <div className="duet-hero">
        <div className="duet-content">
          <div className="duet-copy">
            <h1><span>One Silicon.</span>{" "}<span className="accent">Many models.</span></h1>
            <p>Silicon Omni lets your agent switch models and carry on the same conversation.</p>
          </div>
          <div className="duet-art">
            <img src={imagePath(silkBraid.id)} width={1983} height={793} loading="eager" alt={silkBraid.alt} />
            <canvas className="duet-print" aria-hidden />
            <canvas className="duet-bloom" aria-hidden />
            <canvas className="duet-exchange" aria-hidden />
            <canvas className="duet-letters" aria-hidden />
          </div>
        </div>
      </div>
    </div>
  </section>
}
