"use client"

import { ArrowRight, ArrowCounterClockwise, CheckCircle, WarningCircle } from "@phosphor-icons/react"
import { useState } from "react"
import { DEFAULT_TIER_ORDER, SAMPLE_FLEET, simulateRoute } from "@/lib/omni-data"
import { Agent } from "../landing/Illustrations"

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

export function Failover() {
  const [failed, setFailed] = useState<string[]>([])
  const current = route(failed).selected
  return <div className="failover-demo">
    <div className="demo-toolbar">
      <span>Example session</span>
      <button type="button" onClick={() => setFailed([])} disabled={!failed.length}>
        <ArrowCounterClockwise aria-hidden /> Reset
      </button>
    </div>
    <ol className="route-sequence">
      {options.map((entry, index) => {
        const active = current?.target === entry.target
        const down = failed.includes(entry.target)
        return <li key={entry.target} className={active ? "selected" : down ? "failed" : ""}>
          <Agent codex={entry.pluginId === "codex"} />
          <div><strong>{entry.pluginId === "codex" ? "Astra" : "Opus"}</strong>
            <small>{["Account A", "Account B", "Codex Pro"][index]}</small>
          </div>
          <span>{active ? <><CheckCircle weight="fill" /> Active</> : down ? <><WarningCircle /> Limited</> : "Standby"}</span>
          {index < options.length - 1 && <ArrowRight className="route-arrow" aria-hidden />}
        </li>
      })}
    </ol>
    <div className="demo-feedback">
      <span role="status">{messages[failed.length]}</span>
      <button type="button" className="omni-btn primary" onClick={() => setFailed(current ? [...failed, current.target] : [])}>
        {current ? "Simulate a limit" : "Start over"} <ArrowRight aria-hidden />
      </button>
    </div>
    <noscript>
      <style>{".failover-demo button, .failover-demo .demo-feedback { display: none }"}</style>
      <p>When Account A hits a limit, Omni tries Account B, then Codex Pro.</p>
    </noscript>
  </div>
}
