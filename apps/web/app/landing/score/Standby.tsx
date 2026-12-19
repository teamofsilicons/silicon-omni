"use client"

import { ArrowCounterClockwise, ArrowRight, Plus } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { useState } from "react"
import { DEFAULT_TIER_ORDER, SAMPLE_FLEET, simulateRoute } from "@/lib/omni-data"

// The same resolver as the routing workbench. Only the accounts and limits are examples.
const fleet = SAMPLE_FLEET.filter(({ accountId, modelId }) =>
  (["claude-max-a", "claude-max-b"].includes(accountId) && modelId === "claude-opus-5-5")
  || (accountId === "codex-pro" && modelId === "gpt-6.3-astra")
  || (accountId === "antigravity-ultra" && modelId === "gemini-4-neon")
)
const resolve = (sessionIndex: number, failedTargets: string[]) => simulateRoute({
  selectors: ["claude/opus", "gpt/astra", "gemini/neon"], fleet, failedTargets,
  tierOrder: DEFAULT_TIER_ORDER, replacements: [], categories: [], sessionIndex,
})
const accounts = resolve(0, []).candidates
const labels: Record<string, string> = {
  "claude-max-a": "Claude Max A", "claude-max-b": "Claude Max B",
  "codex-pro": "Codex Pro", "antigravity-ultra": "Antigravity",
}
function account(target: string) {
  return labels[target.split("/")[0]]
}

export function Standby() {
  const [session, setSession] = useState(0)
  const [failed, setFailed] = useState<string[]>([])
  const active = resolve(session, failed).selected
  return <section className="standby" id="routing">
    <div>
      <h2>When one account <br /><span className="accent">needs a break.</span></h2>
      <p>Our Silicon, Scout, has two Claude accounts on the same tier. They take turns starting new sessions. We call this round-robin.</p>
      <p>At a limit, Omni tries the other account first, then the fallback models we chose for Scout. The session stays the same.</p>
      <a className="read-on" href="/routing">Plan your own route <ArrowRight size={16} aria-hidden /></a>
    </div>
    <div>
      <div className="score-example"><strong>Scout · Session {session + 1}</strong> Sample accounts</div>
      <ul aria-label="Sample accounts">
        {accounts.map(({ target, viaSelector, quotaNote }) => {
          const status = failed.includes(target) ? "At limit" : target === active?.target ? "Active" : "Ready"
          return <li key={target} data-status={status}>
            <div><strong>{account(target)}</strong><span>{viaSelector}</span></div>
            <span>{status === "At limit" ? "Limit reached" : quotaNote}</span>
            <span>{status}</span>
          </li>
        })}
      </ul>
      <div className="score-controls">
        {failed.length
          ? <Button size="sm" variant="secondary" onClick={() => { setFailed([]); setSession(0) }}><ArrowCounterClockwise aria-hidden />Reset example</Button>
          : <Button size="sm" variant="secondary" onClick={() => setSession(s => s + 1)}><Plus aria-hidden />New session</Button>}
        <Button size="sm" disabled={!active} onClick={() => { if (active) setFailed([...failed, active.target]) }}>
          Simulate a limit <ArrowRight aria-hidden />
        </Button>
        <span role="status">{!active ? "All four accounts are at their limit. Omni stops here."
          : failed.length ? "Scout continues session " + (session + 1) + " on " + account(active.target) + "."
          : "Session " + (session + 1) + " starts on " + account(active.target) + "."}</span>
      </div>
    </div>
  </section>
}
