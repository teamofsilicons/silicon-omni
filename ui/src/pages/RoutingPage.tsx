import { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CloudDownload,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { Input } from "@teamofsilicons/silicon-ui/input";
import type {
  AccountLimitsReport,
  AccountView,
  CategoriesSyncReport,
  FamilyRoutingPolicy,
  ModelEntry,
  PlanTier,
  ReplacementRule,
  RouteResolution,
  RoutingConfig,
  WorkCategory,
} from "../acp";
import { SwitchingSection } from "../components/SwitchingSection";

const ALL_TIERS: PlanTier[] = ["20x", "10x", "team", "1x", "local", "api"];
const TIER_LABELS: Record<PlanTier, string> = {
  "20x": "20x Plan",
  "10x": "10x Plan",
  team: "Team Plan",
  "1x": "1x Plan",
  local: "Local",
  api: "API Requests",
};

interface RoutingPageProps {
  routing: RoutingConfig | null;
  accounts: AccountView[];
  models: ModelEntry[];
  limits: AccountLimitsReport[];
  onSaveRouting: (next: RoutingConfig) => Promise<void>;
  onResolveRoute: (query: string) => Promise<RouteResolution>;
  onSyncCategories: (url?: string) => Promise<CategoriesSyncReport>;
  onResetCategory: (categoryId: string) => Promise<void>;
}

function moveItem<T>(arr: T[], idx: number, delta: number): T[] {
  const target = idx + delta;
  if (target < 0 || target >= arr.length) return arr;
  const copy = [...arr];
  const [item] = copy.splice(idx, 1);
  copy.splice(target, 0, item);
  return copy;
}

export function RoutingPage({
  routing,
  accounts,
  models,
  limits,
  onSaveRouting,
  onResolveRoute,
  onSyncCategories,
  onResetCategory,
}: RoutingPageProps) {
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncReport, setSyncReport] = useState<CategoriesSyncReport | null>(null);

  // Live Route Tester state
  const [testInput, setTestInput] = useState("claude/opus/>4.5/high/fast");
  const [testing, setTesting] = useState(false);
  const [resolution, setResolution] = useState<RouteResolution | null>(null);

  // Add model selector input per category
  const [catDrafts, setCatDrafts] = useState<Record<string, string>>({});
  const [newCatId, setNewCatId] = useState("");
  const [newCatLabel, setNewCatLabel] = useState("");
  const [newCatModels, setNewCatModels] = useState("");
  const [showNewCat, setShowNewCat] = useState(false);

  // Replacement rule draft
  const [ruleFrom, setRuleFrom] = useState("");
  const [ruleTo, setRuleTo] = useState("");
  const [ruleNote, setRuleNote] = useState("");

  // Selected family for family-specific policy customization
  const discoveredFamilies = useMemo(() => {
    const set = new Set<string>(["claude", "gemini", "gpt", "kimi", "deepseek", "qwen", "llama"]);
    if (routing) {
      Object.keys(routing.families).forEach((f) => set.add(f));
    }
    models.forEach((m) => {
      if (m.canonical?.family) set.add(m.canonical.family);
    });
    return Array.from(set);
  }, [routing, models]);

  const [selectedFamily, setSelectedFamily] = useState("claude");

  if (!routing) {
    return (
      <div className="page">
        <header className="pageHeader">
          <div className="pageHeaderText">
            <h1 className="pageTitle">Routing</h1>
            <p className="pageDesc">Loading routing configuration over ACP…</p>
          </div>
        </header>
      </div>
    );
  }

  /** The caller of onSaveRouting shows the error. False = not saved. */
  const commit = async (updater: (draft: RoutingConfig) => RoutingConfig): Promise<boolean> => {
    setSaving(true);
    try {
      const cloned: RoutingConfig = JSON.parse(JSON.stringify(routing));
      const next = updater(cloned);
      await onSaveRouting(next);
      return true;
    } catch {
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async (queryStr?: string) => {
    const q = (queryStr ?? testInput).trim();
    if (!q) return;
    setTesting(true);
    try {
      const res = await onResolveRoute(q);
      setResolution(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      const rep = await onSyncCategories();
      setSyncReport(rep);
    } finally {
      setSyncing(false);
    }
  };

  const categoriesList = Object.values(routing.categories);
  const newFamilyPolicy = (family: string): FamilyRoutingPolicy => ({
    family,
    tierOrder: routing.defaultTierOrder?.length ? [...routing.defaultTierOrder] : [...ALL_TIERS],
    pinnedAccounts: [],
    disabledAccounts: [],
    fallbackModels: [],
  });
  const currentFamilyPolicy = routing.families[selectedFamily] ?? newFamilyPolicy(selectedFamily);

  const handleAddCategory = async () => {
    const id = newCatId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-");
    if (!id) return;
    const list = newCatModels
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const cat: WorkCategory = {
      id,
      label: newCatLabel.trim() || id,
      description: "Custom user-defined category.",
      models: list,
      maintained: false,
    };
    const ok = await commit((cfg) => {
      cfg.categories[id] = cat;
      return cfg;
    });
    if (!ok) return;
    setNewCatId("");
    setNewCatLabel("");
    setNewCatModels("");
    setShowNewCat(false);
  };

  const handleAddRule = async () => {
    const from = ruleFrom.trim();
    const to = ruleTo.trim();
    if (!from || !to) return;
    const rule: ReplacementRule = {
      id: `rule-${Date.now().toString(36)}`,
      from,
      to,
      enabled: true,
      note: ruleNote.trim() || undefined,
    };
    const ok = await commit((cfg) => {
      cfg.replacements = [...cfg.replacements, rule];
      return cfg;
    });
    if (!ok) return;
    setRuleFrom("");
    setRuleTo("");
    setRuleNote("");
  };

  return (
    <div className="page">
      <header className="pageHeader">
        <div className="pageHeaderText">
          <h1 className="pageTitle">Routing &amp; Categories</h1>
          <p className="pageDesc">
            Address models predictably with 4 keys (<code>family/name/version/effort</code> + <code>fast</code>),
            choose how Omni switches between accounts, rank subscription tiers (<code>20x &gt; 10x &gt; team &gt; 1x &gt; local &gt; api</code>),
            customize work categories, and define power-tool replacement rules.
          </p>
        </div>
        <div className="pageActions">
          <Button variant="secondary" size="sm" disabled={syncing} onClick={() => void handleSync()}>
            <CloudDownload size={15} strokeWidth={2} />
            {syncing ? "Syncing…" : "Sync Upstream"}
          </Button>
        </div>
      </header>

      {/* 1. Live Route Tester */}
      <section className="section">
        <div className="sectionHead">
          <h2 className="sectionTitle">Live Route Resolver</h2>
          <p className="sectionSub">
            Test any canonical selector, work category, or comma-separated fallback list against your live accounts and rules.
          </p>
        </div>
        <div className="group" style={{ padding: 16, display: "grid", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 320px" }}>
              <Input
                label="Route query or category"
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleTest();
                }}
                placeholder="claude/opus/>4.5/high/fast  or  design  or  claude/opus, gemini/neon, gpt/astra"
              />
            </div>
            <Button variant="primary" size="sm" disabled={testing} onClick={() => void handleTest()}>
              <Play size={14} strokeWidth={2} />
              {testing ? "Resolving…" : "Resolve"}
            </Button>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {[
              "design",
              "code",
              "fast",
              "claude/opus/>4.5/high/fast",
              "gemini neon 4 medium",
              "claude/opus, claude/sonnet, gemini/neon, gpt/astra",
            ].map((sample) => (
              <button
                key={sample}
                type="button"
                className="kbdHint"
                style={{ cursor: "pointer", padding: "3px 8px" }}
                onClick={() => {
                  setTestInput(sample);
                  void handleTest(sample);
                }}
              >
                {sample}
              </button>
            ))}
          </div>

          {resolution && (
            <div
              style={{
                borderTop: "1px solid var(--border)",
                paddingTop: 12,
                display: "grid",
                gap: 10,
              }}
            >
              {resolution.matched && resolution.selected ? (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Badge tone="success" size="sm">
                      Matched
                    </Badge>
                    <code style={{ fontWeight: 600 }}>{resolution.selected.spec}</code>
                    <Badge tone="info" size="sm">
                      {TIER_LABELS[resolution.selected.tier] ?? resolution.selected.tier}
                    </Badge>
                    <Badge tone="neutral" size="sm">
                      effort: {resolution.selected.effort ?? "medium"}
                    </Badge>
                    {resolution.selected.fastMode && (
                      <Badge tone="warning" size="sm">
                        fast
                      </Badge>
                    )}
                    {resolution.selected.rewrittenBy && (
                      <Badge tone="warning" size="sm">
                        rewritten: {resolution.selected.rewrittenBy}
                      </Badge>
                    )}
                    {resolution.selected.switchReason && (
                      <Badge tone="warning" size="sm">
                        switched: {resolution.selected.switchReason}
                      </Badge>
                    )}
                  </div>
                  {resolution.candidates.length > 1 && (
                    <div style={{ display: "grid", gap: 4 }}>
                      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                        Full failover order ({resolution.candidates.length} candidates — restarts from #1 on failure):
                      </div>
                      <div style={{ display: "grid", gap: 4 }}>
                        {resolution.candidates.slice(0, 8).map((c, i) => (
                          <div
                            key={`${c.spec}-${i}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              fontSize: 12.5,
                              padding: "4px 8px",
                              borderRadius: 6,
                              background: i === 0 ? "var(--surface-muted)" : "transparent",
                            }}
                          >
                            <span className="mono" style={{ color: "var(--text-muted)", width: 20 }}>
                              {i + 1}.
                            </span>
                            <code style={{ flex: 1 }}>{c.spec}</code>
                            {c.usedPercent != null && (
                              <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{c.usedPercent}% used</span>
                            )}
                            <Badge tone="neutral" size="sm">
                              {c.tier}
                            </Badge>
                            <span style={{ color: "var(--text-muted)", fontSize: 12 }}>
                              {c.effort ?? "medium"}
                              {c.fastMode ? " · fast" : ""}
                            </span>
                            {!c.healthy && (
                              <Badge tone="danger" size="sm">
                                exhausted
                              </Badge>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <Badge tone="danger" size="sm">
                    No Match
                  </Badge>
                  <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                    {resolution.error || "No available model matched this route."}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Sync report banner */}
      {syncReport && (
        <section className="section">
          <div className="group" style={{ padding: 14, display: "grid", gap: 8 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <Check size={15} />
                <strong style={{ fontSize: 13.5 }}>
                  Synced upstream categories ({syncReport.revision})
                </strong>
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  {syncReport.sourceUrl}
                </span>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setSyncReport(null)}>
                Dismiss
              </Button>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {syncReport.results.map((r) => (
                <Badge
                  key={r.id}
                  tone={
                    r.outcome === "conflict_kept_local"
                      ? "warning"
                      : r.outcome === "unchanged" || r.outcome === "kept_local"
                        ? "neutral"
                        : "success"
                  }
                  size="sm"
                >
                  {r.id}: {r.outcome.replace(/_/g, " ")}
                </Badge>
              ))}
            </div>
          </div>
        </section>
      )}

      <SwitchingSection
        routing={routing}
        accounts={accounts}
        models={models}
        limits={limits}
        families={discoveredFamilies}
        newFamilyPolicy={newFamilyPolicy}
        saving={saving}
        commit={commit}
        onResolveRoute={onResolveRoute}
      />

      {/* 2. Work Categories */}
      <section className="section">
        <div
          className="sectionHead"
          style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}
        >
          <div>
            <h2 className="sectionTitle">Work Categories</h2>
            <p className="sectionSub">
              Omni-maintained task ladders (<code>design</code>, <code>code</code>, <code>research</code>,{" "}
              <code>fast</code>, <code>economy</code>, <code>open-weight</code>). Edit freely — upstream updates
              3-way merge when clean and leave your local edits untouched on conflict.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setShowNewCat((v) => !v)}>
            <Plus size={14} strokeWidth={2} />
            New Category
          </Button>
        </div>

        {showNewCat && (
          <div className="group" style={{ padding: 14, marginBottom: 12, display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <Input
                label="Category slug"
                value={newCatId}
                onChange={(e) => setNewCatId(e.target.value)}
                placeholder="Category slug (e.g. writing)"
              />
              <Input
                label="Display name"
                value={newCatLabel}
                onChange={(e) => setNewCatLabel(e.target.value)}
                placeholder="Display name (e.g. Writing)"
              />
            </div>
            <Input
              label="Ordered selectors"
              value={newCatModels}
              onChange={(e) => setNewCatModels(e.target.value)}
              placeholder="Comma-separated models (e.g. claude/opus/latest/high, gemini/neon/latest/high)"
            />
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <Button variant="ghost" size="sm" onClick={() => setShowNewCat(false)}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" disabled={saving || !newCatId.trim()} onClick={() => void handleAddCategory()}>
                Create Category
              </Button>
            </div>
          </div>
        )}

        <div style={{ display: "grid", gap: 12 }}>
          {categoriesList.map((cat) => {
            const hasConflict = Boolean(routing.upstreamConflicts?.[cat.id]);
            const draft = catDrafts[cat.id] ?? "";
            return (
              <div className="accountCard" key={cat.id}>
                <div className="accountHead">
                  <div className="rowBody">
                    <div className="rowTitle">
                      <span>{cat.label}</span>
                      <Badge tone="neutral" size="sm">
                        {cat.id}
                      </Badge>
                      {cat.maintained && (
                        <Badge tone="info" size="sm">
                          Omni-maintained
                        </Badge>
                      )}
                      {hasConflict && (
                        <Badge tone="warning" size="sm">
                          Upstream update available (local kept)
                        </Badge>
                      )}
                    </div>
                    <div className="rowSub">{cat.description}</div>
                  </div>
                  <div className="rowControls">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setTestInput(cat.id);
                        void handleTest(cat.id);
                      }}
                    >
                      <Play size={13} />
                      Test
                    </Button>
                    {(cat.maintained || hasConflict) && (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={saving}
                        onClick={() => void onResetCategory(cat.id)}
                      >
                        <RotateCcw size={13} />
                        {hasConflict ? "Adopt Upstream" : "Reset"}
                      </Button>
                    )}
                    {!cat.maintained && (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        onClick={() =>
                          void commit((cfg) => {
                            delete cfg.categories[cat.id];
                            return cfg;
                          })
                        }
                      >
                        <Trash2 size={14} />
                      </Button>
                    )}
                  </div>
                </div>

                <div style={{ display: "grid", gap: 6, marginTop: 10 }}>
                  {cat.models.map((sel, idx) => (
                    <div
                      key={`${cat.id}-${idx}-${sel}`}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        padding: "6px 10px",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 8,
                        background: "var(--surface)",
                      }}
                    >
                      <span className="mono" style={{ fontSize: 12, color: "var(--text-muted)", width: 22 }}>
                        #{idx + 1}
                      </span>
                      <code style={{ flex: 1, fontSize: 13 }}>{sel}</code>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving || idx === 0}
                        aria-label="Move up"
                        onClick={() =>
                          void commit((cfg) => {
                            cfg.categories[cat.id].models = moveItem(cfg.categories[cat.id].models, idx, -1);
                            return cfg;
                          })
                        }
                      >
                        <ArrowUp size={13} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving || idx === cat.models.length - 1}
                        aria-label="Move down"
                        onClick={() =>
                          void commit((cfg) => {
                            cfg.categories[cat.id].models = moveItem(cfg.categories[cat.id].models, idx, 1);
                            return cfg;
                          })
                        }
                      >
                        <ArrowDown size={13} />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={saving}
                        aria-label="Remove selector"
                        onClick={() =>
                          void commit((cfg) => {
                            cfg.categories[cat.id].models = cfg.categories[cat.id].models.filter(
                              (_, i) => i !== idx
                            );
                            return cfg;
                          })
                        }
                      >
                        <Trash2 size={13} />
                      </Button>
                    </div>
                  ))}

                  <div style={{ display: "flex", gap: 8, marginTop: 4, alignItems: "flex-end" }}>
                    <div style={{ flex: 1 }}>
                      <Input
                        label="Add selector"
                        value={draft}
                        onChange={(e) => setCatDrafts((prev) => ({ ...prev, [cat.id]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && draft.trim()) {
                            const val = draft.trim();
                            setCatDrafts((prev) => ({ ...prev, [cat.id]: "" }));
                            void commit((cfg) => {
                              cfg.categories[cat.id].models.push(val);
                              return cfg;
                            });
                          }
                        }}
                        placeholder="Add selector (e.g. claude/opus/5.5/high or gemini/neon/4/high)"
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={saving || !draft.trim()}
                      onClick={() => {
                        const val = draft.trim();
                        if (!val) return;
                        setCatDrafts((prev) => ({ ...prev, [cat.id]: "" }));
                        void commit((cfg) => {
                          cfg.categories[cat.id].models.push(val);
                          return cfg;
                        });
                      }}
                    >
                      <Plus size={14} />
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. Replacement Rules (Power Tool) */}
      <section className="section">
        <div className="sectionHead">
          <h2 className="sectionTitle">Replacement Rules</h2>
          <p className="sectionSub">
            Power tool: redirect matching model queries transparently while preserving captured variables like effort (<code>x</code>) and fast toggle (<code>y</code>). Example:{" "}
            <code>claude/opus/&gt;4.5/x/y</code> &rarr; <code>gemini/neon/4/x/y</code>.
          </p>
        </div>
        <div className="group" style={{ padding: 16, display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, alignItems: "flex-end" }}>
            <Input
              label="Match pattern (from)"
              value={ruleFrom}
              onChange={(e) => setRuleFrom(e.target.value)}
              placeholder="From pattern (e.g. claude/opus/>4.5/x/y)"
            />
            <Input
              label="Redirect target (to)"
              value={ruleTo}
              onChange={(e) => setRuleTo(e.target.value)}
              placeholder="Redirect to (e.g. gemini/neon/4/x/y)"
            />
            <Button
              variant="primary"
              size="sm"
              disabled={saving || !ruleFrom.trim() || !ruleTo.trim()}
              onClick={() => void handleAddRule()}
            >
              <Sparkles size={14} />
              Add Rule
            </Button>
          </div>
          <Input
            label="Note (optional)"
            value={ruleNote}
            onChange={(e) => setRuleNote(e.target.value)}
            placeholder="Optional note (e.g. Route Opus 4.5+ to Gemini Neon while quota resets)"
          />

          {routing.replacements.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-muted)", paddingTop: 4 }}>
              No replacement rules active. All queries resolve directly to their requested model family.
            </div>
          ) : (
            <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              {routing.replacements.map((rule) => (
                <div
                  key={rule.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "8px 10px",
                    border: "1px solid var(--border-subtle)",
                    borderRadius: 8,
                    opacity: rule.enabled ? 1 : 0.6,
                  }}
                >
                  <div style={{ flex: 1, display: "grid", gap: 2 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <code>{rule.from}</code>
                      <span style={{ color: "var(--text-muted)" }}>&rarr;</span>
                      <code style={{ fontWeight: 600 }}>{rule.to}</code>
                    </div>
                    {rule.note && (
                      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{rule.note}</span>
                    )}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    onClick={() =>
                      void commit((cfg) => {
                        const target = cfg.replacements.find((r) => r.id === rule.id);
                        if (target) target.enabled = !target.enabled;
                        return cfg;
                      })
                    }
                  >
                    {rule.enabled ? "Enabled" : "Disabled"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving}
                    onClick={() =>
                      void commit((cfg) => {
                        cfg.replacements = cfg.replacements.filter((r) => r.id !== rule.id);
                        return cfg;
                      })
                    }
                  >
                    <Trash2 size={14} />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 4. Family Tier Order & Account Tier Overrides */}
      <section className="section">
        <div className="sectionHead">
          <h2 className="sectionTitle">Family Tiers &amp; Account Overrides</h2>
          <p className="sectionSub">
            Arrange tier priority per model family (default: <code>20x &gt; 10x &gt; team &gt; 1x &gt; local &gt; api</code>).
            Auto switching picks between accounts in the same tier. No cross-model fallback occurs by default.
          </p>
        </div>

        <div className="group" style={{ padding: 16, display: "grid", gap: 16 }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <span style={{ fontSize: 12.5, color: "var(--text-muted)", marginRight: 4 }}>Family:</span>
            {discoveredFamilies.map((fam) => (
              <Button
                key={fam}
                variant={selectedFamily === fam ? "primary" : "secondary"}
                size="sm"
                onClick={() => setSelectedFamily(fam)}
              >
                {fam}
              </Button>
            ))}
          </div>

          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>
              Tier ranking for <code>{selectedFamily}</code> (highest priority left &rarr; lowest right):
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {currentFamilyPolicy.tierOrder.map((tier, idx) => (
                <div
                  key={`${selectedFamily}-${tier}`}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                    padding: "5px 8px",
                    border: "1px solid var(--border)",
                    borderRadius: 8,
                    background: "var(--surface)",
                  }}
                >
                  <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    {idx + 1}.
                  </span>
                  <strong style={{ fontSize: 12.5 }}>{TIER_LABELS[tier] ?? tier}</strong>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving || idx === 0}
                    aria-label="Move tier higher"
                    onClick={() =>
                      void commit((cfg) => {
                        const pol = cfg.families[selectedFamily] ?? { ...currentFamilyPolicy };
                        pol.tierOrder = moveItem(pol.tierOrder, idx, -1);
                        cfg.families[selectedFamily] = pol;
                        return cfg;
                      })
                    }
                  >
                    <ArrowLeft size={12} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={saving || idx === currentFamilyPolicy.tierOrder.length - 1}
                    aria-label="Move tier lower"
                    onClick={() =>
                      void commit((cfg) => {
                        const pol = cfg.families[selectedFamily] ?? { ...currentFamilyPolicy };
                        pol.tierOrder = moveItem(pol.tierOrder, idx, 1);
                        cfg.families[selectedFamily] = pol;
                        return cfg;
                      })
                    }
                  >
                    <ArrowRight size={12} />
                  </Button>
                </div>
              ))}
            </div>
          </div>

          {accounts.length > 0 && (
            <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14, display: "grid", gap: 8 }}>
              <div style={{ fontSize: 13, fontWeight: 500 }}>Account Plan Tier Overrides</div>
              <div style={{ display: "grid", gap: 6 }}>
                {accounts.map((acct) => {
                  const override = routing.accountTierOverrides[acct.id];
                  const detectedTier = models.find((m) => m.accountId === acct.id)?.planTier;
                  return (
                    <div
                      key={acct.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        padding: "6px 10px",
                        border: "1px solid var(--border-subtle)",
                        borderRadius: 8,
                        flexWrap: "wrap",
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <code style={{ fontWeight: 600 }}>{acct.id}</code>
                        <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
                          {acct.label} ({acct.pluginId})
                        </span>
                        {!override && detectedTier && (
                          <Badge tone="neutral" size="sm">
                            auto: {detectedTier}
                          </Badge>
                        )}
                      </div>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                        <Button
                          variant={!override ? "primary" : "ghost"}
                          size="sm"
                          disabled={saving}
                          onClick={() =>
                            void commit((cfg) => {
                              delete cfg.accountTierOverrides[acct.id];
                              return cfg;
                            })
                          }
                        >
                          Auto
                        </Button>
                        {ALL_TIERS.map((tier) => (
                          <Button
                            key={tier}
                            variant={override === tier ? "primary" : "ghost"}
                            size="sm"
                            disabled={saving}
                            onClick={() =>
                              void commit((cfg) => {
                                cfg.accountTierOverrides[acct.id] = tier;
                                return cfg;
                              })
                            }
                          >
                            {tier}
                          </Button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
