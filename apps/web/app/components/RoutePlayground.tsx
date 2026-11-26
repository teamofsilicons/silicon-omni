"use client"

import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowsClockwise,
  Lightning,
  Plus,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react"
import { useMemo, useState } from "react"
import {
  DEFAULT_TIER_ORDER,
  TIER_META,
  UPSTREAM_CATEGORIES,
  simulateRoute,
  type PlanTier,
  type SimReplacementRule,
} from "@/lib/omni-data"

const PRESETS = [
  { label: "claude/opus/>4.5/high/fast", value: "claude/opus/>4.5/high/fast" },
  { label: "gemini neon 4 medium", value: "gemini neon 4 medium" },
  { label: "design (category)", value: "design" },
  {
    label: "fallback list (4 models)",
    value: "claude/opus, claude/sonnet, gemini/neon, gpt/astra",
  },
  { label: "open-weight (local-safe)", value: "open-weight" },
]

function familyPillClass(canonical: string): string {
  if (canonical.startsWith("claude/")) return "pill pill-claude"
  if (canonical.startsWith("gpt/")) return "pill pill-openai"
  if (canonical.startsWith("gemini/")) return "pill pill-google"
  return "pill pill-open"
}

export function RoutePlayground({
  mode = "compact",
  initialQuery = "claude/opus/>4.5/high/fast",
}: {
  mode?: "compact" | "full"
  initialQuery?: string
}) {
  const [queryText, setQueryText] = useState(initialQuery)
  const [sessionIndex, setSessionIndex] = useState(0)
  const [failedTargets, setFailedTargets] = useState<string[]>([])
  const [tierOrder, setTierOrder] = useState<PlanTier[]>(DEFAULT_TIER_ORDER)
  const [replacements, setReplacements] = useState<SimReplacementRule[]>([
    {
      id: "redirect-opus-to-neon",
      from: "claude/opus/>4.5/x/y",
      to: "gemini/neon/4/x/y",
      enabled: false,
    },
  ])
  const [newFrom, setNewFrom] = useState("")
  const [newTo, setNewTo] = useState("")

  const selectors = useMemo(
    () =>
      queryText
        .split(/[,\n]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    [queryText]
  )

  const result = useMemo(
    () =>
      simulateRoute({
        selectors,
        tierOrder,
        replacements,
        categories: UPSTREAM_CATEGORIES,
        sessionIndex,
        failedTargets,
      }),
    [selectors, tierOrder, replacements, sessionIndex, failedTargets]
  )

  const moveTier = (idx: number, dir: -1 | 1) => {
    const next = idx + dir
    if (next < 0 || next >= tierOrder.length) return
    const copy = [...tierOrder]
    const tmp = copy[idx]
    copy[idx] = copy[next]
    copy[next] = tmp
    setTierOrder(copy)
  }

  const addRule = () => {
    const f = newFrom.trim()
    const t = newTo.trim()
    if (!f || !t) return
    setReplacements((prev) => [
      ...prev,
      { id: `rule-${prev.length + 1}`, from: f, to: t, enabled: true },
    ])
    setNewFrom("")
    setNewTo("")
  }

  return (
    <div className="pg">
      <div className="pg-head">
        <div>
          <div className="eyebrow">Live Route Simulator</div>
          <div style={{ fontSize: "0.84rem", color: "var(--ink-62)", marginTop: "0.15rem" }}>
            Try slash, space, version range, work category, or comma-separated fallback lists.
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setSessionIndex((n) => n + 1)}
            title="Start a new session to advance equal-tier round-robin"
          >
            <ArrowsClockwise size={14} />
            <span>New session (#{sessionIndex + 1})</span>
          </button>
          {result.selected && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                setFailedTargets((prev) =>
                  result.selected ? [...prev, result.selected.target] : prev
                )
              }
              title="Simulate a provider failure and re-run the list from index 0"
            >
              <WarningCircle size={14} />
              <span>Simulate failure</span>
            </button>
          )}
          {failedTargets.length > 0 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setFailedTargets([])}
            >
              Reset ({failedTargets.length} failed)
            </button>
          )}
        </div>
      </div>

      <div className="pg-body">
        <div className="pg-input-row">
          <input
            aria-label="Canonical model query or fallback list"
            className="pg-input"
            value={queryText}
            onChange={(e) => {
              setQueryText(e.target.value)
              setFailedTargets([])
            }}
            placeholder="claude/opus/>4.5/high/fast or design"
          />
        </div>

        <div className="pg-presets">
          {PRESETS.map((p) => (
            <button
              key={p.value}
              type="button"
              className="pg-preset"
              data-active={queryText.trim() === p.value ? "true" : "false"}
              onClick={() => {
                setQueryText(p.value)
                setFailedTargets([])
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        {mode === "full" && (
          <div className="grid-2">
            {/* Replacement rules power tool */}
            <div className="card-paper" style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
              <div className="eyebrow">Replacement rules (power tool)</div>
              <div style={{ fontSize: "0.82rem", color: "var(--ink-62)" }}>
                Capture variables like <code>x</code> (effort) and <code>y</code> (fast) pass through untouched.
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                {replacements.map((rule) => (
                  <div
                    key={rule.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      padding: "0.45rem 0.6rem",
                      background: "var(--fill-1)",
                      borderRadius: "var(--r-2)",
                      fontSize: "0.8rem",
                    }}
                  >
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        cursor: "pointer",
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={rule.enabled}
                        onChange={(e) =>
                          setReplacements((prev) =>
                            prev.map((r) =>
                              r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                            )
                          )
                        }
                      />
                      <span className="mono" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                        {rule.from} → {rule.to}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="cmd-copy"
                      aria-label={`Remove ${rule.id}`}
                      onClick={() =>
                        setReplacements((prev) => prev.filter((r) => r.id !== rule.id))
                      }
                    >
                      <Trash size={12} />
                    </button>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                <input
                  className="pg-input"
                  style={{ minWidth: "8rem", padding: "0.38rem 0.55rem", fontSize: "0.78rem" }}
                  placeholder="from: claude/opus/>4.5/x/y"
                  value={newFrom}
                  onChange={(e) => setNewFrom(e.target.value)}
                />
                <input
                  className="pg-input"
                  style={{ minWidth: "8rem", padding: "0.38rem 0.55rem", fontSize: "0.78rem" }}
                  placeholder="to: gemini/neon/4/x/y"
                  value={newTo}
                  onChange={(e) => setNewTo(e.target.value)}
                />
                <button type="button" className="btn btn-sm" onClick={addRule}>
                  <Plus size={13} /> Add
                </button>
              </div>
            </div>

            {/* Tier ranking order */}
            <div className="card-paper" style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
              <div className="eyebrow">Plan tier priority</div>
              <div style={{ fontSize: "0.82rem", color: "var(--ink-62)" }}>
                Same-tier accounts round-robin per new session. Reorder tiers below:
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.32rem" }}>
                {tierOrder.map((tier, idx) => (
                  <div
                    key={tier}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      padding: "0.36rem 0.55rem",
                      background: "var(--fill-1)",
                      borderRadius: "var(--r-2)",
                      fontSize: "0.8rem",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "0.55rem" }}>
                      <span className="pixel" style={{ color: "var(--ink-48)", width: "1.2rem" }}>
                        {idx + 1}.
                      </span>
                      <span className="mono" style={{ fontWeight: 600, color: "var(--ink)" }}>
                        {tier}
                      </span>
                      <span style={{ color: "var(--ink-62)", fontSize: "0.76rem" }}>
                        {TIER_META[tier].label}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: "0.25rem" }}>
                      <button
                        type="button"
                        className="cmd-copy"
                        disabled={idx === 0}
                        aria-label={`Move ${tier} up`}
                        onClick={() => moveTier(idx, -1)}
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="cmd-copy"
                        disabled={idx === tierOrder.length - 1}
                        aria-label={`Move ${tier} down`}
                        onClick={() => moveTier(idx, 1)}
                      >
                        <ArrowDown size={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Resolution outcome */}
        {result.selected ? (
          <div className="pg-selected">
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                <span className="eyebrow" style={{ color: "var(--blue)" }}>
                  Selected target
                </span>
                {result.categoryUsed && (
                  <span className="pill pill-accent">category: {result.categoryUsed}</span>
                )}
                {result.selected.rewrittenBy && (
                  <span className="pill pill-accent">
                    rewritten by {result.selected.rewrittenBy}
                  </span>
                )}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
                <span className="pill">{result.selected.tier} tier</span>
                <span className="pill">{result.selected.pluginId}</span>
                {result.selected.fast && (
                  <span className="pill pill-accent">
                    <Lightning size={12} weight="fill" /> fast
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: "0.6rem" }}>
              <span className="mono" style={{ fontSize: "1.02rem", fontWeight: 600, color: "var(--ink)" }}>
                {result.selected.target}
              </span>
              <ArrowRight size={13} style={{ color: "var(--ink-48)" }} />
              <span className={familyPillClass(result.selected.canonical)}>
                {result.selected.canonical}
              </span>
            </div>

            <div style={{ fontSize: "0.82rem", color: "var(--ink-62)" }}>
              Account <strong>{result.selected.accountLabel}</strong> ({result.selected.quotaNote}).{" "}
              {result.candidates.length > 1
                ? `${result.candidates.length - 1} fallback candidate${result.candidates.length === 2 ? "" : "s"} queued in rank order.`
                : "No additional fallback candidates matched."}
            </div>
          </div>
        ) : (
          <div className="pg-error">
            <strong>Resolution error:</strong> {result.error}
          </div>
        )}

        {/* Trace & candidate table */}
        {result.steps.some((s) => s.rewrittenTo || s.note) && (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem", fontSize: "0.8rem", color: "var(--ink-62)" }}>
            {result.steps.map((step, i) => (
              <div key={`${step.selector}-${i}`} style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                <span className="mono" style={{ color: "var(--ink)" }}>
                  {i + 1}. {step.selector}
                </span>
                {step.rewrittenTo && (
                  <span className="mono" style={{ color: "var(--blue)" }}>
                    → {step.rewrittenTo}
                  </span>
                )}
                {step.note && <span style={{ color: "var(--danger-ink)" }}>({step.note})</span>}
              </div>
            ))}
          </div>
        )}

        {result.candidates.length > 0 && (
          <div style={{ overflowX: "auto", background: "var(--paper)", border: "var(--hair) solid var(--line-2)", borderRadius: "var(--r)" }}>
            <table className="pg-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Target</th>
                  <th>Canonical</th>
                  <th>Tier</th>
                  <th>Plugin</th>
                </tr>
              </thead>
              <tbody>
                {result.candidates.slice(0, mode === "full" ? 10 : 5).map((c, idx) => (
                  <tr key={c.target} style={idx === 0 ? { background: "rgba(31, 95, 184, 0.04)" } : undefined}>
                    <td className="pixel" style={{ color: idx === 0 ? "var(--blue)" : "var(--ink-48)" }}>
                      {idx === 0 ? "ACTIVE" : idx + 1}
                    </td>
                    <td className="mono" style={{ color: "var(--ink)" }}>
                      {c.target}
                    </td>
                    <td>
                      <span className={familyPillClass(c.canonical)}>{c.canonical}</span>
                    </td>
                    <td className="mono">{c.tier}</td>
                    <td style={{ color: "var(--ink-62)" }}>{c.pluginId}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {result.skippedUninstalledLocal.length > 0 && (
          <div style={{ fontSize: "0.79rem", color: "var(--ink-62)" }}>
            Skipped uninstalled local model(s):{" "}
            {result.skippedUninstalledLocal.map((m) => (
              <code key={m} style={{ marginRight: "0.35rem" }}>
                {m}
              </code>
            ))}
            — Omni never auto-downloads weights on query.
          </div>
        )}
      </div>
    </div>
  )
}
