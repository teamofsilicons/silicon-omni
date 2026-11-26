import { Fragment, useState } from "react";
import { Activity } from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { EmptyState } from "@teamofsilicons/silicon-ui/empty-state";
import { JsonViewer } from "@teamofsilicons/silicon-ui/json-viewer";
import { SearchField } from "@teamofsilicons/silicon-ui/search-field";
import SegmentedControl from "@teamofsilicons/silicon-ui/segmented-control";
import { Select } from "@teamofsilicons/silicon-ui/select";
import type { RequestTrace, WireEntry } from "../acp";

interface RequestsPageProps {
  traces: RequestTrace[];
  wireLog: WireEntry[];
  onClearWire: () => void;
}

export function RequestsPage({ traces, wireLog, onClearWire }: RequestsPageProps) {
  const [mode, setMode] = useState("server");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const filteredTraces = traces.filter((t) => {
    if (status !== "all" && t.status !== status) return false;
    if (!q) return true;
    return [t.method, t.sessionId, t.accountId, t.model, t.summary, t.error]
      .filter(Boolean)
      .some((v) => String(v).toLowerCase().includes(q));
  });

  const filteredWire = wireLog.filter((item) => {
    if (!q) return true;
    return JSON.stringify(item.frame).toLowerCase().includes(q);
  });

  return (
    <div className="page pageWide">
      <header className="pageHeader">
        <div className="pageHeaderText">
          <h1 className="pageTitle">Requests</h1>
          <p className="pageDesc">
            Inspect persisted Omni turns and live bidirectional ACP JSON-RPC 2.0 frames flowing between this dashboard client and Omni.
          </p>
        </div>
        <div className="pageActions">
          <SegmentedControl
            label="Inspector view"
            value={mode}
            onValueChange={setMode}
            options={[
              { value: "server", label: "Server Traces" },
              { value: "wire", label: `Live ACP Wire (${wireLog.length})` },
            ]}
          />
        </div>
      </header>

      <div className="toolbar">
        <div style={{ flex: 1, minWidth: 240 }}>
          <SearchField
            label="Filter requests"
            placeholder="Search method, session, account, or payload…"
            value={query}
            onValueChange={setQuery}
          />
        </div>
        {mode === "server" ? (
          <div style={{ width: 180 }}>
            <Select
              label="Status"
              value={status}
              onValueChange={setStatus}
              options={[
                { value: "all", label: "All statuses" },
                { value: "ok", label: "ok" },
                { value: "running", label: "running" },
                { value: "cancelled", label: "cancelled" },
                { value: "error", label: "error" },
              ]}
            />
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={onClearWire}>
            Clear Wire Log
          </Button>
        )}
      </div>

      {mode === "server" ? (
        <div className="group">
          {filteredTraces.length === 0 ? (
            <EmptyState
              icon={<Activity size={22} strokeWidth={1.8} />}
              title="No matching server traces"
              description="Requests and agent turns appear here automatically as clients talk to Omni."
            />
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table className="traceTable">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Direction</th>
                    <th>Method</th>
                    <th>Account / Model</th>
                    <th>Status</th>
                    <th>Duration</th>
                    <th>Summary</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTraces.map((t) => {
                    const expanded = expandedId === t.id;
                    const tone =
                      t.status === "ok"
                        ? "success"
                        : t.status === "error"
                          ? "danger"
                          : "warning";
                    return (
                      <Fragment key={t.id}>
                        <tr
                          className="traceRow"
                          onClick={() => setExpandedId(expanded ? null : t.id)}
                        >
                          <td className="mono">
                            {new Date(t.startedAt).toLocaleTimeString()}
                          </td>
                          <td>
                            <Badge tone="neutral" size="sm">
                              {t.direction}
                            </Badge>
                          </td>
                          <td className="mono">{t.method}</td>
                          <td className="mono">
                            {t.accountId ? `${t.accountId}/${t.model ?? ""}` : "—"}
                          </td>
                          <td>
                            <Badge tone={tone} size="sm">
                              {t.status}
                            </Badge>
                          </td>
                          <td className="mono">
                            {t.durationMs != null ? `${t.durationMs}ms` : "…"}
                          </td>
                          <td>{t.error || t.summary}</td>
                        </tr>
                        {expanded && (
                          <tr className="traceExpand">
                            <td colSpan={7}>
                              <div className="rowSub" style={{ marginBottom: 10 }}>
                                trace={t.id} · session={t.sessionId ?? "—"} · stopReason=
                                {t.stopReason ?? "—"}
                                {t.inputTokens != null ? ` · in=${t.inputTokens}` : ""}
                                {t.outputTokens != null ? ` · out=${t.outputTokens}` : ""}
                              </div>
                              <JsonViewer
                                data={t.payload}
                                rootName="payload"
                                defaultExpandDepth={2}
                                maxHeight={320}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="group">
          {filteredWire.length === 0 ? (
            <EmptyState
              icon={<Activity size={22} strokeWidth={1.8} />}
              title="No ACP frames captured"
              description="Every JSON-RPC 2.0 request, response, and notification sent over /acp appears here live."
            />
          ) : (
            <div style={{ display: "grid" }}>
              {filteredWire.map((item, idx) => (
                <div className="row" key={`${item.at}-${idx}`} style={{ alignItems: "flex-start" }}>
                  <div className="rowBody">
                    <div className="eventMeta" style={{ marginBottom: 6 }}>
                      <Badge tone={item.dir === "out" ? "info" : "success"} size="sm">
                        {item.dir === "out" ? "CLIENT → OMNI" : "OMNI → CLIENT"}
                      </Badge>
                      <span>{item.at}</span>
                      <span className="mono">{item.method}</span>
                      <span>
                        {item.id != null ? `id=${item.id}` : "notification"}
                      </span>
                    </div>
                    <JsonViewer
                      data={item.frame}
                      rootName="acp"
                      defaultExpandDepth={1}
                      maxHeight={240}
                      searchable={false}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
