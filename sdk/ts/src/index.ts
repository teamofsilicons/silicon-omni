/**
 * @teamofsilicons/omni-acp — Zero-dependency TypeScript / Node.js ACP v1 client SDK
 * for the Omni multi-harness agent orchestrator.
 *
 * Transports supported out of the box:
 *   1. Unix Domain Socket (`~/.omni/omni.sock`) — sub-millisecond local IPC
 *   2. Stdio (`omni acp`) — process-scoped ACP bridge (or `--standalone`)
 *   3. WebSocket (`ws://127.0.0.1:4242/acp`) — browser, Electron, or remote host
 */

import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

export type PermissionMode = "allow_all" | "forward" | "deny_all";
export type DeliveryMode = "inject" | "queue";
export type SystemPromptMode = "overwrite" | "append";

export type CanonicalEffort = "none" | "low" | "medium" | "high" | "xhigh" | "max";

export interface EffortFallbackEntry {
  requested: CanonicalEffort;
  supported: boolean;
  effective: CanonicalEffort;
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

export interface FamilyRoutingPolicy {
  family: string;
  tierOrder: PlanTier[];
  roundRobinPerSession: boolean;
  accountOrder?: string[];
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

export interface ModelTarget {
  accountId: string;
  model: string;
  effort?: string;
  fastMode?: boolean;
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

export type PowerState = "active" | "sleeping";

export interface HealthInfo {
  ok: boolean;
  version: string;
  omniHome: string;
  socketPath: string;
  uptimeSecs: number;
  powerState?: PowerState;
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

export interface MetricsReport {
  uptimeSecs: number;
  powerState?: PowerState;
  connectedClients?: number;
  idleSecs?: number;
  sleepAfterSecs?: number;
  sleepingSince?: string | null;
  lastPluginPingAt?: string | null;
  sessionCount: number;
  loadedConductors: number;
  warmHarnesses: number;
  warmPlugins?: number;
  busySessions: number;
  accountCount: number;
  pluginCount: number;
  caches: {
    limitsEntries: number;
    limitsValid?: number;
    modelsAccounts?: number;
    modelsValid?: number;
    modelsWarm: boolean;
    pluginsEntries?: number;
    pluginsValid?: number;
    pluginsWarm: boolean;
  };
}

export interface QuotaMeter {
  id: string;
  label: string;
  slot?: string;
  kind: string;
  state?: string;
  windowSecs?: number;
  isOverage?: boolean;
  used?: number;
  limit?: number;
  remaining?: number;
  usedRatio?: number;
  unit: string;
  resetAt?: string;
  fetchedAt: string;
}

export interface AccountLimitsReport {
  accountId: string;
  pluginId: string;
  authenticated: boolean;
  plan?: {
    tierId?: string;
    displayName?: string;
    billingModel: string;
    extraUsageEnabled?: boolean;
  };
  meters: QuotaMeter[];
  error?: string;
  fetchedAt?: string;
  expiresAt?: string;
  cacheTtlSecs?: number;
  fromCache?: boolean;
}

export interface AccountRecommendation {
  accountId: string;
  label: string;
  pluginId: string;
  authenticated: boolean;
  score: number;
  status: string;
  bottleneck?: string | null;
}

export interface RecommendResult {
  recommended: AccountRecommendation | null;
  candidates: AccountRecommendation[];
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

export interface TurnUsage {
  inputTokens?: number;
  outputTokens?: number;
  cachedInputTokens?: number;
  contextUsed?: number;
  contextSize?: number;
}

export interface PromptResult {
  stopReason: string;
  usage?: TurnUsage;
  _meta?: {
    omni?: {
      reason?: string;
      failover?: { from: string; to: string; reason: string };
      injected?: boolean;
      mode?: string;
    };
  };
}

export interface SessionUpdateNotification {
  sessionId: string;
  update: {
    sessionUpdate: string;
    content?: { type: string; text?: string; mimeType?: string; data?: string };
    toolCallId?: string;
    title?: string;
    kind?: string;
    status?: string;
    rawInput?: unknown;
    rawOutput?: unknown;
    entries?: Array<{ content: string; status: string; priority?: string }>;
    used?: number;
    size?: number;
    usage?: TurnUsage;
  };
  _meta?: {
    omni?: {
      accountId?: string;
      pluginId?: string;
      model?: string;
      inFlightReplay?: boolean;
    };
  };
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | string;
}

export interface PermissionRequestParams {
  sessionId: string;
  toolCall: Record<string, unknown>;
  options: PermissionOption[];
}

export interface PermissionResult {
  outcome:
    | { outcome: "selected"; optionId: string }
    | { outcome: "cancelled" };
}

export type PermissionHandler = (
  params: PermissionRequestParams
) => Promise<PermissionResult> | PermissionResult;

export interface CreateSessionOptions {
  cwd: string;
  sessionId?: string;
  title?: string;
  /** Target canonical selector (`claude/opus/>4.5/high/fast`), work category (`design`), or `<account_id>/<model_id>` */
  model?: string;
  /** Ordered fallback list of canonical selectors, work categories, or explicit targets. Retries from the start on failure. */
  models?: string[];
  effort?: CanonicalEffort | string;
  fastMode?: boolean;
  /** Ordered fallback selectors or `<account_id>/<model_id>` targets for automatic quota/crash failover */
  fallbackTargets?: string[];
  permissionMode?: PermissionMode;
  deliveryMode?: DeliveryMode;
  systemPrompt?: string | { mode?: SystemPromptMode; text: string };
  mcpServers?: unknown[];
}

export interface ForkSessionOptions {
  sessionId: string;
  /** Optional custom Omni session ID for the forked session */
  newSessionId?: string;
  atSeq?: number;
  cwd?: string;
  model?: string;
  effort?: string;
  title?: string;
}

export interface RenameSessionResult {
  sessionId: string;
  previousSessionId?: string | null;
  meta: Record<string, unknown>;
}

export interface AcpContentBlock {
  type: "text" | "image" | "resource" | "resource_link";
  text?: string;
  mimeType?: string;
  data?: string;
  uri?: string;
  name?: string;
  resource?: { uri: string; mimeType?: string; text?: string };
}

interface RpcFrame {
  jsonrpc: "2.0";
  id?: number | string;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

interface LineTransport {
  send(line: string): void;
  onLine(cb: (line: string) => void): void;
  onClose(cb: (err?: Error) => void): void;
  close(): void;
}

function createLineReader(
  onData: (cb: (chunk: Buffer | string) => void) => void,
  emitLine: (line: string) => void
) {
  let buf = "";
  onData((chunk) => {
    buf += typeof chunk === "string" ? chunk : chunk.toString("utf8");
    let nl = buf.indexOf("\n");
    while (nl !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.length > 0) emitLine(line);
      nl = buf.indexOf("\n");
    }
  });
}

export class OmniClient {
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (v: unknown) => void; reject: (e: Error) => void }
  >();
  private updateListeners = new Set<(u: SessionUpdateNotification) => void>();
  private eventListeners = new Set<(e: Record<string, unknown>) => void>();
  private permissionHandler: PermissionHandler | null = null;
  private closed = false;

  private constructor(private readonly transport: LineTransport) {
    this.transport.onLine((line) => this.handleLine(line));
    this.transport.onClose((err) => {
      this.closed = true;
      const reason = err ?? new Error("Omni ACP connection closed");
      for (const [, slot] of this.pending) {
        slot.reject(reason);
      }
      this.pending.clear();
    });
  }

  /** Default Omni Unix domain socket path (`$OMNI_HOME/omni.sock` or `~/.omni/omni.sock`). */
  static defaultSocketPath(): string {
    const home = process.env.OMNI_HOME || path.join(os.homedir(), ".omni");
    return path.join(home, "omni.sock");
  }

  /** Connect directly to the persistent Omni daemon over its local Unix domain socket. */
  static async connectSocket(
    socketPath = OmniClient.defaultSocketPath(),
    clientInfo: { name: string; version: string } = { name: "omni-acp-ts", version: "0.1.0" }
  ): Promise<OmniClient> {
    const sock = await new Promise<net.Socket>((resolve, reject) => {
      const s = net.createConnection(socketPath);
      const onErr = (err: Error) => reject(err);
      s.once("error", onErr);
      s.once("connect", () => {
        s.off("error", onErr);
        resolve(s);
      });
    });

    const lineCbs: Array<(l: string) => void> = [];
    const closeCbs: Array<(e?: Error) => void> = [];
    createLineReader(
      (cb) => sock.on("data", cb),
      (line) => lineCbs.forEach((fn) => fn(line))
    );
    sock.on("close", () => closeCbs.forEach((fn) => fn()));
    sock.on("error", (err) => closeCbs.forEach((fn) => fn(err)));

    const client = new OmniClient({
      send: (line) => sock.write(`${line}\n`),
      onLine: (cb) => lineCbs.push(cb),
      onClose: (cb) => closeCbs.push(cb),
      close: () => sock.end(),
    });
    await client.initialize(clientInfo);
    return client;
  }

  /** Connect over stdio by spawning `omni acp` (or `omni acp --standalone`). */
  static async connectStdio(
    opts: {
      command?: string;
      args?: string[];
      env?: NodeJS.ProcessEnv;
      clientInfo?: { name: string; version: string };
    } = {}
  ): Promise<OmniClient> {
    const child: ChildProcessWithoutNullStreams = spawn(
      opts.command ?? "omni",
      opts.args ?? ["acp"],
      {
        stdio: ["pipe", "pipe", "pipe"],
        env: opts.env ?? process.env,
      }
    );

    const lineCbs: Array<(l: string) => void> = [];
    const closeCbs: Array<(e?: Error) => void> = [];
    createLineReader(
      (cb) => child.stdout.on("data", cb),
      (line) => lineCbs.forEach((fn) => fn(line))
    );
    child.on("exit", () => closeCbs.forEach((fn) => fn()));
    child.on("error", (err) => closeCbs.forEach((fn) => fn(err)));

    const client = new OmniClient({
      send: (line) => child.stdin.write(`${line}\n`),
      onLine: (cb) => lineCbs.push(cb),
      onClose: (cb) => closeCbs.push(cb),
      close: () => {
        child.stdin.end();
        child.kill();
      },
    });
    await client.initialize(opts.clientInfo ?? { name: "omni-acp-ts", version: "0.1.0" });
    return client;
  }

  /** Connect over WebSocket (`ws://127.0.0.1:4242/acp`) using native global WebSocket (Node 22+ or browser). */
  static async connectWebSocket(
    url = "ws://127.0.0.1:4242/acp",
    clientInfo: { name: string; version: string } = { name: "omni-acp-ts", version: "0.1.0" }
  ): Promise<OmniClient> {
    const WsCtor = globalThis.WebSocket;
    if (!WsCtor) {
      throw new Error("globalThis.WebSocket is unavailable (requires Node 22+ or browser)");
    }
    const ws = await new Promise<WebSocket>((resolve, reject) => {
      const w = new WsCtor(url);
      w.addEventListener("open", () => resolve(w), { once: true });
      w.addEventListener("error", () => reject(new Error(`WebSocket connection failed: ${url}`)), {
        once: true,
      });
    });

    const lineCbs: Array<(l: string) => void> = [];
    const closeCbs: Array<(e?: Error) => void> = [];
    ws.addEventListener("message", (evt) => {
      const data = typeof evt.data === "string" ? evt.data : String(evt.data);
      lineCbs.forEach((fn) => fn(data));
    });
    ws.addEventListener("close", () => closeCbs.forEach((fn) => fn()));

    const client = new OmniClient({
      send: (line) => ws.send(line),
      onLine: (cb) => lineCbs.push(cb),
      onClose: (cb) => closeCbs.push(cb),
      close: () => ws.close(),
    });
    await client.initialize(clientInfo);
    return client;
  }

  /** Register a bidirectional approval handler for `PermissionMode: "forward"` (Supervised mode). */
  onPermissionRequest(handler: PermissionHandler | null): void {
    this.permissionHandler = handler;
  }

  /** Subscribe to live ACP `session/update` streaming chunks. Returns an unsubscribe function. */
  onSessionUpdate(listener: (u: SessionUpdateNotification) => void): () => void {
    this.updateListeners.add(listener);
    return () => this.updateListeners.delete(listener);
  }

  /** Subscribe to Omni state/canonical `_omni/event` broadcasts. */
  onOmniEvent(listener: (e: Record<string, unknown>) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }

  /** Raw JSON-RPC 2.0 request. */
  request<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.closed) {
      return Promise.reject(new Error("Omni ACP client is closed"));
    }
    const id = this.nextId++;
    const frame: RpcFrame = { jsonrpc: "2.0", id, method, params };
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
      });
      this.transport.send(JSON.stringify(frame));
    });
  }

  /** Raw JSON-RPC 2.0 notification. */
  notify(method: string, params: Record<string, unknown> = {}): void {
    if (this.closed) return;
    this.transport.send(JSON.stringify({ jsonrpc: "2.0", method, params }));
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.transport.close();
  }

  // ---- Core ACP v1 & `_omni/*` methods ----

  async initialize(clientInfo: { name: string; version: string }) {
    return this.request<Record<string, unknown>>("initialize", {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
      clientInfo,
    });
  }

  health(): Promise<HealthInfo> {
    return this.request("_omni/health");
  }

  metrics(): Promise<MetricsReport> {
    return this.request("_omni/metrics");
  }

  subscribeEvents(): Promise<{ subscribed: boolean }> {
    return this.request("_omni/subscribe");
  }

  listModels(opts?: string | { accountId?: string; force?: boolean }): Promise<ModelEntry[]> {
    const params =
      typeof opts === "string"
        ? { accountId: opts }
        : {
            ...(opts?.accountId ? { accountId: opts.accountId } : {}),
            ...(opts?.force ? { force: true } : {}),
          };
    return this.request("_omni/models/list", params);
  }

  /** Fetch the full model catalog including per-account `allowsCustomModels` capabilities & prefix hints. */
  getModelsCatalog(
    opts?: string | { accountId?: string; force?: boolean }
  ): Promise<ModelsCatalogReport> {
    const params =
      typeof opts === "string"
        ? { accountId: opts }
        : {
            ...(opts?.accountId ? { accountId: opts.accountId } : {}),
            ...(opts?.force ? { force: true } : {}),
          };
    return this.request("_omni/models/catalog", params);
  }

  sleepDaemon(force = false): Promise<{
    powerState: PowerState;
    sleepingSince: string;
    shutdownHarnesses: number;
    shutdownPlugins: number;
  }> {
    return this.request("_omni/daemon/sleep", { force });
  }

  listAccounts(includeAuth = false): Promise<Array<Record<string, unknown>>> {
    return this.request("_omni/accounts/list", { includeAuth });
  }

  getLimits(opts: { accountId?: string; force?: boolean } = {}): Promise<AccountLimitsReport[]> {
    return this.request("_omni/limits/get", opts as Record<string, unknown>);
  }

  recommendAccount(opts: { pluginId?: string; force?: boolean } = {}): Promise<RecommendResult> {
    return this.request("_omni/accounts/recommend", opts as Record<string, unknown>);
  }

  listSessions(): Promise<SessionSummary[]> {
    return this.request("_omni/sessions/list");
  }

  inspectSession(sessionId: string): Promise<Record<string, unknown>> {
    return this.request("_omni/sessions/inspect", { sessionId });
  }

  async createSession(opts: CreateSessionOptions): Promise<{
    sessionId: string;
    configOptions: unknown[];
    _meta?: { omni?: { route?: RouteResolution } };
  }> {
    const params: Record<string, unknown> = {
      cwd: opts.cwd,
      mcpServers: opts.mcpServers ?? [],
      _meta: {
        omni: {
          ...(opts.sessionId ? { sessionId: opts.sessionId } : {}),
          ...(opts.title ? { title: opts.title } : {}),
          ...(opts.model ? { model: opts.model } : {}),
          ...(opts.models?.length ? { models: opts.models } : {}),
          ...(opts.effort ? { effort: opts.effort } : {}),
          ...(opts.fastMode !== undefined ? { fastMode: opts.fastMode } : {}),
          ...(opts.fallbackTargets?.length ? { fallbackTargets: opts.fallbackTargets } : {}),
          ...(opts.permissionMode ? { permissionMode: opts.permissionMode } : {}),
          ...(opts.deliveryMode ? { deliveryMode: opts.deliveryMode } : {}),
        },
      },
    };
    if (opts.systemPrompt) {
      params.systemPrompt = opts.systemPrompt;
    }
    return this.request("session/new", params);
  }

  loadSession(sessionId: string, cwd: string, mcpServers: unknown[] = []) {
    return this.request<{ configOptions: unknown[] }>("session/load", {
      sessionId,
      cwd,
      mcpServers,
    });
  }

  warmSession(sessionId: string): Promise<Record<string, unknown>> {
    return this.request("_omni/sessions/warm", { sessionId });
  }

  forkSession(opts: ForkSessionOptions): Promise<{
    sessionId: string;
    meta: Record<string, unknown>;
    configOptions: unknown[];
  }> {
    return this.request("_omni/sessions/fork", opts as unknown as Record<string, unknown>);
  }

  /**
   * Rename a session's title and/or Omni session ID.
   * Pass a string to update only the title (backward-compatible), or an object
   * `{ newSessionId?, title? }` to atomically rename the Omni session ID while
   * keeping all native provider session bindings intact.
   */
  renameSession(
    sessionId: string,
    opts: string | { newSessionId?: string; title?: string }
  ): Promise<RenameSessionResult> {
    const payload =
      typeof opts === "string"
        ? { sessionId, title: opts }
        : {
            sessionId,
            ...(opts.newSessionId ? { newSessionId: opts.newSessionId } : {}),
            ...(opts.title !== undefined ? { title: opts.title } : {}),
          };
    return this.request("_omni/sessions/rename", payload);
  }

  /**
   * Atomically rename an Omni session's ID (e.g. `alice` -> `alice-archive-2026-11-25`)
   * while preserving all canonical history, warm harnesses, and native provider bindings.
   */
  renameSessionId(
    sessionId: string,
    newSessionId: string,
    title?: string
  ): Promise<RenameSessionResult> {
    return this.renameSession(sessionId, {
      newSessionId,
      ...(title !== undefined ? { title } : {}),
    });
  }

  deleteSession(sessionId: string): Promise<{ ok: boolean; sessionId: string }> {
    return this.request("_omni/sessions/delete", { sessionId });
  }

  setConfigOption(sessionId: string, configId: string, value: string) {
    return this.request<{ configOptions: unknown[] }>("session/set_config_option", {
      sessionId,
      configId,
      value,
    });
  }

  setModel(sessionId: string, spec: string) {
    return this.setConfigOption(sessionId, "model", spec);
  }

  setEffort(sessionId: string, effort: CanonicalEffort | "") {
    return this.setConfigOption(sessionId, "effort", effort);
  }

  setFastMode(sessionId: string, enabled: boolean) {
    return this.setConfigOption(sessionId, "fast_mode", enabled ? "true" : "false");
  }

  setFallbackTargets(sessionId: string, specs: string[]) {
    return this.setConfigOption(sessionId, "fallback_targets", JSON.stringify(specs));
  }

  /** Set the session's ordered canonical route chain (categories, 4-key queries, or explicit specs). */
  setRoute(sessionId: string, selectors: string[]) {
    return this.setConfigOption(sessionId, "route", JSON.stringify(selectors));
  }

  /** Get the current Omni routing config (tier ladders, work categories, replacement rules). */
  getRouting(): Promise<RoutingConfig> {
    return this.request("_omni/routing/get");
  }

  /** Save an updated Omni routing config. */
  updateRouting(config: RoutingConfig): Promise<RoutingConfig> {
    return this.request("_omni/routing/update", { config });
  }

  /** Preview how Omni resolves a canonical query, work category, or ordered fallback list. */
  resolveRoute(
    input:
      | string
      | string[]
      | {
          query?: string;
          selectors?: string[];
          effort?: CanonicalEffort | string;
          fastMode?: boolean;
          advanceRoundRobin?: boolean;
        }
  ): Promise<RouteResolution> {
    const params =
      typeof input === "string"
        ? { query: input }
        : Array.isArray(input)
        ? { selectors: input }
        : (input as Record<string, unknown>);
    return this.request("_omni/routing/resolve", params);
  }

  /** Sync work categories from upstream (`omni.teamofsilicons.com/categories.json`) using 3-way merge. */
  syncCategories(url?: string): Promise<CategoriesSyncReport> {
    return this.request("_omni/routing/sync", url ? { url } : {});
  }

  /** Reset a work category back to its upstream / built-in default (clearing any pending merge conflict). */
  resetCategory(categoryId: string): Promise<RoutingConfig> {
    return this.request("_omni/routing/reset_category", { categoryId });
  }

  setPermissionMode(sessionId: string, mode: PermissionMode) {
    return this.setConfigOption(sessionId, "permission_mode", mode);
  }

  setCwd(sessionId: string, cwd: string) {
    return this.setConfigOption(sessionId, "cwd", cwd);
  }

  cancel(sessionId: string): void {
    this.notify("session/cancel", { sessionId });
  }

  prompt(sessionId: string, prompt: string | AcpContentBlock[]): Promise<PromptResult> {
    const blocks: AcpContentBlock[] =
      typeof prompt === "string" ? [{ type: "text", text: prompt }] : prompt;
    return this.request<PromptResult>("session/prompt", { sessionId, prompt: blocks });
  }

  /**
   * Ergonomic AsyncGenerator that yields every live `session/update` notification
   * for `sessionId` as tokens stream in, and returns the final `PromptResult`.
   */
  async *promptStream(
    sessionId: string,
    prompt: string | AcpContentBlock[]
  ): AsyncGenerator<SessionUpdateNotification, PromptResult, void> {
    const queue: SessionUpdateNotification[] = [];
    let notifyWaiter: (() => void) | null = null;
    let done = false;
    let finalResult: PromptResult | undefined;
    let finalError: Error | undefined;

    const wake = () => {
      if (notifyWaiter) {
        const fn = notifyWaiter;
        notifyWaiter = null;
        fn();
      }
    };

    const unsub = this.onSessionUpdate((u) => {
      if (u.sessionId === sessionId) {
        queue.push(u);
        wake();
      }
    });

    this.prompt(sessionId, prompt).then(
      (res) => {
        finalResult = res;
        done = true;
        wake();
      },
      (err) => {
        finalError = err instanceof Error ? err : new Error(String(err));
        done = true;
        wake();
      }
    );

    try {
      while (!done || queue.length > 0) {
        if (queue.length > 0) {
          yield queue.shift()!;
        } else if (!done) {
          await new Promise<void>((r) => {
            notifyWaiter = r;
          });
        }
      }
    } finally {
      unsub();
    }

    if (finalError) throw finalError;
    return finalResult!;
  }

  // ---- Wire dispatcher ----

  private handleLine(line: string) {
    let frame: RpcFrame;
    try {
      frame = JSON.parse(line) as RpcFrame;
    } catch {
      return;
    }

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
      return;
    }

    if (frame.method && frame.id != null) {
      const reqId = frame.id;
      if (frame.method === "session/request_permission") {
        const params = frame.params as PermissionRequestParams;
        const handler = this.permissionHandler;
        if (!handler) {
          this.sendResponse(reqId, { outcome: { outcome: "cancelled" } });
        } else {
          Promise.resolve(handler(params)).then(
            (res) => this.sendResponse(reqId, res),
            () => this.sendResponse(reqId, { outcome: { outcome: "cancelled" } })
          );
        }
      } else {
        this.sendError(reqId, -32601, `method not implemented by client: ${frame.method}`);
      }
      return;
    }

    if (frame.method === "session/update" && frame.params) {
      const notif = frame.params as SessionUpdateNotification;
      this.updateListeners.forEach((fn) => fn(notif));
    } else if (frame.method === "_omni/event" && frame.params) {
      const ev = frame.params as Record<string, unknown>;
      this.eventListeners.forEach((fn) => fn(ev));
    }
  }

  private sendResponse(id: number | string, result: unknown) {
    if (this.closed) return;
    this.transport.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
  }

  private sendError(id: number | string, code: number, message: string) {
    if (this.closed) return;
    this.transport.send(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }));
  }
}
