import type { CSSProperties, ReactNode } from "react"
import "./duet.css"

type Props = { children: ReactNode; headline?: readonly [string, string]; text?: string }

export function IllustratedHero({
  children,
  headline = ["Build with the models", "you already pay for."],
  text = "The Silicon Omni SDK routes requests from your agents and apps across your AI subscriptions.",
}: Props) {
  return <section id="hero" tabIndex={-1} aria-label="Silicon Omni" className="duet-track">
    <div className="duet-stage">
      <svg className="duet-ribbons" width="100%" height="100%" aria-hidden>
        {Array.from({ length: 8 }, (_, i) => <path key={i} style={{ "--i": i } as CSSProperties} />)}
      </svg>
      <div className="duet-hero">
        <div className="duet-content">
          <div className="duet-copy">
            <h1><span>{headline[0]}</span>{" "}<span className="accent">{headline[1]}</span></h1>
            <p>{text}</p>
          </div>
          <div className="duet-art">
            {children}
          </div>
        </div>
      </div>
    </div>
  </section>
}
