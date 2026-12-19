"use client"

import { Badge } from "@teamofsilicons/silicon-ui/badge"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { ArrowRight, ArrowCounterClockwise, ArrowDownRight } from "@phosphor-icons/react"
import { useState, type CSSProperties } from "react"
import { DEFAULT_TIER_ORDER, SAMPLE_FLEET, simulateRoute } from "@/lib/omni-data"

const fleet = SAMPLE_FLEET.filter((entry) =>
  (entry.modelId === "claude-opus-5-5" && ["claude-max-a", "claude-max-b"].includes(entry.accountId))
  || (entry.accountId === "codex-pro" && entry.modelId === "gpt-6.3-astra")
)
const route = (failedTargets: string[]) => simulateRoute({
  fleet, selectors: ["claude/opus", "gpt/astra"], failedTargets,
  tierOrder: DEFAULT_TIER_ORDER, replacements: [], categories: [], sessionIndex: 0,
})
const options = route([]).candidates
const messages = [
  "The first Opus account is handling the task.",
  "The second account can still run Opus.",
  "Both Opus accounts hit a limit. Astra takes over.",
  "All three targets failed. Omni stops and reports the error.",
]

const stops = ["01", "02", "03", "End"]

function Selector({ step, advance }: { step: number; advance: () => void }) {
  return <div className="selector">
    <svg aria-hidden viewBox="0 0 360 360">
      {Array.from({ length: 73 }, (_, i) => {
        const angle = -117 + 3.25 * i
        const on = i <= step * 24
        return <g key={i} transform={`rotate(${angle} 180 180)`}>
          <circle cx={180} cy={44} r={i % 24 ? 2 : 5} fill={on ? "var(--accent)" : "var(--border-strong)"} />
          {i % 24 === 0 && <text x="180" y="24" textAnchor="middle" transform={`rotate(${-angle} 180 20)`} fill={i === step * 24 ? "var(--accent-strong)" : "var(--text-muted)"}>{stops[i / 24]}</text>}
        </g>
      })}
    </svg>
    <div className={step === 3 ? "dial-housing stopped" : "dial-housing"}
      style={{ "--angle": (step * 78 - 117) + "deg" } as CSSProperties}>
      <img src="/landing/silicon.svg" width="240" height="240" alt="" fetchPriority="high" />
    </div>
    <Button variant="ghost" type="button" className="dial-hit" aria-label={step === 3 ? "Reset dial" : "Turn dial to simulate a rate limit"} onClick={advance} />
    <span aria-hidden>{step === 3 ? "Stopped" : "Target " + stops[step]}</span>
  </div>
}

export function Failover() {
  const [failed, setFailed] = useState<string[]>([])
  const current = route(failed).selected
  const step = failed.length
  const advance = () => setFailed(current ? [...failed, current.target] : [])
  return <section className="rack" aria-label="Try ordered failover">
    <div className="omni-wrap">
      <div className="rack-title">
        <span className="index-tag">Power users <ArrowDownRight /></span>
        <h1>What if your agent hits a limit?</h1>
        <p>Your agent can keep working on another account. Try a route with two Claude accounts followed by Codex.</p>
      </div>
      <Selector step={step} advance={advance} />
      <div className="rack-controls">
        <div className="meter-title">
          <span>Simulate a rate limit</span>
          <Button variant="ghost" size="sm" type="button" onClick={() => setFailed([])} disabled={!step}>
            <ArrowCounterClockwise aria-hidden /> Reset
          </Button>
        </div>
        <ol className="route-sequence">
          {options.map((entry, index) => {
            const active = current?.target === entry.target
            const down = failed.includes(entry.target)
            return <li key={entry.target} className={active ? "selected" : down ? "failed" : ""}>
              <span>{stops[index]}</span>
              <div>{["Account A", "Account B", "Codex Pro"][index]} <small>{entry.pluginId === "codex" ? "Astra" : "Opus"}</small></div>
              <Badge size="sm" tone={active ? "blue" : down ? "orange" : "neutral"}>
                {active ? "Active" : down ? "Limited" : "Standby"}
              </Badge>
            </li>
          })}
        </ol>
        <p role="status">{messages[step]}</p>
        <div className="rack-actions">
          <Button type="button" onClick={advance}>
            {current ? "Simulate a limit" : "Start over"} <ArrowRight aria-hidden />
          </Button>
          <span>Example only<br />No model calls</span>
        </div>
        <noscript>
          <style>{".rack-title p, .rack button, .rack-actions, .rack-controls [role=status] { display: none }"}</style>
          <p>When Account A hits a limit, Omni tries Account B, then Codex Pro.</p>
        </noscript>
      </div>
    </div>
  </section>
}
