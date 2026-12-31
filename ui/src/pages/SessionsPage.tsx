import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Archive,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FolderOpen,
  GitFork,
  Layers,
  MessageSquare,
  Plus,
  Search,
  Send,
  Settings2,
  Square,
  Trash2,
  Wrench,
  Zap,
} from "lucide-react";
import { Badge } from "@teamofsilicons/silicon-ui/badge";
import { Button } from "@teamofsilicons/silicon-ui/button";
import { Dialog, DialogContent } from "@teamofsilicons/silicon-ui/dialog";
import { EmptyState } from "@teamofsilicons/silicon-ui/empty-state";
import { Input } from "@teamofsilicons/silicon-ui/input";
import { Select } from "@teamofsilicons/silicon-ui/select";
import { Textarea } from "@teamofsilicons/silicon-ui/textarea";
import type {
  AccountView,
  CanonicalEvent,
  CustomModelHint,
  EffortFallbackEntry,
  FsListDirsResult,
  ModelEntry,
  ProviderModelCapabilities,
  SessionDetail,
  SessionSummary,
} from "../acp";
import { FolderPickerDialog } from "../components/FolderPickerDialog";

export interface LiveStreamState {
  active: boolean;
  thinking: boolean;
  thoughtText: string;
  text: string;
  tools: string[];
}

interface SessionsPageProps {
  accounts: AccountView[];
  models: ModelEntry[];
  modelProviders: ProviderModelCapabilities[];
  sessions: SessionSummary[];
  defaultCwd: string;
  selectedSessionId: string | null;
  detail: SessionDetail | null;
  liveStream: LiveStreamState;
  onSelectSession: (id: string) => void;
  onListDirs: (path: string, showHidden: boolean) => Promise<FsListDirsResult>;
  onCreateSession: (opts: {
    sessionId?: string;
    cwd: string;
    model?: string;
    effort?: string;
    fastMode?: boolean;
    permissionMode: string;
    deliveryMode: string;
    systemPromptMode: "overwrite" | "append";
    systemPrompt?: string;
    mcpServers: unknown[];
  }) => Promise<void>;
  onApplyConfig: (
    sessionId: string,
    cfg: {
      newSessionId?: string;
      title?: string;
      fallbackTargets?: string;
      model?: string;
      effort?: string;
      fastMode?: boolean;
      permissionMode?: string;
      deliveryMode?: string;
      systemPrompt?: string;
      systemPromptMode?: string;
      cwd?: string;
    }
  ) => Promise<void>;
  onForkSession: (sessionId: string) => Promise<void>;
  onArchiveSession: (sessionId: string, archive: boolean) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onSendPrompt: (sessionId: string, text: string) => void;
  onCancel: (sessionId: string) => void;
}

interface ProviderGroup {
  accountId: string;
  accountLabel: string;
  pluginId: string;
  models: ModelEntry[];
  allowsCustomModels: boolean;
  customModelHints: CustomModelHint[];
}

const DEFAULT_EFFORT = "__default__";

const CANONICAL_EFFORT_STEPS = [
  { value: "", label: "Default", shortLabel: "Default", hint: "Model default" },
  { value: "none", label: "No thinking", shortLabel: "Off", hint: "Disable reasoning" },
  { value: "low", label: "Low", shortLabel: "Low", hint: "Light reasoning" },
  { value: "medium", label: "Medium", shortLabel: "Med", hint: "Balanced reasoning" },
  { value: "high", label: "High", shortLabel: "High", hint: "Deep reasoning" },
  { value: "xhigh", label: "XHigh", shortLabel: "XHigh", hint: "Extended reasoning" },
  { value: "max", label: "Max", shortLabel: "Max", hint: "Maximum reasoning budget" },
] as const;

function formatEffortLabel(level: string): string {
  switch (level) {
    case "":
      return "Default";
    case "none":
    case "off":
      return "No thinking";
    case "low":
      return "Low";
    case "medium":
      return "Medium";
    case "high":
      return "High";
    case "xhigh":
      return "XHigh";
    case "max":
      return "Max";
    default:
      return level;
  }
}

function formatEffortShort(level: string): string {
  switch (level) {
    case "":
      return "Default";
    case "none":
    case "off":
      return "Off";
    case "low":
      return "Low";
    case "medium":
      return "Med";
    case "high":
      return "High";
    case "xhigh":
      return "XHigh";
    case "max":
      return "Max";
    default:
      return level;
  }
}

function lookupEffortEntry(
  model: ModelEntry | null | undefined,
  requested: string
): EffortFallbackEntry | null {
  if (!requested || !model?.model.effortMap?.length) return null;
  const norm = requested === "off" ? "none" : requested;
  return model.model.effortMap.find((e) => e.requested === norm) ?? null;
}

function folderBasename(p: string): string {
  if (!p || p === ".") return ".";
  if (p === "/") return "/";
  const parts = p.replace(/\/+$/, "").split("/");
  return parts[parts.length - 1] || p;
}

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function groupProviders(
  models: ModelEntry[],
  accounts: AccountView[],
  modelProviders: ProviderModelCapabilities[]
): ProviderGroup[] {
  const capsByAccount = new Map<string, ProviderModelCapabilities>();
  for (const cap of modelProviders) {
    capsByAccount.set(cap.accountId, cap);
  }

  const byAccount = new Map<string, ProviderGroup>();
  const ensureGroup = (accountId: string, accountLabel: string, pluginId: string): ProviderGroup => {
    let g = byAccount.get(accountId);
    if (!g) {
      const cap = capsByAccount.get(accountId);
      g = {
        accountId,
        accountLabel: cap?.accountLabel || accountLabel || accountId,
        pluginId: cap?.pluginId || pluginId,
        models: [],
        allowsCustomModels: Boolean(cap?.allowsCustomModels),
        customModelHints: cap?.customModelHints ?? [],
      };
      byAccount.set(accountId, g);
    }
    return g;
  };

  for (const cap of modelProviders) {
    ensureGroup(cap.accountId, cap.accountLabel, cap.pluginId);
  }
  for (const m of models) {
    const g = ensureGroup(m.accountId, m.accountLabel, m.pluginId);
    g.models.push(m);
  }
  for (const a of accounts) {
    if (a.enabled) {
      ensureGroup(a.id, a.label, a.pluginId);
    }
  }
  return Array.from(byAccount.values());
}

const MAX_VISIBLE_MODELS = 80;

/**
 * Two-step Provider -> Model selector rendered as two calm floating menus
 * (Account/Provider menu first, then Model menu strictly scoped to that provider).
 * Supports both closed catalogs and open-ended / private custom model IDs
 * (e.g. OpenRouter private models, :nitro/:floor variants, custom Ollama tags).
 */
function TwoStepModelMenus({
  providers,
  selectedSpec,
  onSelectSpec,
  placement = "up",
  disabled = false,
}: {
  providers: ProviderGroup[];
  selectedSpec: string;
  onSelectSpec: (spec: string) => void;
  placement?: "up" | "down";
  disabled?: boolean;
}) {
  const [openMenu, setOpenMenu] = useState<"provider" | "model" | null>(null);
  const [pendingAccountId, setPendingAccountId] = useState<string | null>(null);
  const [modelFilter, setModelFilter] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const closeMenus = () => {
    setOpenMenu(null);
    setPendingAccountId(null);
  };

  useEffect(() => {
    if (!openMenu) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setPendingAccountId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setPendingAccountId(null);
      }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);

  const parsedAccountId = selectedSpec.includes("/")
    ? selectedSpec.slice(0, selectedSpec.indexOf("/"))
    : "";
  const parsedModelId = selectedSpec.includes("/")
    ? selectedSpec.slice(selectedSpec.indexOf("/") + 1)
    : "";

  const effectiveAccountId = pendingAccountId ?? parsedAccountId;

  const activeProvider =
    providers.find((p) => p.accountId === effectiveAccountId) ??
    providers.find((p) => p.models.length > 0 || p.allowsCustomModels) ??
    providers[0] ??
    null;

  const providerModels = activeProvider?.models ?? [];
  const isViewingSelectedProvider = activeProvider?.accountId === parsedAccountId;
  const activeModel = isViewingSelectedProvider
    ? providerModels.find((m) => m.spec === selectedSpec) ?? null
    : null;
  const isCustomSelected = Boolean(isViewingSelectedProvider && parsedModelId && !activeModel);

  const trimmedQuery = modelFilter.trim();

  const filteredModels = useMemo(() => {
    const q = trimmedQuery.toLowerCase();
    if (!q) return providerModels;
    return providerModels.filter(
      (m) =>
        m.model.name.toLowerCase().includes(q) ||
        m.model.id.toLowerCase().includes(q)
    );
  }, [providerModels, trimmedQuery]);

  const exactListed = useMemo(() => {
    if (!trimmedQuery) return null;
    const q = trimmedQuery.toLowerCase();
    return providerModels.find((m) => m.model.id.toLowerCase() === q) ?? null;
  }, [providerModels, trimmedQuery]);

  const allowsCustom = Boolean(activeProvider?.allowsCustomModels);
  const customHints = activeProvider?.customModelHints ?? [];
  const prefixHints = customHints.filter((h) => h.prefix.length > 0);
  const canSubmitCustom = Boolean(
    activeProvider &&
      allowsCustom &&
      trimmedQuery.length > 0 &&
      !trimmedQuery.endsWith("/") &&
      !exactListed
  );
  const hasOpenRouterHint = prefixHints.some((h) => h.prefix === "openrouter/");
  const matchesKnownPrefix = prefixHints.some((h) => trimmedQuery.startsWith(h.prefix));
  const showOpenRouterShortcut = canSubmitCustom && hasOpenRouterHint && !matchesKnownPrefix;
  const visibleModels = filteredModels.slice(0, MAX_VISIBLE_MODELS);

  const commitSpec = (spec: string) => {
    onSelectSpec(spec);
    closeMenus();
  };

  const applyHintPrefix = (prefix: string) => {
    setModelFilter((prev) => {
      const stripped = prefixHints.reduce(
        (acc, h) => (h.prefix && acc.startsWith(h.prefix) ? acc.slice(h.prefix.length) : acc),
        prev.trimStart()
      );
      return `${prefix}${stripped}`;
    });
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
    });
  };

  const providerLabel = activeProvider
    ? activeProvider.accountLabel
    : parsedAccountId || "Select provider";

  const modelLabel = activeModel
    ? activeModel.model.name
    : isViewingSelectedProvider && parsedModelId
    ? parsedModelId
    : allowsCustom
    ? "Pick or type model"
    : providerModels.length
    ? "Select model"
    : "No models";

  return (
    <div className="twoStepPicker" ref={rootRef}>
      {/* Step 1: Provider / Account menu */}
      <div className="pickerAnchor">
        <button
          type="button"
          className={`pickerTrigger ${openMenu === "provider" ? "open" : ""}`}
          disabled={disabled || providers.length === 0}
          onClick={() => {
            setModelFilter("");
            if (openMenu === "provider") {
              closeMenus();
            } else {
              setPendingAccountId(null);
              setOpenMenu("provider");
            }
          }}
          aria-haspopup="listbox"
          aria-expanded={openMenu === "provider"}
          title="Step 1: Choose account / provider"
        >
          <Layers size={13} strokeWidth={2} className="pickerIcon" />
          <span className="pickerTriggerText">{providerLabel}</span>
          <ChevronDown size={13} strokeWidth={2} className="pickerCaret" />
        </button>

        {openMenu === "provider" && (
          <div className={`pickerMenu ${placement}`} role="listbox" aria-label="Providers">
            <div className="pickerMenuHead">Provider / Account</div>
            <div className="pickerMenuList">
              {providers.map((p) => {
                const isActive = activeProvider?.accountId === p.accountId;
                const unavailable = p.models.length === 0 && !p.allowsCustomModels;
                const countLabel =
                  p.models.length === 0
                    ? p.allowsCustomModels
                      ? "any model"
                      : "no models"
                    : p.allowsCustomModels
                    ? `${p.models.length} + custom`
                    : `${p.models.length}`;
                return (
                  <button
                    key={p.accountId}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    disabled={unavailable}
                    className={`pickerOption ${isActive ? "selected" : ""}`}
                    onClick={() => {
                      if (unavailable) return;
                      // Single closed-catalog model: switch immediately.
                      if (p.models.length === 1 && !p.allowsCustomModels) {
                        commitSpec(p.models[0].spec);
                        return;
                      }
                      // Multiple models or open-ended custom catalog: flow into Step 2 without
                      // firing a premature switch until the user chooses or types the target model.
                      setPendingAccountId(p.accountId);
                      setModelFilter("");
                      setOpenMenu("model");
                    }}
                  >
                    <div className="pickerOptionMain">
                      <span className="pickerOptionTitle">{p.accountLabel}</span>
                      <span className="pickerOptionSub">
                        {p.accountId} · {p.pluginId}
                      </span>
                    </div>
                    <div className="pickerOptionRight">
                      <span className={`pickerCount ${p.allowsCustomModels ? "pickerCountCustom" : ""}`}>
                        {countLabel}
                      </span>
                      {isActive && <Check size={14} strokeWidth={2.2} />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ChevronRight size={13} strokeWidth={2} className="pickerSep" aria-hidden="true" />

      {/* Step 2: Model menu scoped to selected provider */}
      <div className="pickerAnchor">
        <button
          type="button"
          className={`pickerTrigger ${openMenu === "model" ? "open" : ""}`}
          disabled={disabled || (!allowsCustom && providerModels.length === 0)}
          onClick={() => {
            setModelFilter("");
            if (openMenu === "model") {
              closeMenus();
            } else {
              setOpenMenu("model");
            }
          }}
          aria-haspopup="listbox"
          aria-expanded={openMenu === "model"}
          title={
            isCustomSelected
              ? `Custom model ID: ${selectedSpec}`
              : `Step 2: Choose model on ${providerLabel}`
          }
        >
          <Cpu size={13} strokeWidth={2} className="pickerIcon" />
          <span className="pickerTriggerText">{modelLabel}</span>
          {isCustomSelected && <span className="pickerCustomTag">custom</span>}
          <ChevronDown size={13} strokeWidth={2} className="pickerCaret" />
        </button>

        {openMenu === "model" && (
          <div className={`pickerMenu pickerMenuWide ${placement}`} role="listbox" aria-label="Models">
            <div className="pickerMenuHead">
              <span>{activeProvider?.accountLabel} models</span>
              <span className="mono">
                {allowsCustom
                  ? providerModels.length > 0
                    ? `${providerModels.length} + custom`
                    : "any model"
                  : providerModels.length}
              </span>
            </div>
            {(providerModels.length > 6 || allowsCustom) && (
              <div className="pickerSearchWrap">
                <Search size={13} strokeWidth={2} className="pickerIcon" />
                <input
                  ref={searchInputRef}
                  type="text"
                  className="pickerSearchInput"
                  placeholder={
                    allowsCustom
                      ? "Search or type any model ID…"
                      : "Filter models…"
                  }
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (exactListed) {
                        commitSpec(exactListed.spec);
                      } else if (canSubmitCustom && activeProvider) {
                        commitSpec(`${activeProvider.accountId}/${trimmedQuery}`);
                      } else if (filteredModels.length === 1) {
                        commitSpec(filteredModels[0].spec);
                      }
                    }
                  }}
                  autoFocus
                />
              </div>
            )}
            {allowsCustom && customHints.length > 0 && (
              <div className="pickerHintRow">
                {prefixHints.length > 0 ? (
                  <>
                    <span className="pickerHintLabel">Prefix:</span>
                    {prefixHints.map((h) => (
                      <button
                        key={`${h.prefix}:${h.label}`}
                        type="button"
                        className={`pickerHintChip ${trimmedQuery.startsWith(h.prefix) ? "active" : ""}`}
                        title={`${h.label} — e.g. ${h.placeholder}`}
                        onClick={() => applyHintPrefix(h.prefix)}
                      >
                        {h.prefix}
                      </button>
                    ))}
                  </>
                ) : (
                  <span className="pickerHintLabel">
                    Any custom ID supported · e.g. <code>{customHints[0].placeholder}</code>
                  </span>
                )}
              </div>
            )}
            <div className="pickerMenuList">
              {canSubmitCustom && activeProvider && (
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="pickerOption pickerCustomOption"
                  onClick={() => commitSpec(`${activeProvider.accountId}/${trimmedQuery}`)}
                >
                  <div className="pickerOptionMain">
                    <span className="pickerOptionTitle">Use custom model</span>
                    <span className="pickerOptionSub">{trimmedQuery}</span>
                  </div>
                  <div className="pickerOptionRight">
                    <span className="pickerEnterKey">Enter</span>
                  </div>
                </button>
              )}
              {showOpenRouterShortcut && activeProvider && (
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="pickerOption pickerCustomOption"
                  onClick={() =>
                    commitSpec(`${activeProvider.accountId}/openrouter/${trimmedQuery}`)
                  }
                >
                  <div className="pickerOptionMain">
                    <span className="pickerOptionTitle">Use via OpenRouter</span>
                    <span className="pickerOptionSub">openrouter/{trimmedQuery}</span>
                  </div>
                  <div className="pickerOptionRight">
                    <span className="pickerCustomTag">openrouter</span>
                  </div>
                </button>
              )}
              {visibleModels.length === 0 ? (
                canSubmitCustom ? (
                  <div className="pickerMoreNote">
                    Not in discovered catalog — press Enter to use as a custom / private model ID.
                  </div>
                ) : (
                  <div className="pickerEmpty">
                    {allowsCustom
                      ? providerModels.length === 0
                        ? "Type any custom or private model ID above and press Enter"
                        : "No listed models match — type any custom ID and press Enter"
                      : "No matching models"}
                  </div>
                )
              ) : (
                <>
                  {visibleModels.map((m) => {
                    const isActive = m.spec === selectedSpec;
                    return (
                      <button
                        key={m.spec}
                        type="button"
                        role="option"
                        aria-selected={isActive}
                        className={`pickerOption ${isActive ? "selected" : ""}`}
                        onClick={() => commitSpec(m.spec)}
                      >
                        <div className="pickerOptionMain">
                          <span className="pickerOptionTitle">{m.model.name}</span>
                          <span className="pickerOptionSub">{m.model.id}</span>
                        </div>
                        <div className="pickerOptionRight">
                          {m.model.supportsFastMode && (
                            <span
                              className="modelFastBadge"
                              title={m.model.fastModeNote || "Supports Fast mode"}
                            >
                              <Zap size={10} strokeWidth={2.2} />
                              fast
                            </span>
                          )}
                          {isActive && <Check size={14} strokeWidth={2.2} />}
                        </div>
                      </button>
                    );
                  })}
                  {filteredModels.length > MAX_VISIBLE_MODELS && (
                    <div className="pickerMoreNote">
                      Showing {MAX_VISIBLE_MODELS} of {filteredModels.length} models — type to
                      filter{allowsCustom ? " or enter any custom ID" : ""}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Model-agnostic Thinking Effort selector (`Default`, `No thinking`, `Low`..`Max`).
 * Reads `activeModel.model.effortMap` so every step clearly displays whether it is
 * natively supported or what effective level the selected model falls back to.
 */
function ThinkingEffortMenu({
  selectedEffort,
  activeModel,
  onSelectEffort,
  placement = "up",
  disabled = false,
}: {
  selectedEffort: string;
  activeModel: ModelEntry | null;
  onSelectEffort: (effort: string) => void;
  placement?: "up" | "down";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const normalized = selectedEffort === "off" ? "none" : selectedEffort;
  const activeEntry = lookupEffortEntry(activeModel, normalized);
  const hasFallback = Boolean(activeEntry && !activeEntry.supported);

  const triggerText = normalized ? formatEffortLabel(normalized) : "Thinking";
  const triggerTitle = activeEntry
    ? activeEntry.supported
      ? `Thinking effort: ${formatEffortLabel(normalized)} (natively supported)`
      : activeEntry.note ||
        `Requested ${formatEffortLabel(normalized)}; ${activeModel?.model.name ?? "model"} falls back to ${formatEffortLabel(activeEntry.effective)}`
    : "Choose thinking effort (model default)";

  return (
    <div className="pickerAnchor" ref={rootRef}>
      <button
        type="button"
        className={`pickerTrigger ${open ? "open" : ""} ${hasFallback ? "effortFallbackActive" : ""}`}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={triggerTitle}
      >
        <Brain size={13} strokeWidth={2} className="pickerIcon" />
        <span className="pickerTriggerText">{triggerText}</span>
        {hasFallback && activeEntry && (
          <span className="effortFallbackPill">→ {formatEffortShort(activeEntry.effective)}</span>
        )}
        <ChevronDown size={13} strokeWidth={2} className="pickerCaret" />
      </button>

      {open && (
        <div
          className={`pickerMenu pickerMenuEffort ${placement}`}
          role="listbox"
          aria-label="Thinking Effort"
        >
          <div className="pickerMenuHead">
            <span>Thinking Effort</span>
            <span className="mono">
              {activeModel
                ? activeModel.model.supportsThinking === false
                  ? "no thinking"
                  : activeModel.model.id
                : "model-agnostic"}
            </span>
          </div>
          <div className="pickerMenuList">
            {CANONICAL_EFFORT_STEPS.map((step) => {
              const isSelected = normalized === step.value;
              const entry = step.value ? lookupEffortEntry(activeModel, step.value) : null;
              const isFallback = Boolean(entry && !entry.supported);
              const subText = !step.value
                ? step.hint
                : isFallback && entry
                ? entry.note || `Falls back to ${formatEffortLabel(entry.effective)}`
                : entry?.nativeValue && entry.nativeValue !== step.value
                ? `Native: ${entry.nativeValue}`
                : step.hint;
              return (
                <button
                  key={step.value || "default"}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`pickerOption ${isSelected ? "selected" : ""} ${isFallback ? "pickerOptionFallback" : ""}`}
                  onClick={() => {
                    onSelectEffort(step.value);
                    setOpen(false);
                  }}
                >
                  <div className="pickerOptionMain">
                    <span className="pickerOptionTitle">{step.label}</span>
                    <span className="pickerOptionSub" title={subText}>
                      {subText}
                    </span>
                  </div>
                  <div className="pickerOptionRight">
                    {isFallback && entry && (
                      <span className="effortFallbackTag">
                        → {formatEffortShort(entry.effective)}
                      </span>
                    )}
                    {isSelected && <Check size={14} strokeWidth={2.2} />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Model-aware Fast Mode toggle pill.
 * Interactive when the selected model advertises `supportsFastMode`; clearly disabled
 * with an explanatory tooltip on models that do not offer priority fast inference.
 */
function FastModeToggle({
  enabled,
  activeModel,
  onToggle,
  disabled = false,
}: {
  enabled: boolean;
  activeModel: ModelEntry | null;
  onToggle: (next: boolean) => void;
  disabled?: boolean;
}) {
  const supported = Boolean(activeModel?.model.supportsFastMode);
  const isActive = supported && enabled;
  const note = activeModel?.model.fastModeNote;
  const tooltip = supported
    ? `Fast mode (${enabled ? "on" : "off"})${note ? ` · ${note}` : " · Faster inference at higher cost"}`
    : activeModel
    ? `Fast mode is not supported by ${activeModel.model.name}`
    : "Select a model that supports Fast mode";

  return (
    <span className="fastToggleWrap" title={tooltip}>
      <button
        type="button"
        role="switch"
        aria-checked={isActive}
        aria-label="Fast mode"
        disabled={disabled || !supported}
        className={`fastToggleBtn ${isActive ? "active" : ""} ${!supported ? "unsupported" : ""}`}
        onClick={() => {
          if (!supported || disabled) return;
          onToggle(!enabled);
        }}
      >
        <Zap size={13} strokeWidth={2.1} />
        <span>Fast</span>
        {!supported && enabled && <span className="fastToggleSub">n/a</span>}
      </button>
    </span>
  );
}

interface PairedTool {
  call: CanonicalEvent;
  result?: CanonicalEvent;
}

type ChatRenderItem =
  | { kind: "user"; ev: CanonicalEvent }
  | { kind: "assistant_turn"; key: string; turn: number; account?: string; model?: string; items: Array<{ kind: "thought"; ev: CanonicalEvent } | { kind: "text"; ev: CanonicalEvent } | { kind: "tool"; pair: PairedTool } | { kind: "error"; ev: CanonicalEvent }>; end?: CanonicalEvent }
  | { kind: "meta"; ev: CanonicalEvent };

function buildChatItems(events: CanonicalEvent[]): ChatRenderItem[] {
  const resultMap = new Map<string, CanonicalEvent>();
  for (const ev of events) {
    if (ev.type === "tool_result" && ev.call_id) {
      resultMap.set(ev.call_id, ev);
    }
  }

  const out: ChatRenderItem[] = [];
  let currentAssistant: Extract<ChatRenderItem, { kind: "assistant_turn" }> | null = null;
  const flushAssistant = () => {
    if (currentAssistant) {
      out.push(currentAssistant);
      currentAssistant = null;
    }
  };

  for (const ev of events) {
    if (ev.type === "user") {
      flushAssistant();
      out.push({ kind: "user", ev });
      continue;
    }
    if (ev.type === "meta") {
      flushAssistant();
      out.push({ kind: "meta", ev });
      continue;
    }
    if (ev.type === "tool_result") {
      // Paired with its tool_call when call_id matches; ignore orphan only if already paired
      continue;
    }

    if (
      !currentAssistant ||
      currentAssistant.turn !== ev.turn ||
      (ev.account_id && currentAssistant.account && currentAssistant.account !== ev.account_id)
    ) {
      flushAssistant();
      currentAssistant = {
        kind: "assistant_turn",
        key: `turn_${ev.turn}_${ev.seq}`,
        turn: ev.turn,
        account: ev.account_id,
        model: ev.model,
        items: [],
      };
    }

    if (ev.type === "thought") {
      currentAssistant.items.push({ kind: "thought", ev });
    } else if (ev.type === "text") {
      currentAssistant.items.push({ kind: "text", ev });
    } else if (ev.type === "tool_call") {
      const res = ev.call_id ? resultMap.get(ev.call_id) : undefined;
      currentAssistant.items.push({ kind: "tool", pair: { call: ev, result: res } });
    } else if (ev.type === "error") {
      currentAssistant.items.push({ kind: "error", ev });
    } else if (ev.type === "turn_end") {
      currentAssistant.end = ev;
      flushAssistant();
    }
  }
  flushAssistant();
  return out;
}

function formatUsageLine(usage?: Record<string, unknown>, stopReason?: string): string {
  const parts: string[] = [];
  if (usage) {
    const inp = usage.inputTokens ?? usage.input_tokens;
    const out = usage.outputTokens ?? usage.output_tokens;
    const cached = usage.cachedInputTokens ?? usage.cached_input_tokens;
    if (typeof inp === "number") parts.push(`${inp.toLocaleString()} in`);
    if (typeof out === "number") parts.push(`${out.toLocaleString()} out`);
    if (typeof cached === "number" && cached > 0) parts.push(`${cached.toLocaleString()} cached`);
  }
  if (stopReason && stopReason !== "end_turn") {
    parts.push(stopReason);
  }
  return parts.join(" · ");
}

export function SessionsPage({
  accounts,
  models,
  modelProviders,
  sessions,
  defaultCwd,
  selectedSessionId,
  detail,
  liveStream,
  onSelectSession,
  onListDirs,
  onCreateSession,
  onApplyConfig,
  onForkSession,
  onArchiveSession,
  onDeleteSession,
  onSendPrompt,
  onCancel,
}: SessionsPageProps) {
  const providers = useMemo(
    () => groupProviders(models, accounts, modelProviders),
    [models, accounts, modelProviders]
  );

  // Auto-select latest session when opening Sessions tab
  useEffect(() => {
    if (!selectedSessionId && sessions.length > 0) {
      onSelectSession(sessions[0].sessionId);
    }
  }, [selectedSessionId, sessions, onSelectSession]);

  // New session dialog state
  const [newOpen, setNewOpen] = useState(false);
  const [newSessionId, setNewSessionId] = useState("");
  const [newModel, setNewModel] = useState("");
  const [newCwd, setNewCwd] = useState("");
  const [newEffort, setNewEffort] = useState("");
  const [newFastMode, setNewFastMode] = useState(false);
  const [newPerm, setNewPerm] = useState("allow_all");
  const [newDelivery, setNewDelivery] = useState("inject");
  const [newSpMode, setNewSpMode] = useState<"overwrite" | "append">("overwrite");
  const [newSp, setNewSp] = useState("");
  const [newMcp, setNewMcp] = useState("");
  const [mcpError, setMcpError] = useState<string | undefined>(undefined);
  const [creating, setCreating] = useState(false);

  // Settings popup dialog state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [forking, setForking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [ctrlSessionId, setCtrlSessionId] = useState("");
  const [ctrlTitle, setCtrlTitle] = useState("");
  const [ctrlFallbacks, setCtrlFallbacks] = useState("");
  const [ctrlCwd, setCtrlCwd] = useState("");
  const [ctrlEffort, setCtrlEffort] = useState(DEFAULT_EFFORT);
  const [ctrlFastMode, setCtrlFastMode] = useState(false);
  const [ctrlPerm, setCtrlPerm] = useState("allow_all");
  const [ctrlDelivery, setCtrlDelivery] = useState("inject");
  const [ctrlSpMode, setCtrlSpMode] = useState("overwrite");
  const [ctrlSpText, setCtrlSpText] = useState("");

  // Folder picker modal target
  const [folderPicker, setFolderPicker] = useState<{
    open: boolean;
    mode: "new" | "settings" | "quick";
    initialPath: string;
  }>({ open: false, mode: "quick", initialPath: "" });

  // Active composer state
  const [switchingModel, setSwitchingModel] = useState(false);
  const [updatingControls, setUpdatingControls] = useState(false);
  const [draft, setDraft] = useState("");
  const feedRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!newOpen) return;
    if (!newCwd) {
      setNewCwd(defaultCwd || ".");
    }
    if (!newModel && models.length > 0) {
      setNewModel(models[0].spec);
    }
  }, [newOpen, defaultCwd, models, newCwd, newModel]);

  useEffect(() => {
    if (!detail) return;
    const m = detail.meta;
    setCtrlSessionId(m.sessionId || "");
    setCtrlTitle(m.title || "");
    setCtrlFallbacks(
      (m.fallbackTargets ?? [])
        .map((t) => `${t.accountId}/${t.model}`)
        .join(", ")
    );
    setCtrlCwd(m.cwd || defaultCwd || ".");
    setCtrlEffort(m.activeTarget?.effort || DEFAULT_EFFORT);
    setCtrlFastMode(Boolean(m.activeTarget?.fastMode));
    setCtrlPerm(m.permissionMode || "allow_all");
    setCtrlDelivery(m.deliveryMode || "inject");
    setCtrlSpMode(m.systemPrompt?.mode || "overwrite");
    setCtrlSpText(m.systemPrompt?.text || "");
    setConfirmDelete(false);
  }, [
    detail?.meta.sessionId,
    detail?.meta.title,
    detail?.meta.fallbackTargets,
    detail?.meta.cwd,
    detail?.meta.activeTarget?.effort,
    detail?.meta.activeTarget?.fastMode,
    detail?.meta.permissionMode,
    detail?.meta.deliveryMode,
    detail?.meta.systemPrompt?.mode,
    detail?.meta.systemPrompt?.text,
    defaultCwd,
  ]);

  useEffect(() => {
    if (feedRef.current) {
      feedRef.current.scrollTop = feedRef.current.scrollHeight;
    }
  }, [detail?.events.length, liveStream.text, liveStream.thoughtText, liveStream.tools.length]);

  const activeSpec = detail?.meta.activeTarget
    ? `${detail.meta.activeTarget.accountId}/${detail.meta.activeTarget.model}`
    : "";

  const activeModelEntry = useMemo(
    () => models.find((m) => m.spec === activeSpec) ?? null,
    [models, activeSpec]
  );

  const newModelEntry = useMemo(
    () => models.find((m) => m.spec === newModel) ?? null,
    [models, newModel]
  );

  const activeEffort = detail?.meta.activeTarget?.effort || "";
  const activeFastMode = Boolean(detail?.meta.activeTarget?.fastMode);
  const activeEffortEntry = lookupEffortEntry(activeModelEntry, activeEffort);

  const chatItems = useMemo(
    () => buildChatItems(detail?.events ?? []),
    [detail?.events]
  );

  const handleQuickModelSelect = async (spec: string) => {
    if (!detail || !spec || spec === activeSpec) return;
    setSwitchingModel(true);
    try {
      await onApplyConfig(detail.meta.sessionId, { model: spec });
    } finally {
      setSwitchingModel(false);
    }
  };

  const handleQuickEffortSelect = async (effort: string) => {
    if (!detail) return;
    const current = detail.meta.activeTarget?.effort || "";
    if (effort === current) return;
    setUpdatingControls(true);
    try {
      await onApplyConfig(detail.meta.sessionId, { effort });
    } finally {
      setUpdatingControls(false);
    }
  };

  const handleQuickFastModeToggle = async (next: boolean) => {
    if (!detail) return;
    setUpdatingControls(true);
    try {
      await onApplyConfig(detail.meta.sessionId, { fastMode: next });
    } finally {
      setUpdatingControls(false);
    }
  };

  const handleSaveSettings = async () => {
    if (!detail) return;
    const m = detail.meta;
    const patch: Parameters<SessionsPageProps["onApplyConfig"]>[1] = {};
    const nextSessionId = ctrlSessionId.trim();
    if (nextSessionId && nextSessionId !== m.sessionId) {
      patch.newSessionId = nextSessionId;
    }
    const prevTitle = m.title || "";
    if (ctrlTitle.trim() !== prevTitle) {
      patch.title = ctrlTitle.trim();
    }
    const prevFallbacks = (m.fallbackTargets ?? [])
      .map((t) => `${t.accountId}/${t.model}`)
      .join(", ");
    if (ctrlFallbacks.trim() !== prevFallbacks) {
      patch.fallbackTargets = ctrlFallbacks.trim();
    }
    const nextCwd = ctrlCwd.trim();
    if (nextCwd && nextCwd !== m.cwd) {
      patch.cwd = nextCwd;
    }
    const prevEffort = m.activeTarget?.effort || "";
    const nextEffort = ctrlEffort === DEFAULT_EFFORT ? "" : ctrlEffort;
    if (nextEffort !== prevEffort) {
      patch.effort = nextEffort;
    }
    const prevFast = Boolean(m.activeTarget?.fastMode);
    if (ctrlFastMode !== prevFast) {
      patch.fastMode = ctrlFastMode;
    }
    if (ctrlPerm !== m.permissionMode) {
      patch.permissionMode = ctrlPerm;
    }
    if (ctrlDelivery !== m.deliveryMode) {
      patch.deliveryMode = ctrlDelivery;
    }
    const prevSpText = m.systemPrompt?.text || "";
    const prevSpMode = m.systemPrompt?.mode || "overwrite";
    if (ctrlSpText !== prevSpText) {
      patch.systemPrompt = ctrlSpText;
    }
    if (ctrlSpMode !== prevSpMode) {
      patch.systemPromptMode = ctrlSpMode;
    }
    if (Object.keys(patch).length === 0) {
      setSettingsOpen(false);
      return;
    }
    setSavingSettings(true);
    try {
      await onApplyConfig(m.sessionId, patch);
      setSettingsOpen(false);
    } catch {
      // Error toast is already surfaced by App; keep dialog open so the user can edit.
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreate = async () => {
    let mcpServers: unknown[] = [];
    if (newMcp.trim()) {
      try {
        const parsed = JSON.parse(newMcp);
        if (!Array.isArray(parsed)) throw new Error("Must be a JSON array");
        mcpServers = parsed;
        setMcpError(undefined);
      } catch (e) {
        setMcpError(e instanceof Error ? e.message : "Invalid JSON");
        return;
      }
    }
    setCreating(true);
    try {
      await onCreateSession({
        sessionId: newSessionId.trim() || undefined,
        cwd: newCwd.trim() || defaultCwd || ".",
        model: newModel || undefined,
        effort: newEffort || undefined,
        fastMode: newFastMode && Boolean(newModelEntry?.model.supportsFastMode),
        permissionMode: newPerm,
        deliveryMode: newDelivery,
        systemPromptMode: newSpMode,
        systemPrompt: newSp.trim() || undefined,
        mcpServers,
      });
      setNewOpen(false);
      setNewSessionId("");
      setNewSp("");
      setNewMcp("");
      setNewFastMode(false);
    } catch {
      // Error surfaced via toast or caller; keep dialog open.
    } finally {
      setCreating(false);
    }
  };

  const handleSend = () => {
    if (!selectedSessionId || !draft.trim()) return;
    const text = draft.trim();
    setDraft("");
    onSendPrompt(selectedSessionId, text);
  };

  const effortOptions = useMemo(
    () =>
      CANONICAL_EFFORT_STEPS.map((step) => {
        if (!step.value) {
          return { value: DEFAULT_EFFORT, label: "Default" };
        }
        const entry = lookupEffortEntry(activeModelEntry, step.value);
        const suffix =
          entry && !entry.supported
            ? ` (→ ${formatEffortShort(entry.effective)})`
            : "";
        return {
          value: step.value,
          label: `${step.label}${suffix}`,
        };
      }),
    [activeModelEntry]
  );

  const busy = Boolean(detail?.busy || liveStream.active);
  const archived = sessions.some((s) => s.sessionId === selectedSessionId && s.storage?.archivedAt);
  const resolvedDisplayCwd =
    detail?.meta.cwd === "." && defaultCwd ? defaultCwd : detail?.meta.cwd || "";

  return (
    <div className="chatWorkspace">
      {/* Left Pane: Sessions List */}
      <aside className="chatSidebar">
        <div className="chatSidebarHead">
          <div>
            <h1 className="chatSidebarTitle">Sessions</h1>
            <span className="chatSidebarSub">{sessions.length} total</span>
          </div>
          <Button
            variant="primary"
            size="xs"
            onClick={() => {
              setNewCwd(defaultCwd || ".");
              if (!newModel && models.length > 0) setNewModel(models[0].spec);
              setNewOpen(true);
            }}
          >
            <Plus size={14} strokeWidth={2} />
            New
          </Button>
        </div>

        <div className="chatSessionList">
          {sessions.length === 0 ? (
            <div className="chatListEmpty">
              <EmptyState
                icon={<MessageSquare size={20} strokeWidth={1.8} />}
                title="No sessions"
                description="Start a session to chat across any connected provider."
                action={
                  <Button variant="primary" size="sm" onClick={() => setNewOpen(true)}>
                    New Session
                  </Button>
                }
              />
            </div>
          ) : (
            sessions.map((s) => {
              const active = s.sessionId === selectedSessionId;
              const target = s.activeTarget
                ? `${s.activeTarget.accountId} / ${s.activeTarget.model}`
                : "No model";
              const dirLabel =
                s.cwd === "." && defaultCwd
                  ? folderBasename(defaultCwd)
                  : folderBasename(s.cwd);
              return (
                <button
                  key={s.sessionId}
                  type="button"
                  className={`chatSessionItem ${active ? "active" : ""}`}
                  onClick={() => onSelectSession(s.sessionId)}
                >
                  <div className="chatSessionItemTop">
                    <span className="chatSessionId" title={s.title ? `${s.title} (${s.sessionId})` : s.sessionId}>
                      {s.title || (s.sessionId.startsWith("sess_") ? s.sessionId.slice(0, 16) : s.sessionId)}
                    </span>
                    <Badge tone={s.busy ? "warning" : "neutral"} size="sm">
                      {s.busy ? "Running" : s.storage?.archivedAt ? "Archived" : `${s.turnCount}t`}
                    </Badge>
                  </div>
                  <div className="chatSessionTarget" title={target}>
                    {target}
                  </div>
                  <div className="chatSessionFoot">
                    <span className="chatSessionDir" title={s.cwd}>
                      <FolderOpen size={11} strokeWidth={2} />
                      {dirLabel}
                    </span>
                    <span>{formatShortTime(s.updatedAt)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Pane: Chat Window */}
      <section className="chatMain">
        {!detail ? (
          <div className="chatEmptyCenter">
            <EmptyState
              icon={<MessageSquare size={24} strokeWidth={1.8} />}
              title="Start a conversation"
              description="Choose a session on the left or create a new one. Switch providers and models mid-chat while keeping full context."
              action={
                <Button variant="primary" size="sm" onClick={() => setNewOpen(true)}>
                  <Plus size={15} strokeWidth={2} />
                  New Session
                </Button>
              }
            />
          </div>
        ) : (
          <>
            {/* Compact Chat Top Bar */}
            <header className="chatHeader">
              <div className="chatHeaderLeft">
                <span className={`statusDot ${busy ? "" : "live"}`} />
                <span className="chatHeaderId" title={detail.meta.sessionId}>
                  {detail.meta.title ||
                    (detail.meta.sessionId.startsWith("sess_")
                      ? detail.meta.sessionId.slice(0, 20)
                      : detail.meta.sessionId)}
                </span>
                <button
                  type="button"
                  className="folderPillBtn"
                  title={`Working directory: ${resolvedDisplayCwd} (click to change)`}
                  onClick={() =>
                    setFolderPicker({
                      open: true,
                      mode: "quick",
                      initialPath: resolvedDisplayCwd,
                    })
                  }
                >
                  <FolderOpen size={13} strokeWidth={2} />
                  <span>{folderBasename(resolvedDisplayCwd)}</span>
                </button>
                {activeEffort && (
                  <Badge
                    tone={activeEffortEntry && !activeEffortEntry.supported ? "warning" : "neutral"}
                    size="sm"
                    title={activeEffortEntry?.note}
                  >
                    {activeEffortEntry && !activeEffortEntry.supported
                      ? `thinking: ${formatEffortShort(activeEffort)} → ${formatEffortShort(activeEffortEntry.effective)}`
                      : `thinking: ${formatEffortShort(activeEffort)}`}
                  </Badge>
                )}
                {activeFastMode && (
                  <Badge
                    tone={activeModelEntry?.model.supportsFastMode ? "warning" : "neutral"}
                    size="sm"
                    title={
                      activeModelEntry?.model.supportsFastMode
                        ? activeModelEntry.model.fastModeNote || "Fast mode active"
                        : `Fast mode is enabled on the session, but not supported by ${activeModelEntry?.model.name ?? "this model"}`
                    }
                  >
                    <span className="fastHeaderPill">
                      <Zap size={10} strokeWidth={2.2} />
                      {activeModelEntry?.model.supportsFastMode ? "Fast" : "Fast (n/a)"}
                    </span>
                  </Badge>
                )}
              </div>

              <div className="chatHeaderRight">
                {busy && (
                  <Button
                    variant="danger"
                    size="xs"
                    onClick={() => onCancel(detail.meta.sessionId)}
                  >
                    <Square size={12} strokeWidth={2} />
                    Stop
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="xs"
                  loading={forking}
                  title="Fork this session into a new independent branch"
                  onClick={() => {
                    setForking(true);
                    void onForkSession(detail.meta.sessionId).finally(() => setForking(false));
                  }}
                >
                  <GitFork size={13} strokeWidth={2} />
                  Fork
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings2 size={14} strokeWidth={2} />
                  Settings
                </Button>
              </div>
            </header>

            {/* Scrollable Chat Stream */}
            <div className="chatFeed" ref={feedRef}>
              <div className="chatFeedInner">
                {chatItems.length === 0 && !liveStream.active ? (
                  <div className="chatWelcome">
                    <div className="chatWelcomeTitle">Ready to chat</div>
                    <p className="chatWelcomeSub">
                      Pick a provider and model below, then send a message. Switch accounts any time — Omni carries your session history across harnesses.
                    </p>
                  </div>
                ) : (
                  chatItems.map((item) => {
                    if (item.kind === "meta") {
                      return (
                        <div key={item.ev.seq} className="chatMetaDivider">
                          <span>{item.ev.message}</span>
                        </div>
                      );
                    }
                    if (item.kind === "user") {
                      const text = (item.ev.blocks ?? [])
                        .map((b) => (b.type === "text" ? b.text ?? "" : `[${b.type}]`))
                        .join("\n");
                      return (
                        <div key={item.ev.seq} className="chatRowUser">
                          <div className="chatUserBubble">
                            <div className="chatProse">{text}</div>
                          </div>
                        </div>
                      );
                    }
                    // Assistant turn
                    const usageLine = item.end
                      ? formatUsageLine(item.end.usage, item.end.stop_reason)
                      : "";
                    return (
                      <div key={item.key} className="chatRowAssistant">
                        <div className="chatAssistantHead">
                          <span className="chatAssistantModel">
                            {item.account ? `${item.account}` : "assistant"}
                            {item.model ? ` · ${item.model}` : ""}
                          </span>
                          {usageLine && <span className="chatUsageMeta">{usageLine}</span>}
                        </div>
                        <div className="chatAssistantBody">
                          {item.items.map((part) => {
                            if (part.kind === "thought") {
                              const summary = part.ev.summary?.trim();
                              if (!summary) {
                                return (
                                  <div key={part.ev.seq} className="chatThoughtMuted">
                                    <Brain size={13} strokeWidth={1.8} />
                                    <span>Reasoning redacted by provider</span>
                                  </div>
                                );
                              }
                              return (
                                <details key={part.ev.seq} className="chatThoughtBox">
                                  <summary>
                                    <Brain size={13} strokeWidth={1.9} />
                                    <span>Reasoning</span>
                                  </summary>
                                  <div className="chatThoughtContent">{summary}</div>
                                </details>
                              );
                            }
                            if (part.kind === "tool") {
                              const { call, result } = part.pair;
                              const status = result?.status ?? "completed";
                              const outText = (result?.output ?? [])
                                .map((b) => b.text ?? "")
                                .join("\n")
                                .trim();
                              return (
                                <details key={call.seq} className="chatToolBox">
                                  <summary>
                                    <Wrench size={13} strokeWidth={1.9} />
                                    <span className="mono">{call.name || "tool"}</span>
                                    <Badge
                                      tone={status === "failed" ? "danger" : "neutral"}
                                      size="sm"
                                    >
                                      {status}
                                    </Badge>
                                  </summary>
                                  <div className="chatToolDetail">
                                    {call.input != null && (
                                      <pre className="chatToolPre">
                                        {typeof call.input === "string"
                                          ? call.input
                                          : JSON.stringify(call.input, null, 2)}
                                      </pre>
                                    )}
                                    {outText && (
                                      <pre className="chatToolPre">
                                        {outText.length > 2400
                                          ? `${outText.slice(0, 2400)}\n… (truncated)`
                                          : outText}
                                      </pre>
                                    )}
                                  </div>
                                </details>
                              );
                            }
                            if (part.kind === "error") {
                              return (
                                <div key={part.ev.seq} className="chatErrorBanner">
                                  <AlertCircle size={15} strokeWidth={2} />
                                  <span>{part.ev.message}</span>
                                </div>
                              );
                            }
                            const text = (part.ev.blocks ?? [])
                              .map((b) => (b.type === "text" ? b.text ?? "" : `[${b.type}]`))
                              .join("\n");
                            return (
                              <div key={part.ev.seq} className="chatProse">
                                {text}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })
                )}

                {liveStream.active && (
                  <div className="chatRowAssistant">
                    <div className="chatAssistantHead">
                      <span className="waitDot" />
                      <span className="chatAssistantModel">
                        {detail.meta.activeTarget
                          ? `${detail.meta.activeTarget.accountId} · ${detail.meta.activeTarget.model}`
                          : "streaming"}
                      </span>
                      {liveStream.thinking && (
                        <Badge tone="warning" size="sm">
                          Thinking…
                        </Badge>
                      )}
                    </div>
                    <div className="chatAssistantBody">
                      {liveStream.thoughtText && (
                        <details className="chatThoughtBox" open>
                          <summary>
                            <Brain size={13} strokeWidth={1.9} />
                            <span>Reasoning</span>
                          </summary>
                          <div className="chatThoughtContent">{liveStream.thoughtText}</div>
                        </details>
                      )}
                      {liveStream.tools.length > 0 && (
                        <div className="tagRow">
                          {liveStream.tools.map((t, i) => (
                            <Badge key={i} tone="neutral" size="sm">
                              {t}
                            </Badge>
                          ))}
                        </div>
                      )}
                      <div className="chatProse">
                        {liveStream.text ||
                          (liveStream.thoughtText ? "" : "Waiting for model response…")}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Bottom Chat Composer + 2-Step Model Selector */}
            <div className="chatComposerWrap">
              <div className="chatComposerBox">
                <textarea
                  className="chatTextarea"
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSend();
                    }
                  }}
                  placeholder={
                    busy
                      ? "Type a message to inject mid-turn… (Enter to inject, Shift+Enter for newline)"
                      : `Message ${activeSpec || "active harness"}… (Enter to send, Shift+Enter for newline)`
                  }
                />

                <div className="chatComposerBar">
                  <div className="chatComposerLeft">
                    <TwoStepModelMenus
                      providers={providers}
                      selectedSpec={activeSpec}
                      onSelectSpec={(spec) => void handleQuickModelSelect(spec)}
                      placement="up"
                      disabled={switchingModel}
                    />
                    <span className="composerDivider" aria-hidden="true" />
                    <ThinkingEffortMenu
                      selectedEffort={activeEffort}
                      activeModel={activeModelEntry}
                      onSelectEffort={(eff) => void handleQuickEffortSelect(eff)}
                      placement="up"
                      disabled={switchingModel || updatingControls}
                    />
                    <FastModeToggle
                      enabled={activeFastMode}
                      activeModel={activeModelEntry}
                      onToggle={(next) => void handleQuickFastModeToggle(next)}
                      disabled={switchingModel || updatingControls}
                    />
                    {(switchingModel || updatingControls) && (
                      <span className="chatSwitchingLabel">
                        {switchingModel ? "Switching…" : "Updating…"}
                      </span>
                    )}
                  </div>

                  <div className="chatComposerRight">
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={!draft.trim()}
                      onClick={handleSend}
                    >
                      {busy ? (
                        <>
                          <Zap size={14} strokeWidth={2} />
                          Inject
                        </>
                      ) : (
                        <>
                          <Send size={14} strokeWidth={2} />
                          Send
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </section>

      {/* Session Settings Popup Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent
          title="Session Settings"
          description="Configure working directory, reasoning effort, permissions, system prompt, and inspect bound native harnesses."
        >
          {detail && (
            <form
              className="dialogStack"
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveSettings();
              }}
            >
              <div className="fieldBlock">
                <Input
                  label="Session ID"
                  value={ctrlSessionId}
                  onChange={(e) => setCtrlSessionId(e.target.value)}
                  placeholder="e.g. alice or alice-archive-2026-11-25"
                />
                <span className="rowDesc">
                  Rename this Omni session ID (letters, digits, <code>-</code>, <code>_</code>,{" "}
                  <code>.</code>, <code>@</code>). All native provider bindings stay mapped.
                </span>
              </div>

              <Input
                label="Session Title"
                value={ctrlTitle}
                onChange={(e) => setCtrlTitle(e.target.value)}
                placeholder={detail.meta.sessionId.slice(0, 20)}
              />

              <div className="cwdFieldRow">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Input
                    label="Working Directory"
                    value={ctrlCwd}
                    onChange={(e) => setCtrlCwd(e.target.value)}
                    placeholder={defaultCwd || "/path/to/project"}
                  />
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() =>
                    setFolderPicker({
                      open: true,
                      mode: "settings",
                      initialPath: ctrlCwd || defaultCwd,
                    })
                  }
                >
                  <FolderOpen size={14} strokeWidth={2} />
                  Browse…
                </Button>
              </div>

              <Input
                label="Automatic Failover Targets (optional, comma-separated)"
                value={ctrlFallbacks}
                onChange={(e) => setCtrlFallbacks(e.target.value)}
                placeholder="e.g. claude/opus/>4.5/high, design, or work-claude/opus"
              />

              <div className="settingsToggleRow">
                <div className="settingsToggleMeta">
                  <span className="settingsToggleTitle">
                    <Zap size={14} strokeWidth={2} />
                    Fast Mode
                  </span>
                  <span className="settingsToggleDesc">
                    {activeModelEntry?.model.supportsFastMode
                      ? activeModelEntry.model.fastModeNote ||
                        "Priority high-speed inference (higher token cost)."
                      : `Not supported by ${activeModelEntry?.model.name ?? "the currently selected model"}.`}
                  </span>
                </div>
                <FastModeToggle
                  enabled={ctrlFastMode}
                  activeModel={activeModelEntry}
                  onToggle={setCtrlFastMode}
                />
              </div>

              <div className="controlsGrid">
                <Select
                  label="Thinking Effort"
                  value={ctrlEffort}
                  onValueChange={setCtrlEffort}
                  options={effortOptions}
                />
                <Select
                  label="Permissions"
                  value={ctrlPerm}
                  onValueChange={setCtrlPerm}
                  options={[
                    { value: "allow_all", label: "allow_all (default)" },
                    { value: "forward", label: "forward" },
                    { value: "deny_all", label: "deny_all" },
                  ]}
                />
                <Select
                  label="Mid-turn Delivery"
                  value={ctrlDelivery}
                  onValueChange={setCtrlDelivery}
                  options={[
                    { value: "inject", label: "inject (default)" },
                    { value: "queue", label: "queue" },
                  ]}
                />
                <Select
                  label="System Prompt Mode"
                  value={ctrlSpMode}
                  onValueChange={setCtrlSpMode}
                  options={[
                    { value: "overwrite", label: "overwrite (default)" },
                    { value: "append", label: "append" },
                  ]}
                />
              </div>

              <Textarea
                label="System Prompt"
                rows={3}
                value={ctrlSpText}
                onChange={(e) => setCtrlSpText(e.target.value)}
                placeholder="Custom system instructions passed via file/ACP…"
              />

              <details className="detailsBox" style={{ paddingInline: 0 }}>
                <summary>
                  Bound Native Sessions ({Object.keys(detail.meta.bindings ?? {}).length})
                </summary>
                <div className="detailsInner">
                  {Object.values(detail.meta.bindings ?? {}).length === 0 ? (
                    <div className="rowDesc">No harnesses bound yet (binds on first prompt).</div>
                  ) : (
                    Object.values(detail.meta.bindings ?? {}).map((b) => (
                      <div className="slotRow" style={{ padding: "8px 0" }} key={b.accountId}>
                        <div style={{ minWidth: 0 }}>
                          <span className="mono">{b.accountId}</span>
                          <span className="rowSub">
                            {" "}
                            ({b.pluginId}) → {b.nativeSessionId}
                          </span>
                        </div>
                        <Badge tone="info" size="sm">
                          seq={b.syncedSeq}
                        </Badge>
                      </div>
                    ))
                  )}
                </div>
              </details>

              <div className="dialogActions" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    loading={archiving}
                    disabled={busy}
                    onClick={() => {
                      setArchiving(true);
                      void onArchiveSession(detail.meta.sessionId, !archived)
                        .then(() => setSettingsOpen(false))
                        .finally(() => setArchiving(false));
                    }}
                  >
                    <Archive size={13} strokeWidth={2} />
                    {archived ? "Unarchive" : "Archive"}
                  </Button>
                  {confirmDelete ? (
                    <Button
                      type="button"
                      variant="danger"
                      size="sm"
                      loading={deleting}
                      onClick={() => {
                        setDeleting(true);
                        void onDeleteSession(detail.meta.sessionId)
                          .then(() => {
                            setSettingsOpen(false);
                            setConfirmDelete(false);
                          })
                          .finally(() => setDeleting(false));
                      }}
                    >
                      <Trash2 size={13} strokeWidth={2} />
                      Confirm
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={13} strokeWidth={2} />
                      Delete
                    </Button>
                  )}
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => setSettingsOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" size="sm" loading={savingSettings}>
                    Save Settings
                  </Button>
                </div>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* New Session Dialog */}
      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent
          title="New Session"
          description="Choose a provider, model, and project folder to start a pure-ACP Omni session."
        >
          <form
            className="dialogStack"
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreate();
            }}
          >
            <div className="fieldBlock">
              <span className="fieldLabel">Provider &amp; Model</span>
              <div className="composerControlsRow">
                <TwoStepModelMenus
                  providers={providers}
                  selectedSpec={newModel}
                  onSelectSpec={setNewModel}
                  placement="down"
                />
                <ThinkingEffortMenu
                  selectedEffort={newEffort}
                  activeModel={newModelEntry}
                  onSelectEffort={setNewEffort}
                  placement="down"
                />
                <FastModeToggle
                  enabled={newFastMode}
                  activeModel={newModelEntry}
                  onToggle={setNewFastMode}
                />
              </div>
            </div>

            <Input
              label="Session ID (optional)"
              value={newSessionId}
              onChange={(e) => setNewSessionId(e.target.value)}
              placeholder="Auto-generated (or custom e.g. alice, user-42)"
            />

            <div className="cwdFieldRow">
              <div style={{ flex: 1, minWidth: 0 }}>
                <Input
                  label="Working Directory"
                  value={newCwd}
                  onChange={(e) => setNewCwd(e.target.value)}
                  placeholder={defaultCwd || "/path/to/project"}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setFolderPicker({
                    open: true,
                    mode: "new",
                    initialPath: newCwd || defaultCwd,
                  })
                }
              >
                <FolderOpen size={14} strokeWidth={2} />
                Browse…
              </Button>
            </div>

            <details className="detailsBox" style={{ paddingInline: 0 }}>
              <summary>Advanced Options (Permissions, System Prompt, MCP)</summary>
              <div className="detailsInner">
                <div className="controlsGrid">
                  <Select
                    label="Permissions"
                    value={newPerm}
                    onValueChange={setNewPerm}
                    options={[
                      { value: "allow_all", label: "allow_all (default)" },
                      { value: "forward", label: "forward" },
                      { value: "deny_all", label: "deny_all" },
                    ]}
                  />
                  <Select
                    label="Mid-turn Delivery"
                    value={newDelivery}
                    onValueChange={setNewDelivery}
                    options={[
                      { value: "inject", label: "inject (default)" },
                      { value: "queue", label: "queue" },
                    ]}
                  />
                  <Select
                    label="System Prompt Mode"
                    value={newSpMode}
                    onValueChange={(v) => setNewSpMode(v as "overwrite" | "append")}
                    options={[
                      { value: "overwrite", label: "overwrite (default)" },
                      { value: "append", label: "append" },
                    ]}
                  />
                </div>
                <Textarea
                  label="System Prompt (optional)"
                  rows={2}
                  value={newSp}
                  onChange={(e) => setNewSp(e.target.value)}
                  placeholder="Custom instructions…"
                />
                <Textarea
                  label="MCP Servers JSON (optional)"
                  rows={2}
                  value={newMcp}
                  onChange={(e) => setNewMcp(e.target.value)}
                  error={mcpError}
                  placeholder='[{"name":"reply","command":"node","args":["reply-mcp.js"]}]'
                />
              </div>
            </details>

            <div className="dialogActions">
              <Button type="button" variant="secondary" size="sm" onClick={() => setNewOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" size="sm" loading={creating}>
                Create Session
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Pure-ACP Folder Picker Dialog */}
      <FolderPickerDialog
        open={folderPicker.open}
        initialPath={folderPicker.initialPath}
        title={
          folderPicker.mode === "new"
            ? "Choose Working Directory"
            : "Change Session Working Directory"
        }
        onListDirs={onListDirs}
        onClose={() => setFolderPicker((prev) => ({ ...prev, open: false }))}
        onSelect={(picked) => {
          if (folderPicker.mode === "new") {
            setNewCwd(picked);
          } else if (folderPicker.mode === "settings") {
            setCtrlCwd(picked);
          } else if (detail) {
            void onApplyConfig(detail.meta.sessionId, { cwd: picked });
          }
        }}
      />
    </div>
  );
}
