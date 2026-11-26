import type { Metadata } from "next"
import Link from "next/link"
import {
  CATEGORIES_REVISION,
  DEFAULT_TIER_ORDER,
  SAMPLE_FLEET,
  TIER_META,
  UPSTREAM_CATEGORIES,
} from "@/lib/omni-data"
import { CopyCommand } from "../components/CopyCommand"
import { RoutePlayground } from "../components/RoutePlayground"

export const metadata: Metadata = {
  title: "Routing & Categories Workbench — silicon omni",
  description:
    "Interactive 4-key canonical model route simulator, replacement rule tester, plan-tier ladder, and live Omni-maintained work categories.",
}

export default function RoutingPage() {
  return (
    <div className="wrap" style={{ paddingTop: "2.75rem", paddingBottom: "2rem" }}>
      <div className="section-header" style={{ marginBottom: "2rem" }}>
        <div className="eyebrow">Routing Workbench · Categories rev {CATEGORIES_REVISION}</div>
        <h1>Test 4-key queries, replacement rules, tiers, and failover live.</h1>
        <p>
          Everything below runs the exact resolution semantics built into{" "}
          <code>crates/omni-core/src/routing.rs</code>: slash or space 4-key + fast parsing,
          capture-preserving replacement rules, plan-tier ranking, per-session round-robin across
          equal tiers, local-only non-install safety, and restart-from-start failover.
        </p>
      </div>

      <RoutePlayground mode="full" initialQuery="claude/opus/>4.5/high/fast" />

      {/* ----------------------------------------------- WORK CATEGORIES */}
      <section className="section">
        <div className="section-header">
          <div className="eyebrow">Omni-Maintained Work Categories</div>
          <h2>Published at /categories.json with 3-way local merge.</h2>
          <p>
            Run <code>omni route sync</code> or click <strong>Sync Upstream</strong> in your local
            Omni dashboard to pull updates from{" "}
            <a href="/categories.json">
              <code>https://omni.teamofsilicons.com/categories.json</code>
            </a>
            . Unmodified categories fast-forward automatically; customized categories are left
            untouched and flagged only when you want to adopt the new upstream ladder.
          </p>
        </div>

        <div className="grid-3">
          {UPSTREAM_CATEGORIES.map((cat) => (
            <div className="cat-card" key={cat.id}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                <h3>{cat.label}</h3>
                <code>{cat.id}</code>
              </div>
              <p style={{ fontSize: "0.84rem", color: "var(--ink-62)" }}>{cat.description}</p>
              <div className="cat-chain">
                {cat.models.map((m, idx) => (
                  <div className="cat-step" key={m}>
                    <span className="cat-step-n">{idx + 1}</span>
                    <span>{m}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div style={{ marginTop: "1.25rem", maxWidth: "34rem" }}>
          <CopyCommand text="omni route sync && omni route categories" />
        </div>
      </section>

      {/* ------------------------------------------- SIMULATOR FLEET TABLE */}
      <section className="section">
        <div className="section-header">
          <div className="eyebrow">Simulated Local Fleet</div>
          <h2>Accounts powering the playground above.</h2>
          <p>
            Notice how <code>claude-max-a</code> and <code>claude-max-b</code> share the{" "}
            <code>20x</code> tier (so they round-robin per new session), how{" "}
            <code>antigravity-ultra</code> also supplies Claude models, and how{" "}
            <code>ollama/llama-4-maverick</code> is marked uninstalled so Omni skips it without
            attempting a download.
          </p>
        </div>

        <div className="docs-table-wrap">
          <table className="docs-table">
            <thead>
              <tr>
                <th>Account</th>
                <th>Plugin</th>
                <th>Tier</th>
                <th>Canonical Model</th>
                <th>Fast</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {SAMPLE_FLEET.map((m) => (
                <tr key={`${m.accountId}/${m.modelId}`}>
                  <td className="mono" style={{ color: "var(--ink)" }}>
                    {m.accountId}
                  </td>
                  <td>{m.pluginId}</td>
                  <td>
                    <span className="pill">{m.tier}</span>
                  </td>
                  <td className="mono">
                    {m.family}/{m.name}/{m.version}
                  </td>
                  <td>{m.supportsFast ? "yes" : "—"}</td>
                  <td style={{ color: m.installed ? "var(--ink-62)" : "var(--danger-ink)" }}>
                    {m.quotaNote}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: "1.5rem", display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <Link className="btn btn-primary" href="/docs#canonical-addressing">
            Read the full routing specification
          </Link>
          <a className="btn" href="/registry.json">
            Inspect /registry.json
          </a>
        </div>
      </section>

      {/* ------------------------------------------------ TIER DEFINITIONS */}
      <section className="section">
        <div className="section-header">
          <div className="eyebrow">Default Tier Ladder</div>
          <h2>Ranking rules inside any family.</h2>
          <p>
            You can override any account&apos;s detected plan tier or customize the tier order per
            family in the local dashboard or via <code>omni route tier</code>.
          </p>
        </div>
        <div className="tier-ladder">
          {DEFAULT_TIER_ORDER.map((t, i) => (
            <div className="tier-row" key={t}>
              <span className="tier-rank">0{i + 1}</span>
              <span className="tier-name">{t}</span>
              <span className="tier-desc">{TIER_META[t].summary}</span>
              <span className="pill">rank {i + 1}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
