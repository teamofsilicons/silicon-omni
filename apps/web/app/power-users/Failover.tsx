"use client"

import { ArrowRight, ArrowCounterClockwise, ArrowDownRight } from "@phosphor-icons/react"
import { useState } from "react"
import { DEFAULT_TIER_ORDER, SAMPLE_FLEET, simulateRoute } from "@/lib/omni-data"
import { Mark } from "../mark"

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
          <path d={i % 6 ? "M180 45v5" : "M180 38v12"} stroke={on ? "#fdfdff" : "#828282"} strokeWidth={i % 6 ? 1 : 1.5} />
          {i % 24 === 0 && <text x="180" y="24" textAnchor="middle" transform={`rotate(${-angle} 180 20)`} fill={i === step * 24 ? "white" : "#aaa"}>{stops[i / 24]}</text>}
        </g>
      })}
    </svg>
    <div className="dial-housing">
      <img src="/landing/selector.webp" width="696" height="696" alt="" fetchPriority="high" style={{ transform: `rotate(${step * 78 - 117}deg)` }} />
      <Mark h={8} />
    </div>
    <button type="button" className="dial-hit" aria-label={step === 3 ? "Reset dial" : "Turn dial to simulate a rate limit"} onClick={advance} />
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
        <h1>What if <br />your agent <br />hits a limit?</h1>
        <p>You choose the fallback order. Turn the dial to try one example with two Claude accounts followed by Codex.</p>
      </div>
      <Selector step={step} advance={advance} />
      <div className="rack-controls">
        <div className="meter-title">
          <span>Simulate a rate limit</span>
          <button type="button" onClick={() => setFailed([])} disabled={!step}>
            <ArrowCounterClockwise aria-hidden /> Reset
          </button>
        </div>
        <ol className="route-sequence">
          {options.map((entry, index) => {
            const active = current?.target === entry.target
            const down = failed.includes(entry.target)
            return <li key={entry.target} className={active ? "selected" : down ? "failed" : ""}>
              <span>{stops[index]}</span>
              <div>{["Account A", "Account B", "Codex Pro"][index]} <small>{entry.pluginId === "codex" ? "Astra" : "Opus"}</small></div>
              <span><i />{active ? "Active" : down ? "Limited" : "Standby"}</span>
            </li>
          })}
        </ol>
        <p role="status">{messages[step]}</p>
        <div className="rack-actions">
          <button type="button" className="omni-btn primary" onClick={advance}>
            {current ? "Simulate a limit" : "Start over"} <ArrowRight aria-hidden />
          </button>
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
