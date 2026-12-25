import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { Input } from "@teamofsilicons/silicon-ui/input";
import { NumberField } from "@teamofsilicons/silicon-ui/number-field";
import { RadioCards } from "@teamofsilicons/silicon-ui/radio-cards";
import { Select } from "@teamofsilicons/silicon-ui/select";
import { Switch } from "@teamofsilicons/silicon-ui/switch";
import type {
  AccountLimitsReport,
  AccountView,
  FamilyRoutingPolicy,
  ModelEntry,
  RouteResolution,
  RoutingConfig,
  SwitchAlgorithm,
  SwitchStrategy,
} from "../acp";

const STRATEGIES: { id: SwitchStrategy; label: string; description: string }[] = [
  { id: "round_robin", label: "Round robin", description: "Accounts take turns, one per new session." },
  { id: "most_left", label: "Most quota left", description: "Start on the account that has used the least." },
  { id: "drain_first", label: "One at a time", description: "Stay on one account until its switch point, then use the next." },
  { id: "reset_soonest", label: "Resets soonest", description: "Use the quota that resets first, before it is lost." },
  { id: "weighted", label: "Weighted", description: "Give each account the share of sessions you choose." },
  { id: "least_busy", label: "Least busy", description: "Start on the account running the fewest turns." },
];

const EVERY_FAMILY = "*";
const SAME_AS_DEFAULT = "*";
const ANY_LIMIT = "any";
const SAME_MODEL = "same";
const OTHER_DESTINATION = "*";

const HINT = { margin: "2px 0 0", fontSize: 12.5, color: "var(--text-secondary)" };

type Settings = Pick<
  SwitchAlgorithm,
  "switchAtPercent" | "windowSecs" | "acrossTiers" | "accountOrder" | "weights"
>;

function windowLabel(secs: number): string {
  if (secs === 604_800) return "Weekly limit";
  if (secs % 86_400 === 0) return secs === 86_400 ? "Daily limit" : `${secs / 86_400}-day limit`;
  return `${Math.round(secs / 3600)}-hour limit`;
}

function usageText(report?: AccountLimitsReport): string {
  const meters = (report?.meters ?? []).filter(
    (m) =>
      !m.isOverage && m.usedRatio != null && m.scope?.type !== "surface" && m.scope?.type !== "feature",
  );
  if (!meters.length) return "No usage reported yet";
  return `Now used: ${meters.map((m) => `${m.label} ${Math.floor(m.usedRatio! * 100)}%`).join(", ")}`;
}

interface SwitchingSectionProps {
  routing: RoutingConfig;
  accounts: AccountView[];
  models: ModelEntry[];
  limits: AccountLimitsReport[];
  families: string[];
  newFamilyPolicy: (family: string) => FamilyRoutingPolicy;
  saving: boolean;
  /** Resolves to false when the daemon refused the change. */
  commit: (updater: (draft: RoutingConfig) => RoutingConfig) => Promise<boolean>;
  onResolveRoute: (query: string) => Promise<RouteResolution>;
}

export function SwitchingSection({
  routing,
  accounts,
  models,
  limits,
  families,
  newFamilyPolicy,
  saving,
  commit,
  onResolveRoute,
}: SwitchingSectionProps) {
  const [scope, setScope] = useState(EVERY_FAMILY);
  const [newName, setNewName] = useState<string | null>(null);
  const [newBase, setNewBase] = useState<string>("round_robin");
  // Unsaved settings by algorithm id, so looking at another algorithm does not lose them.
  const [drafts, setDrafts] = useState<Record<string, Partial<Settings>>>({});

  const family = scope === EVERY_FAMILY ? null : scope;
  const familyChoice = family ? routing.families[family]?.switchAlgorithm : undefined;
  const active = routing.switchAlgorithms[familyChoice ?? routing.switchAlgorithm];
  const custom = Object.values(routing.switchAlgorithms).filter(
    (a) => !STRATEGIES.some((s) => s.id === a.id),
  );
  const ownChoice = Object.values(routing.families).filter(
    (p) => p.switchAlgorithm && p.switchAlgorithm !== routing.switchAlgorithm,
  );
  const strategyLabel = (id: SwitchStrategy) => STRATEGIES.find((s) => s.id === id)?.label ?? id;
  const tierRank = (id: string) => {
    const tier = routing.accountTierOverrides[id] ?? models.find((m) => m.accountId === id)?.planTier;
    const rank = tier ? routing.defaultTierOrder.indexOf(tier) : -1;
    return rank < 0 ? routing.defaultTierOrder.length : rank;
  };
  const byTier = accounts.map((a) => a.id).sort((a, b) => tierRank(a) - tierRank(b) || a.localeCompare(b));

  const choose = (cfg: RoutingConfig, id: string | undefined) => {
    if (!family) {
      if (id) cfg.switchAlgorithm = id;
      return cfg;
    }
    cfg.families[family] ??= newFamilyPolicy(family);
    cfg.families[family].switchAlgorithm = id;
    return cfg;
  };

  const createId = (newName ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  const nameTaken = createId in routing.switchAlgorithms;

  const create = async () => {
    // A name without Latin letters or digits gives no readable id.
    const id = createId || `custom_${Date.now().toString(36)}`;
    const ok = await commit((cfg) => {
      cfg.switchAlgorithms[id] = { ...cfg.switchAlgorithms[newBase], id, label: newName!.trim() };
      return choose(cfg, id);
    });
    if (ok) setNewName(null);
  };

  const remove = (id: string) =>
    commit((cfg) => {
      delete cfg.switchAlgorithms[id];
      if (cfg.switchAlgorithm === id) cfg.switchAlgorithm = "round_robin";
      for (const policy of Object.values(cfg.families)) {
        if (policy.switchAlgorithm === id) delete policy.switchAlgorithm;
      }
      return cfg;
    });

  return (
    <section className="section">
      <div className="toolbar">
        <div>
          <h2 className="sectionTitle">Auto switching</h2>
          <p className="sectionSub">
            How Omni picks an account when several can do the job, and when it moves to another one.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setNewBase(active?.id ?? "round_robin");
            setNewName((v) => (v === null ? "" : null));
          }}
        >
          <Plus size={14} strokeWidth={2} />
          New custom algorithm
        </Button>
      </div>

      {newName !== null && (
        <div className="group" style={{ padding: 16, display: "grid", gap: 12 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
            <Input
              label="Name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Claude first, then Codex"
              error={nameTaken ? "That name is already used" : undefined}
            />
            <Select
              label="Copy settings from"
              value={newBase}
              onValueChange={setNewBase}
              options={Object.values(routing.switchAlgorithms).map((a) => ({ value: a.id, label: a.label }))}
            />
          </div>
          <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
            <Button variant="ghost" size="sm" onClick={() => setNewName(null)}>
              Cancel
            </Button>
            <Button size="sm" disabled={saving || !newName.trim() || nameTaken} onClick={() => void create()}>
              Create and use
            </Button>
          </div>
        </div>
      )}

      <div className="group" style={{ padding: 16, display: "grid", gap: 16 }}>
        <div style={{ maxWidth: 320 }}>
          <Select
            label="Use for"
            value={scope}
            onValueChange={setScope}
            options={[
              { value: EVERY_FAMILY, label: "All models" },
              ...families.map((f) => ({
                value: f,
                label: routing.families[f]?.switchAlgorithm ? `${f} models (own choice)` : `${f} models`,
              })),
            ]}
          />
        </div>
        <RadioCards
          aria-label="Switching algorithm"
          minColumnWidth={210}
          disabled={saving}
          value={family && !familyChoice ? SAME_AS_DEFAULT : active?.id}
          onValueChange={(id) => void commit((cfg) => choose(cfg, id === SAME_AS_DEFAULT ? undefined : id))}
          options={[
            ...(family
              ? [
                  {
                    value: SAME_AS_DEFAULT,
                    label: "Same as all models",
                    description: `Now ${routing.switchAlgorithms[routing.switchAlgorithm]?.label}.`,
                  },
                ]
              : []),
            ...STRATEGIES.map((s) => ({
              value: s.id,
              label: s.id === "round_robin" ? `${s.label} (default)` : s.label,
              description: s.description,
            })),
            ...custom.map((a) => ({
              value: a.id,
              label: a.label,
              description: `Yours. Based on ${strategyLabel(a.strategy).toLowerCase()}, ${a.rules.length} ${
                a.rules.length === 1 ? "rule" : "rules"
              }.`,
            })),
          ]}
        />
        {!family && ownChoice.length > 0 && (
          <p style={HINT}>
            Not used for{" "}
            {ownChoice
              .map((p) => `${p.family} models, which use ${routing.switchAlgorithms[p.switchAlgorithm!]?.label}`)
              .join(", or for ")}
            .
          </p>
        )}
      </div>

      {active && (
        <AlgorithmEditor
          key={active.id}
          algorithm={active}
          accounts={accounts}
          models={models}
          limits={limits}
          byTier={byTier}
          draft={drafts[active.id] ?? {}}
          setDraft={(draft) => setDrafts((all) => ({ ...all, [active.id]: draft }))}
          onResolveRoute={onResolveRoute}
          saving={saving}
          onSave={(patch) =>
            commit((cfg) => {
              Object.assign(cfg.switchAlgorithms[active.id], patch);
              return cfg;
            })
          }
          onDelete={custom.includes(active) ? () => void remove(active.id) : undefined}
        />
      )}
    </section>
  );
}

interface AlgorithmEditorProps {
  algorithm: SwitchAlgorithm;
  accounts: AccountView[];
  models: ModelEntry[];
  limits: AccountLimitsReport[];
  /** Account ids in the order plan tiers give them. */
  byTier: string[];
  draft: Partial<Settings>;
  setDraft: (draft: Partial<Settings>) => void;
  onResolveRoute: (query: string) => Promise<RouteResolution>;
  saving: boolean;
  onSave: (patch: Partial<SwitchAlgorithm>) => Promise<boolean>;
  onDelete?: () => void;
}

function AlgorithmEditor({
  algorithm,
  accounts,
  models,
  limits,
  byTier,
  draft,
  setDraft,
  onResolveRoute,
  saving,
  onSave,
  onDelete,
}: AlgorithmEditorProps) {
  const settings: SwitchAlgorithm = { ...algorithm, ...draft };
  const edit = (patch: Partial<Settings>) => setDraft({ ...draft, ...patch });

  const [account, setAccount] = useState("");
  const [percent, setPercent] = useState(80);
  const [ruleWindow, setRuleWindow] = useState(ANY_LIMIT);
  const [toAccount, setToAccount] = useState("");
  const [toModel, setToModel] = useState(SAME_MODEL);
  const [toQuery, setToQuery] = useState("");
  const [toError, setToError] = useState<string>();

  const accountOptions = accounts.map((a) => ({
    value: a.id,
    label: a.label && a.label !== a.id ? `${a.label} (${a.id})` : a.id,
  }));
  const windows = new Set([18_000, 604_800, ...(algorithm.windowSecs ? [algorithm.windowSecs] : [])]);
  for (const meter of limits.flatMap((r) => r.meters)) {
    if (meter.windowSecs && !meter.isOverage) windows.add(meter.windowSecs);
  }
  const windowOptions = (automatic: string) => [
    { value: ANY_LIMIT, label: automatic },
    ...[...windows].sort((a, b) => a - b).map((w) => ({ value: String(w), label: windowLabel(w) })),
  ];
  const toWindow = (value: string) => (value === ANY_LIMIT ? undefined : Number(value));

  const ordered = [...settings.accountOrder, ...byTier.filter((id) => !settings.accountOrder.includes(id))];
  const move = (index: number, delta: number) => {
    const next = [...ordered];
    [next[index], next[index + delta]] = [next[index + delta], next[index]];
    edit({ accountOrder: next });
  };

  const destination =
    toAccount === OTHER_DESTINATION ? toQuery.trim() : toModel === SAME_MODEL ? toAccount : toModel;

  const addRule = async () => {
    if (toAccount === OTHER_DESTINATION) {
      const route = await onResolveRoute(destination).catch(() => null);
      if (route && !route.matched) {
        setToError("No signed-in account offers this. Check the spelling.");
        return;
      }
    }
    const ok = await onSave({
      rules: [
        ...algorithm.rules,
        {
          id: `rule-${Date.now().toString(36)}`,
          enabled: true,
          account,
          usedPercent: percent,
          windowSecs: toWindow(ruleWindow),
          to: destination,
        },
      ],
    });
    if (ok) {
      setAccount("");
      setToAccount("");
      setToModel(SAME_MODEL);
      setToQuery("");
    }
  };

  return (
    <div className="group" style={{ padding: 16, display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <div className="rowTitle">{algorithm.label} settings</div>
          <p style={HINT}>
            They apply everywhere this algorithm is used. To change one model family only, give it a custom algorithm.
          </p>
        </div>
        {onDelete && (
          <Button variant="ghost" size="sm" disabled={saving} onClick={onDelete}>
            <Trash2 size={14} />
            Delete
          </Button>
        )}
      </div>

      <div
        style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 16, alignItems: "start" }}
      >
        <NumberField
          label="Leave an account at"
          suffix="% used"
          min={1}
          max={100}
          largeStep={10}
          value={settings.switchAtPercent}
          onValueChange={(switchAtPercent) => edit({ switchAtPercent })}
          description="100% means only when it runs out."
        />
        <Select
          label="Limit that counts"
          value={settings.windowSecs ? String(settings.windowSecs) : ANY_LIMIT}
          onValueChange={(v) => edit({ windowSecs: toWindow(v) })}
          options={windowOptions(algorithm.strategy === "reset_soonest" ? "Automatic" : "Whichever is fullest")}
        />
      </div>
      <Switch
        label="Treat all plan tiers the same"
        checked={settings.acrossTiers}
        onCheckedChange={(acrossTiers) => edit({ acrossTiers })}
      />

      {algorithm.strategy === "weighted" && accounts.length > 0 && (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ fontSize: 13, fontWeight: 500 }}>Share of new sessions (0 = backup only)</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))", gap: 12 }}>
            {accountOptions.map((a) => (
              <NumberField
                key={a.value}
                size="sm"
                label={a.label}
                min={0}
                max={100}
                value={settings.weights[a.value] ?? 1}
                onValueChange={(w) => edit({ weights: { ...settings.weights, [a.value]: w } })}
              />
            ))}
          </div>
        </div>
      )}

      {algorithm.strategy === "drain_first" && ordered.length > 1 && (
        <div style={{ display: "grid", gap: 6 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, fontWeight: 500 }}>
            {settings.accountOrder.length
              ? "Accounts are used in this order"
              : "Best plan tier first. Move an account to set your own order"}
            {settings.accountOrder.length > 0 && (
              <Button variant="link" size="sm" onClick={() => edit({ accountOrder: [] })}>
                Use plan tiers again
              </Button>
            )}
          </div>
          {ordered.map((id, i) => (
            <div key={id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span className="mono" style={{ fontSize: 12, color: "var(--text-muted)", width: 22 }}>
                {i + 1}.
              </span>
              <code style={{ flex: 1, fontSize: 13 }}>{id}</code>
              <Button variant="ghost" size="sm" disabled={i === 0} aria-label={`Move ${id} up`} onClick={() => move(i, -1)}>
                <ArrowUp size={13} />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={i === ordered.length - 1}
                aria-label={`Move ${id} down`}
                onClick={() => move(i, 1)}
              >
                <ArrowDown size={13} />
              </Button>
            </div>
          ))}
        </div>
      )}

      {Object.keys(draft).length > 0 && (
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft({})}>
            Discard
          </Button>
          <Button
            size="sm"
            disabled={saving}
            onClick={() => void onSave(draft).then((ok) => ok && setDraft({}))}
          >
            Save settings
          </Button>
        </div>
      )}

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 14, display: "grid", gap: 12 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 500 }}>Your rules</div>
          <p style={HINT}>
            Rules come first. When several match, the highest percentage wins. Running sessions move before their next
            message and keep their history.
          </p>
        </div>

        {algorithm.rules.map((rule) => (
          <div
            key={rule.id}
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
              padding: "8px 10px",
              border: "1px solid var(--border-subtle)",
              borderRadius: 8,
            }}
          >
            <div style={{ flex: "1 1 260px", fontSize: 13.5, opacity: rule.enabled ? 1 : 0.6 }}>
              When <code>{rule.account}</code> has used <strong>{rule.usedPercent}%</strong>
              {rule.windowSecs ? ` of its ${windowLabel(rule.windowSecs).toLowerCase()}` : ""}, switch to{" "}
              <code>{rule.to}</code>
              {accounts.some((a) => a.id === rule.to) && ", same model if it has it"}
              {!accounts.some((a) => a.id === rule.account) && (
                <>
                  {" "}
                  <Badge tone="warning" size="sm">
                    account not found
                  </Badge>
                </>
              )}
            </div>
            <Switch
              aria-label={`Rule for ${rule.account} at ${rule.usedPercent}%`}
              checked={rule.enabled}
              disabled={saving}
              onCheckedChange={(enabled) =>
                void onSave({ rules: algorithm.rules.map((r) => (r.id === rule.id ? { ...r, enabled } : r)) })
              }
            />
            <Button
              variant="ghost"
              size="sm"
              disabled={saving}
              aria-label="Delete rule"
              onClick={() => void onSave({ rules: algorithm.rules.filter((r) => r.id !== rule.id) })}
            >
              <Trash2 size={14} />
            </Button>
          </div>
        ))}

        {accounts.length === 0 ? (
          <p className="sectionSub">Add an account first, then you can write rules for it.</p>
        ) : (
          <>
            <div
              style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12, alignItems: "start" }}
            >
              <Select
                label="When"
                placeholder="Choose an account"
                value={account}
                onValueChange={setAccount}
                options={accountOptions}
                description={account ? usageText(limits.find((l) => l.accountId === account)) : undefined}
              />
              <NumberField
                label="has used"
                suffix="%"
                min={1}
                max={100}
                largeStep={10}
                value={percent}
                onValueChange={setPercent}
              />
              <Select
                label="of"
                value={ruleWindow}
                onValueChange={setRuleWindow}
                options={windowOptions("Its fullest limit")}
              />
              <Select
                label="switch to"
                placeholder="Choose where to go"
                value={toAccount}
                onValueChange={(v) => {
                  setToAccount(v);
                  setToModel(SAME_MODEL);
                }}
                options={[
                  ...accountOptions,
                  { value: OTHER_DESTINATION, label: "A model or work category" },
                ]}
              />
              {toAccount === OTHER_DESTINATION ? (
                <Input
                  label="Model or category"
                  value={toQuery}
                  onChange={(e) => {
                    setToQuery(e.target.value);
                    setToError(undefined);
                  }}
                  error={toError}
                  placeholder="gpt/astra or code"
                />
              ) : (
                toAccount && (
                  <Select
                    label="using"
                    value={toModel}
                    onValueChange={setToModel}
                    options={[
                      { value: SAME_MODEL, label: "Same model if it has it", disabled: toAccount === account },
                      ...models
                        .filter((m) => m.accountId === toAccount)
                        .map((m) => ({ value: m.spec, label: m.model.name })),
                    ]}
                  />
                )
              )}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <Button
                size="sm"
                disabled={saving || !account || !destination || destination === account}
                onClick={() => void addRule()}
              >
                <Plus size={14} />
                Add rule
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
