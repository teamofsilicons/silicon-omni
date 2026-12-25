/**
 * Pure ACP v1 JSON-RPC 2.0 WebSocket client used by the standalone Omni dashboard.
 * Every control speaks pure ACP over `ws://<host>/acp` — zero REST endpoints.
 */

export interface RpcFrame {
  jsonrpc: "2.0";
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface WireEntry {
  at: string;
  dir: "in" | "out";
  method: string;
  id?: number | string;
  frame: RpcFrame;
}

export interface HealthInfo {
  ok: boolean;
  version: string;
  omniHome: string;
  socketPath: string;
  uptimeSecs: number;
  powerState?: "active" | "sleeping";
  connectedClients?: number;
  idleSecs?: number;
  sleepAfterSecs?: number;
  sleepingSince?: string | null;
  warmHarnesses?: number;
  warmPlugins?: number;
  busySessions?: number;
  defaultCwd?: string;
  homeDir?: string;
}

export interface DirEntry {
  name: string;
  path: string;
}

export interface FsListDirsResult {
  path: string;
  parent?: string | null;
  home?: string | null;
  defaultCwd?: string | null;
  entries: DirEntry[];
}

export interface FormField {
  name: string;
  label: string;
  kind?: "text" | "secret" | "url" | "select";
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: { value: string; label: string }[];
}

export interface PluginActionDescriptor {
  id: string;
  label: string;
  description?: string;
  scope: "plugin" | "account";
  dangerous?: boolean;
  fields?: FormField[];
}

export interface AuthMethodDescriptor {
  slot: string;
  methodId: string;
  label: string;
  description?: string;
  kind: string;
}

export interface InstalledPluginView {
  manifest: {
    id: string;
    name: string;
    version: string;
    description?: string;
    isolation: "account_dir" | "system_home";
    capabilities?: Record<string, boolean>;
    harness?: { binary?: string; install_hint?: string };
  };
  path: string;
  health: {
    ready: boolean;
    harnessInstalled: boolean;
    harnessVersion?: string;
    harnessPath?: string;
    message?: string;
  };
  authMethods: AuthMethodDescriptor[];
  actions: PluginActionDescriptor[];
}

export interface AuthSlotStatus {
  slot: string;
  status: "authenticated" | "expired" | "unauthenticated";
  methodId?: string;
  identity?: string;
  expiresAt?: string;
}

export interface AccountView {
  id: string;
  pluginId: string;
  label: string;
  createdAt: string;
  enabled: boolean;
  auth?: {
    status: "authenticated" | "expired" | "unauthenticated";
    slots: AuthSlotStatus[];
  };
  authError?: string;
}

export type OAuthCallback =
  | {
      mode: "local_redirect";
      redirect_uri?: string;
      poll_interval_ms?: number;
      paste_prompt?: string;
    }
  | {
      mode: "paste_code";
      prompt: string;
      placeholder?: string;
      poll_interval_ms?: number;
    };

export type AuthStep =
  | { kind: "form"; step_id: string; title: string; description?: string; fields: FormField[] }
  | {
      kind: "oauth";
      step_id: string;
      title: string;
      description?: string;
      authorize_url: string;
      callback: OAuthCallback;
    }
  | {
      kind: "device_code";
      step_id: string;
      title: string;
      description?: string;
      verification_uri: string;
      user_code: string;
      poll_interval_ms?: number;
    }
  | {
      kind: "terminal";
      step_id: string;
      title: string;
      command: string;
      args?: string[];
      instructions: string;
    }
  | { kind: "done"; status: string; identity?: string; message?: string };

export type BillingModel =
  | "subscription"
  | "hybrid_overage"
  | "prepaid_credits"
  | "pay_as_you_go"
  | "free"
  | "local"
  | "enterprise"
  | "unknown";

export interface PlanInfo {
  tierId?: string;
  displayName?: string;
  billingModel: BillingModel;
  extraUsageEnabled?: boolean;
}

export type QuotaKind =
  | "rolling_window"
  | "credit_pool"
  | "prepaid_balance"
  | "spend_cap"
  | "rate_limit"
  | "unlimited"
  | "pay_as_you_go"
  | "unknown"
  | "window"
  | "balance"
  | "rate";

export type MeterState = "active" | "idle" | "exhausted" | "disabled" | "locked";

export type QuotaScope =
  | { type: "account" }
  | { type: "model"; model: string }
  | { type: "model_group"; name: string; models?: string[] }
  | { type: "surface"; surface: string }
  | { type: "feature"; feature: string };

export interface QuotaBreakdownRow {
  key: string;
  label: string;
  percent: number;
  percentOfLimit?: number;
}

export interface QuotaMeter {
  id: string;
  label: string;
  slot?: string;
  scope?: QuotaScope;
  kind: QuotaKind;
  state?: MeterState;
  statusReason?: string;
  windowSecs?: number;
  isOverage?: boolean;
  rateDimension?: string;
  used?: number;
  limit?: number;
  remaining?: number;
  usedRatio?: number;
  unit: string;
  resetAt?: string;
  breakdown?: QuotaBreakdownRow[];
  fetchedAt: string;
}

export interface AccountLimitsReport {
  accountId: string;
  pluginId: string;
  authenticated: boolean;
  plan?: PlanInfo;
  meters: QuotaMeter[];
  error?: string;
  fetchedAt?: string;
  expiresAt?: string;
  cacheTtlSecs?: number;
  fromCache?: boolean;
}

export interface EffortFallbackEntry {
  requested: string;
  supported: boolean;
  effective: string;
  nativeValue?: string;
  note?: string;
}

export type PlanTier = "20x" | "10x" | "team" | "1x" | "local" | "api";

export interface CanonicalModelInfo {
  family: string;
  name: string;
  version?: string;
  fixedEffort?: string;
  supportsFastMode?: boolean;
  isLocal?: boolean;
  isOpenrouter?: boolean;
  canonicalId: string;
}

export type SwitchStrategy =
  | "round_robin"
  | "most_left"
  | "drain_first"
  | "reset_soonest"
  | "weighted"
  | "least_busy";

/** When `account` has used `usedPercent` of its quota, continue on `to`. */
export interface SwitchRule {
  id: string;
  enabled: boolean;
  account: string;
  usedPercent: number;
  /** Only count limits with this window (18000 = 5 hours, 604800 = 7 days). Unset = the fullest limit. */
  windowSecs?: number;
  /** An account id, `<account>/<model>`, a model query or a work category. */
  to: string;
}

/** A base strategy, its settings and optional rules. Built-in and custom algorithms share this shape. */
export interface SwitchAlgorithm {
  id: string;
  label: string;
  strategy: SwitchStrategy;
  /** Leave an account once this much of its quota is used. 100 = only when it runs out. */
  switchAtPercent: number;
  /** Which limit counts, by window length. Unset = the fullest limit. */
  windowSecs?: number;
  /** Choose among all plan tiers together instead of tier by tier. */
  acrossTiers: boolean;
  /** `drain_first` only: accounts to use up first, in order. */
  accountOrder: string[];
  /** `weighted` only: share of new sessions per account. Missing = 1, 0 = backup only. */
  weights: Record<string, number>;
  rules: SwitchRule[];
}

export interface FamilyRoutingPolicy {
  family: string;
  tierOrder: PlanTier[];
  /** Switching algorithm for this family. Unset = `RoutingConfig.switchAlgorithm`. */
  switchAlgorithm?: string;
  pinnedAccounts?: string[];
  disabledAccounts?: string[];
  fallbackModels?: string[];
}

export interface WorkCategory {
  id: string;
  label: string;
  description: string;
  models: string[];
  maintained: boolean;
}

export interface ReplacementRule {
  id: string;
  from: string;
  to: string;
  enabled: boolean;
  note?: string;
}

export interface RoutingConfig {
  schemaVersion: number;
  upstreamUrl: string;
  upstreamRevision?: string;
  lastSyncedAt?: string;
  defaultTierOrder: PlanTier[];
  accountTierOverrides: Record<string, PlanTier>;
  /** Id of the switching algorithm in use, a key of `switchAlgorithms`. */
  switchAlgorithm: string;
  /** The six built-in algorithms with their settings, plus your own. */
  switchAlgorithms: Record<string, SwitchAlgorithm>;
  families: Record<string, FamilyRoutingPolicy>;
  categories: Record<string, WorkCategory>;
  replacements: ReplacementRule[];
  upstreamSnapshot?: Record<string, WorkCategory>;
  upstreamConflicts?: Record<string, WorkCategory>;
}

export interface ResolvedCandidate {
  spec: string;
  accountId: string;
  accountLabel: string;
  pluginId: string;
  model: string;
  effort?: string;
  fastMode: boolean;
  tier: PlanTier;
  canonical?: CanonicalModelInfo;
  matchedSelector: string;
  rewrittenBy?: string;
  category?: string;
  healthy: boolean;
  /** How much of the limit that counts for switching is used, when the provider reports it. */
  usedPercent?: number;
  /** Why a custom switching rule put this candidate here. */
  switchReason?: string;
}

export interface RouteStepTrace {
  input: string;
  expandedFromCategory?: string;
  rewrittenTo?: string;
  ruleId?: string;
  matchedCount: number;
  note?: string;
}

export interface RouteResolution {
  matched: boolean;
  selected?: ResolvedCandidate;
  candidates: ResolvedCandidate[];
  steps: RouteStepTrace[];
  error?: string;
}

export interface CategoriesSyncReport {
  sourceUrl: string;
  revision: string;
  syncedAt: string;
  results: Array<{
    id: string;
    outcome: "added" | "updated" | "merged" | "kept_local" | "conflict_kept_local" | "unchanged";
    detail: string;
  }>;
}

export interface ModelEntry {
  spec: string;
  accountId: string;
  accountLabel: string;
  pluginId: string;
  canonical?: CanonicalModelInfo;
  planTier?: PlanTier;
  model: {
    id: string;
    name: string;
    slot?: string;
    efforts?: string[];
    effortMap?: EffortFallbackEntry[];
    supportsVision?: boolean;
    supportsThinking?: boolean;
    supportsFastMode?: boolean;
    fastModeNote?: string;
  };
}

export interface CustomModelHint {
  prefix: string;
  label: string;
  placeholder: string;
  slot?: string;
}

export interface ProviderModelCapabilities {
  accountId: string;
  accountLabel: string;
  pluginId: string;
  allowsCustomModels: boolean;
  customModelHints?: CustomModelHint[];
}

export interface ModelsCatalogReport {
  models: ModelEntry[];
  providers: ProviderModelCapabilities[];
}

export interface ModelTarget {
  accountId: string;
  model: string;
  effort?: string;
  fastMode?: boolean;
}

export interface SessionSummary {
  sessionId: string;
  title?: string;
  cwd: string;
  createdAt: string;
  updatedAt: string;
  activeTarget?: ModelTarget;
  fallbackTargets?: ModelTarget[];
  routeChain?: string[];
  eventCount: number;
  turnCount: number;
  boundAccounts: string[];
  busy: boolean;
}

export interface InFlightTurnSnapshot {
  startedAt: string;
  accountId: string;
  pluginId: string;
  model: string;
  thinking: boolean;
  thought: string;
  text: string;
  tools: Array<{ callId: string; name: string; status: string }>;
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export interface PermissionRequestParams {
  sessionId: string;
  toolCall: Record<string, unknown>;
  options: PermissionOption[];
}

export interface AccountBinding {
  accountId: string;
  pluginId: string;
  nativeSessionId: string;
  syncedSeq: number;
  updatedAt: string;
}

export interface CanonicalEvent {
  seq: number;
  turn: number;
  at: string;
  session_id: string;
  account_id?: string;
  plugin_id?: string;
  model?: string;
  type: string;
  call_id?: string;
  blocks?: Array<{ type: string; text?: string }>;
  name?: string;
  input?: unknown;
  status?: string;
  output?: Array<{ type: string; text?: string }>;
  message?: string;
  summary?: string;
  redacted?: boolean;
  stop_reason?: string;
  usage?: Record<string, unknown>;
}

export interface SessionDetail {
  meta: {
    sessionId: string;
    title?: string;
    cwd: string;
    systemPrompt?: { mode: "overwrite" | "append"; text: string };
    permissionMode: "allow_all" | "forward" | "deny_all";
    deliveryMode: "inject" | "queue";
    activeTarget?: ModelTarget;
    fallbackTargets?: ModelTarget[];
    routeChain?: string[];
    mcpServers?: unknown[];
    bindings?: Record<string, AccountBinding>;
  };
  busy: boolean;
  inFlight?: InFlightTurnSnapshot | null;
  events: CanonicalEvent[];
}

export interface RequestTrace {
  id: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
  direction: string;
  method: string;
  sessionId?: string;
  accountId?: string;
  pluginId?: string;
  model?: string;
  status: string;
  stopReason?: string;
  inputTokens?: number;
  outputTokens?: number;
  summary: string;
  error?: string;
  payload: unknown;
}

export interface RunActionResult {
  ok: boolean;
  message: string;
  data?: unknown;
}

export type ConnectionState = "connecting" | "live" | "reconnecting" | "error";

interface AcpCallbacks {
  onStatus: (state: ConnectionState, label: string) => void;
  onNotification: (method: string, params: Record<string, unknown>) => void;
  onRequest?: (
    method: string,
    params: Record<string, unknown>
  ) => Promise<unknown>;
  onWire: (entry: WireEntry) => void;
  onReconnected: () => void;
}

export class AcpClient {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private readyPromise: Promise<unknown> | null = null;
  private closed = false;

  constructor(private readonly url: string, private readonly cb: AcpCallbacks) {}

  connect(): Promise<unknown> {
    this.closed = false;
    this.cb.onStatus("connecting", "Connecting ACP…");
    this.readyPromise = new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = async () => {
        try {
          const init = (await this.sendRaw("initialize", {
            protocolVersion: 1,
            clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
            clientInfo: { name: "omni-dashboard", version: "2.3.0" },
          })) as { protocolVersion: number; agentInfo?: { name?: string; version?: string } };
          await this.sendRaw("_omni/subscribe", {});
          const name = init.agentInfo?.name ?? "omni";
          const ver = init.agentInfo?.version ?? "";
          this.cb.onStatus("live", `ACP v${init.protocolVersion} · ${name} ${ver}`.trim());
          resolve(init);
        } catch (err) {
          const e = err instanceof Error ? err : new Error(String(err));
          this.cb.onStatus("error", `ACP init failed`);
          reject(e);
        }
      };

      ws.onmessage = (evt) => {
        let frame: RpcFrame;
        try {
          frame = JSON.parse(String(evt.data)) as RpcFrame;
        } catch {
          return;
        }
        this.cb.onWire({
          at: new Date().toLocaleTimeString(),
          dir: "in",
          method: frame.method ?? (frame.error ? "error" : "result"),
          id: frame.id,
          frame,
        });
        if (frame.id != null && !frame.method && typeof frame.id === "number") {
          const slot = this.pending.get(frame.id);
          if (slot) {
            this.pending.delete(frame.id);
            if (frame.error) {
              slot.reject(new Error(frame.error.message || `RPC error ${frame.error.code}`));
            } else {
              slot.resolve(frame.result);
            }
          }
        } else if (frame.method && frame.id != null) {
          // Bidirectional server -> client ACP request (e.g. `session/request_permission`).
          const reqId = frame.id;
          const reqMethod = frame.method;
          const reqParams = (frame.params as Record<string, unknown>) ?? {};
          const handler = this.cb.onRequest;
          if (!handler) {
            this.sendResponse(reqId, undefined, {
              code: -32601,
              message: `client does not implement ${reqMethod}`,
            });
          } else {
            void handler(reqMethod, reqParams)
              .then((res) => this.sendResponse(reqId, res))
              .catch((err) =>
                this.sendResponse(reqId, undefined, {
                  code: -32603,
                  message: err instanceof Error ? err.message : String(err),
                })
              );
          }
        } else if (frame.method && frame.id == null) {
          this.cb.onNotification(frame.method, (frame.params as Record<string, unknown>) ?? {});
        }
      };

      ws.onclose = () => {
        for (const [, slot] of this.pending) {
          slot.reject(new Error("ACP WebSocket closed"));
        }
        this.pending.clear();
        if (this.closed) return;
        this.cb.onStatus("reconnecting", "Reconnecting ACP…");
        window.setTimeout(() => {
          if (!this.closed) {
            this.connect().then(() => this.cb.onReconnected()).catch(() => {});
          }
        }, 1600);
      };
    });
    return this.readyPromise;
  }

  disconnect() {
    this.closed = true;
    this.ws?.close();
  }

  async request<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.readyPromise) await this.readyPromise;
    return (await this.sendRaw(method, params)) as T;
  }

  notify(method: string, params: Record<string, unknown> = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const frame: RpcFrame = { jsonrpc: "2.0", method, params };
    this.cb.onWire({ at: new Date().toLocaleTimeString(), dir: "out", method, frame });
    this.ws.send(JSON.stringify(frame));
  }

  private sendResponse(
    id: number | string,
    result?: unknown,
    error?: { code: number; message: string }
  ) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const frame: RpcFrame = error
      ? { jsonrpc: "2.0", id, error }
      : { jsonrpc: "2.0", id, result: result ?? null };
    this.cb.onWire({
      at: new Date().toLocaleTimeString(),
      dir: "out",
      method: error ? "error" : "result",
      id,
      frame,
    });
    this.ws.send(JSON.stringify(frame));
  }

  private sendRaw(method: string, params: Record<string, unknown>): Promise<unknown> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("ACP WebSocket is not connected"));
    }
    const id = this.nextId++;
    const frame: RpcFrame = { jsonrpc: "2.0", id, method, params };
    this.cb.onWire({ at: new Date().toLocaleTimeString(), dir: "out", method, id, frame });
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws!.send(JSON.stringify(frame));
    });
  }
}
