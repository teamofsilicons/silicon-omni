import { RefreshCw, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { EmptyState } from "@teamofsilicons/silicon-ui/empty-state";
import { MetricCard } from "@teamofsilicons/silicon-ui/metric-card";
import { UsageMeter } from "@teamofsilicons/silicon-ui/usage-meter";
import type {
  AccountLimitsReport,
  AccountView,
  HealthInfo,
  InstalledPluginView,
  ModelEntry,
  QuotaMeter,
  RequestTrace,
  SessionSummary,
} from "../acp";

interface OverviewPageProps {
  health: HealthInfo | null;
  plugins: InstalledPluginView[];
  accounts: AccountView[];
  models: ModelEntry[];
  sessions: SessionSummary[];
  traces: RequestTrace[];
  limits: AccountLimitsReport[];
  polling: boolean;
  onPollLimits: () => void;
  onGoAccounts: () => void;
}

function formatCacheFreshness(report: AccountLimitsReport): string | null {
  if (!report.expiresAt && !report.cacheTtlSecs) return null;
  if (report.expiresAt) {
    const secsLeft = Math.round((new Date(report.expiresAt).getTime() - Date.now()) / 1000);
    if (secsLeft > 0) {
      const dur =
        secsLeft >= 60
          ? `${Math.floor(secsLeft / 60)}m ${secsLeft % 60}s`
          : `${secsLeft}s`;
      return report.fromCache ? `Cached · valid ${dur}` : `Fresh · valid ${dur}`;
    }
    return "Cache expired";
  }
  return report.cacheTtlSecs ? `TTL ${report.cacheTtlSecs}s` : null;
}

function MeterRow({ m }: { m: QuotaMeter }) {
  const resetLabel = m.resetAt
    ? `Resets ${new Date(m.resetAt).toLocaleString()}`
    : undefined;
  const scopeTag =
    m.scope?.type === "model"
      ? `model: ${m.scope.model}`
      : m.scope?.type === "surface"
        ? `surface: ${m.scope.surface}`
        : m.scope?.type === "feature"
          ? m.scope.feature
          : undefined;
  const title = m.slot ? `${m.label} (${m.slot})` : m.label;

  const metaChips = (
    <>
      {m.isOverage && (
        <Badge tone="neutral" size="sm">
          Overage
        </Badge>
      )}
      {scopeTag && (
        <Badge tone="info" size="sm">
          {scopeTag}
        </Badge>
      )}
      {m.state === "idle" && (
        <Badge tone="neutral" size="sm">
          Idle
        </Badge>
      )}
      {m.state === "exhausted" && (
        <Badge tone="danger" size="sm">
          Exhausted
        </Badge>
      )}
      {m.state === "locked" && (
        <Badge tone="danger" size="sm">
          Locked
        </Badge>
      )}
    </>
  );

  const breakdownLine =
    m.breakdown && m.breakdown.length > 0 ? (
      <div className="meterMeta">
        Breakdown:{" "}
        {m.breakdown
          .map((r) => `${r.label} ${Math.round(r.percent)}%`)
          .join(" · ")}
      </div>
    ) : null;

  if (m.kind === "unlimited") {
    return (
      <div className="meterBlock">
        <div className="meterHeader">
          <span>{title}</span>
          <div className="rowControls">
            {metaChips}
            <Badge tone="success" size="sm">
              Unlimited{m.unit === "local" ? " (local)" : ""}
            </Badge>
          </div>
        </div>
      </div>
    );
  }

  if (m.kind === "pay_as_you_go") {
    return (
      <div className="meterBlock">
        <div className="meterHeader">
          <span>{title}</span>
          <div className="rowControls">
            {metaChips}
            <Badge tone="neutral" size="sm">
              Pay-as-you-go
            </Badge>
          </div>
        </div>
      </div>
    );
  }

  if (m.kind === "rate_limit" || m.kind === "rate") {
    const dim = (m.rateDimension || m.unit || "req").toUpperCase();
    const text =
      m.limit != null
        ? m.remaining != null
          ? `${Math.round(m.remaining)} / ${Math.round(m.limit)} ${dim} left`
          : `${Math.round(m.limit)} ${dim} ceiling`
        : dim;
    return (
      <div className="meterBlock">
        <div className="meterHeader">
          <span>{title}</span>
          <div className="rowControls">
            {metaChips}
            <Badge tone="info" size="sm">
              {text}
            </Badge>
          </div>
        </div>
        {resetLabel && <div className="meterMeta">{resetLabel}</div>}
      </div>
    );
  }

  if (m.state === "disabled") {
    const capText =
      m.limit != null && m.unit === "usd"
        ? `$${(m.used ?? 0).toFixed(2)} / $${m.limit.toFixed(2)} cap`
        : undefined;
    const reason = m.statusReason?.replace(/_/g, " ");
    return (
      <div className="meterBlock">
        <div className="meterHeader">
          <span>{title}</span>
          <div className="rowControls">
            {metaChips}
            <Badge tone="neutral" size="sm">
              Disabled{reason ? ` · ${reason}` : ""}
            </Badge>
          </div>
        </div>
        {capText && <div className="meterMeta">{capText}</div>}
      </div>
    );
  }

  if (m.unit === "usd" && m.used != null && m.limit != null && m.limit > 0) {
    return (
      <div className="meterBlock">
        <UsageMeter
          label={title}
          segments={[{ id: m.id, label: "Used", value: m.used }]}
          limit={m.limit}
          unit="USD"
          decimals={2}
          warnAt={0.8}
        />
        <div className="meterHeader">
          <div className="meterMeta">
            {resetLabel || (m.remaining != null ? `$${m.remaining.toFixed(2)} remaining` : "")}
          </div>
          <div className="rowControls">{metaChips}</div>
        </div>
        {breakdownLine}
      </div>
    );
  }

  if (m.unit === "usd" && (m.remaining != null || m.used != null)) {
    const labelVal =
      m.remaining != null
        ? `$${m.remaining.toFixed(2)} remaining`
        : `$${(m.used ?? 0).toFixed(2)} used`;
    return (
      <div className="meterBlock">
        <div className="meterHeader">
          <span>{title}</span>
          <div className="rowControls">
            {metaChips}
            <Badge tone="info" size="sm">
              {labelVal}
            </Badge>
          </div>
        </div>
        {resetLabel && <div className="meterMeta">{resetLabel}</div>}
      </div>
    );
  }

  if (m.usedRatio != null) {
    const pct = Math.round(m.usedRatio * 100);
    return (
      <div className="meterBlock">
        <UsageMeter
          label={title}
          segments={[{ id: m.id, label: "Used", value: pct }]}
          limit={100}
          unit="%"
          decimals={0}
          warnAt={0.75}
        />
        {(resetLabel || scopeTag || m.state === "idle" || m.isOverage) && (
          <div className="meterHeader">
            <div className="meterMeta">
              {resetLabel || (m.state === "idle" ? "Window not yet started" : "")}
            </div>
            <div className="rowControls">{metaChips}</div>
          </div>
        )}
        {breakdownLine}
      </div>
    );
  }

  return (
    <div className="meterBlock">
      <div className="meterHeader">
        <span>{title}</span>
        <div className="rowControls">
          {metaChips}
          <Badge tone="neutral" size="sm">
            {m.kind.replace(/_/g, " ")}
          </Badge>
        </div>
      </div>
      {resetLabel && <div className="meterMeta">{resetLabel}</div>}
    </div>
  );
}

export function OverviewPage({
  health,
  plugins,
  accounts,
  models,
  sessions,
  traces,
  limits,
  polling,
  onPollLimits,
  onGoAccounts,
}: OverviewPageProps) {
  const authedCount = accounts.filter((a) => a.auth?.status === "authenticated").length;
  const readyPlugins = plugins.filter((p) => p.health.ready).length;
  const warmHarnesses = health?.warmHarnesses ?? 0;
  const sleepMins = health?.sleepAfterSecs ? Math.round(health.sleepAfterSecs / 60) : 10;

  return (
    <div className="page">
      <header className="pageHeader">
        <div className="pageHeaderText">
          <h1 className="pageTitle">Overview</h1>
          <p className="pageDesc">
            Independent Omni background daemon ({health?.powerState === "sleeping" ? "sleeping" : "active"}
            {" · "}
            {warmHarnesses} warm {warmHarnesses === 1 ? "harness" : "harnesses"}
            {sleepMins > 0 ? ` · sleeps after ${sleepMins}m idle` : ""}).
          </p>
        </div>
        <div className="pageActions">
          <Button variant="secondary" size="sm" loading={polling} onClick={onPollLimits}>
            <RefreshCw size={15} strokeWidth={2} />
            Refresh Limits
          </Button>
        </div>
      </header>

      <div className="metricsGrid">
        <MetricCard
          label="Plugins"
          value={plugins.length}
          context={`${readyPlugins} ready`}
        />
        <MetricCard
          label="Accounts"
          value={accounts.length}
          context={`${authedCount} authenticated`}
        />
        <MetricCard
          label="Models"
          value={models.length}
          context="Addressable targets"
        />
        <MetricCard
          label="Sessions"
          value={sessions.length}
          context={`${traces.length} logged requests`}
        />
      </div>

      <section className="section">
        <div className="sectionHeader">
          <div>
            <h2 className="sectionTitle">Usage Limits</h2>
            <p className="sectionDesc">
              Rolling subscription windows, model-group pools, overage caps, prepaid balances, and local unlimited capacity.
            </p>
          </div>
        </div>

        {limits.length === 0 ? (
          <div className="group">
            <EmptyState
              icon={<Users size={22} strokeWidth={1.8} />}
              title="No accounts configured yet"
              description="Add an isolated account for Claude Code, Codex, Antigravity, Pi, OpenCode, or Mock to monitor quotas and run sessions."
              action={
                <Button variant="primary" size="sm" onClick={onGoAccounts}>
                  Manage Accounts
                </Button>
              }
            />
          </div>
        ) : (
          <div style={{ display: "grid", gap: 16 }}>
            {limits.map((report) => (
              <div className="accountCard" key={report.accountId}>
                <div className="accountHead">
                  <div className="rowBody">
                    <div className="rowTitle">
                      <span>{report.accountId}</span>
                      <Badge
                        tone={report.authenticated ? "success" : "warning"}
                        size="sm"
                        icon={report.authenticated ? <ShieldCheck size={12} /> : undefined}
                      >
                        {report.authenticated ? "Authenticated" : "Unauthenticated"}
                      </Badge>
                      {report.plan?.displayName && (
                        <Badge tone="neutral" size="sm">
                          {report.plan.displayName}
                        </Badge>
                      )}
                      {(() => {
                        const freshness = formatCacheFreshness(report);
                        return freshness ? (
                          <Badge tone={report.fromCache ? "neutral" : "info"} size="sm">
                            {freshness}
                          </Badge>
                        ) : null;
                      })()}
                    </div>
                    <div className="rowSub">{report.pluginId}</div>
                  </div>
                </div>

                {report.meters.length === 0 ? (
                  <div className="row">
                    <div className="rowDesc">
                      {report.error || "No quota meters reported for this account."}
                    </div>
                  </div>
                ) : (
                  report.meters.map((m) => <MeterRow key={m.id} m={m} />)
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
