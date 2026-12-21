import type { CSSProperties } from "react"
import "./hummingbirds.css"

export function Hummingbirds() {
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
            <picture>
              <source sizes="(height < 23rem) 75svh, (height < 36rem) min(107.5vw, 95svh), min(115vw, 120svh)"
                srcSet="/illustrations/duet-small.webp 1200w, /illustrations/duet.webp 2400w, /illustrations/duet-large.webp 4800w" />
              <img src="/illustrations/duet.webp" width={2400} height={960} loading="eager" fetchPriority="low"
                alt="Two hummingbirds, one drawn in coral dots and the other in blue squares, share a fuchsia." />
            </picture>
            <div className="duet-bloom" aria-hidden><div /></div>
            <canvas width={1200} height={480} aria-hidden />
            <canvas width={1200} height={480} aria-hidden />
          </div>
        </div>
      </div>
    </div>
  </section>
}
