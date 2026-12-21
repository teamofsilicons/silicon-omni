import type { CSSProperties, ReactNode } from "react"
import { SiliconLoom } from "./SiliconLoom"
import "./duet.css"

export function LoomHero({ children }: { children?: ReactNode }) {
  return <section id="hero" tabIndex={-1} aria-label="Silicon Omni" className="duet-track">
    <div className="duet-stage">
      <svg className="duet-ribbons" width="100%" height="100%" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => <path key={i} style={{ "--i": i } as CSSProperties} />)}
      </svg>
      <div className="duet-hero">
        <div className="duet-content">
          <div className="duet-copy">
            <h1><span>Build with the models</span>{" "}<span className="accent">you already pay for.</span></h1>
            <p>The Silicon Omni SDK routes requests from your agents and apps across your AI subscriptions.</p>
          </div>
          <div className="duet-art">
            {children ?? <SiliconLoom />}
          </div>
        </div>
      </div>
    </div>
  </section>
}
