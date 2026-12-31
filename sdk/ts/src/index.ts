/**
 * @teamofsilicons/omni-acp — Zero-dependency TypeScript / Node.js ACP v1 client SDK
 * for the Omni multi-harness agent orchestrator.
 *
 * Transports supported out of the box:
 *   1. Unix Domain Socket (`~/.omni/omni.sock`) — sub-millisecond local IPC
 *   2. Stdio (`omni acp`) — process-scoped ACP bridge (or `--standalone`)
 *   3. WebSocket (`ws://127.0.0.1:4242/acp`) — browser, Electron, or remote host
 */

import * as http from "node:http";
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
  /** What an app has said about storing this session. Missing if it said nothing. */
  storage?: SessionStorage;
}

/** `agent` is the default. `getStorage()` says what each one keeps, whom it is for and how much it saves. */
export type StorageProfile = "agent" | "editor" | "ephemeral" | "complete";

/** How much is left of an older part of a session. Each level keeps less than the one before. */
export type StorageLevel = "full" | "packed" | "trimmed" | "steps" | "talk" | "summary" | "deleted";

export interface SessionStorageOptions {
  /** Another profile for this session only. An empty string goes back to Omni's own. */
  profile?: StorageProfile | "";
  /** `subagent` and `job` count as finished once they go quiet, so they shrink sooner than `main`. */
  role?: "main" | "subagent" | "job";
  /** Never shrink this session, and keep the provider's copy. */
  pin?: boolean;
}

export interface SessionStorage {
  profile?: StorageProfile;
  role: "main" | "subagent" | "job";
  pin?: boolean;
  archivedAt?: string;
  archiveLevel?: StorageLevel;
}

export interface StorageProfileInfo {
  name: StorageProfile;
  madeFor: string;
  whatItDoes: string;
  default: boolean;
  /** GB left where `complete` needs 100, after a year of the same work. */
  gbOf100: number;
  gbOf100AfterAMonth: number;
  /** Level to age, such as `{ trimmed: "1d", steps: "3d", talk: "7d" }`. */
  history: Partial<Record<StorageLevel, string>>;
  finished: Partial<Record<StorageLevel, string>>;
  archived: Partial<Record<StorageLevel, string>>;
  providerCopies: string;
  logs: { keep: string; maxSize: string };
}

/** `storage.toml`. Every value is optional and changes the one of the profile. */
export interface StorageConfig {
  profile?: StorageProfile;
  max_total?: string;
  apply_to_past?: boolean;
  count_reads?: boolean;
  history?: Partial<Record<`${Exclude<StorageLevel, "full">}_after`, string>>;
  finished?: Partial<Record<`${Exclude<StorageLevel, "full">}_after`, string>>;
  archived?: Partial<Record<`${Exclude<StorageLevel, "full">}_after`, string>>;
  provider_copies?: { keep?: string };
  logs?: { keep?: string; max_size?: string };
}

export interface StorageFreed {
  count: number;
  bytes: number;
}

export interface StorageRound {
  at: string;
  dryRun: boolean;
  profile: string;
  durationMs: number;
  sessions: StorageFreed;
  deletedSessions: StorageFreed;
  pictures: StorageFreed;
  providerCopies: StorageFreed;
  logs: StorageFreed;
  freedBytes: number;
  problems: string[];
}

export interface StorageReport {
  profile: StorageProfile;
  config: StorageConfig;
  configPath: string;
  /** What is wrong with `storage.toml`. Omni cuts nothing until it is fixed. */
  problem: string | null;
  profiles: StorageProfileInfo[];
  usage: {
    sessions: StorageFreed & { packedBytes: number };
    pictures: { bytes: number };
    providerCopies: StorageFreed & { inUseCount: number; inUseBytes: number };
    logs: { bytes: number };
    providerSettings: { bytes: number };
    programs: { bytes: number };
    olderVersions: StorageFreed;
    total: { bytes: number };
  };
  freedSoFar: number;
  lastCheck: string;
  /** The last clean-up that freed anything or had a problem. */
  lastRound: StorageRound | null;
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
      /** The conversation was too long for the model, so it got a shorter history. */
      historyShortened?: boolean;
      /** How many pictures of this message the agent could not take. The model was told, but did not see them. */
      picturesNotSent?: number;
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
  /** How long this session keeps its details. */
  storage?: SessionStorageOptions;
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

// ---- Schema-driven Authentication & Remote OAuth Helpers ----

export type AuthStatus = "authenticated" | "expired" | "unauthenticated";

export type AuthMethodKind =
  | "oauth"
  | "api_key"
  | "device_code"
  | "local_endpoint"
  | "terminal"
  | "custom";

export interface AuthMethodDescriptor {
  slot: string;
  methodId: string;
  label: string;
  description?: string;
  kind: AuthMethodKind;
}

export interface AuthSlotStatus {
  slot: string;
  status: AuthStatus;
  methodId?: string;
  identity?: string;
  expiresAt?: string;
  detail?: string;
}

export interface AccountAuthReport {
  status: AuthStatus;
  slots: AuthSlotStatus[];
}

export interface AuthFormField {
  name: string;
  label: string;
  kind?: "text" | "secret" | "url" | "select";
  required?: boolean;
  placeholder?: string;
  defaultValue?: string;
  options?: Array<{ value: string; label: string }>;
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
  | {
      kind: "form";
      step_id: string;
      title: string;
      description?: string;
      fields: AuthFormField[];
    }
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
  | {
      kind: "done";
      status: AuthStatus;
      identity?: string;
      message?: string;
    };

export interface LoopbackRedirectInfo {
  host: string;
  port: number;
  pathname: string;
  origin: string;
}

export interface CapturedOAuthCallback {
  redirectUrl: string;
  code?: string;
  state?: string;
  error?: string;
  errorDescription?: string;
}

export interface LocalCallbackListenerOptions {
  /** Override bind address (defaults to `127.0.0.1`, or `::1` when redirect_uri host is `[::1]`). */
  bindHost?: string;
  /** Custom HTML page served to the user's browser once the callback is captured. */
  successHtml?: string;
  /** Custom HTML page served when the provider redirected with `?error=...`. */
  errorHtml?: string;
}

export interface LocalOAuthCallbackListener {
  redirectUri: string;
  port: number;
  waitForCallback: Promise<CapturedOAuthCallback>;
  close(): Promise<void>;
}

export interface CompleteOAuthOptions extends LocalCallbackListenerOptions {
  /**
   * Called once Omni (and any local loopback callback listener) is ready so the app can
   * open `authorizeUrl` in the user's browser or display it in UI.
   */
  openUrl?: (
    authorizeUrl: string,
    info: {
      mode: "local_listener_proxy" | "direct_local" | "paste_code";
      redirectUri?: string;
    }
  ) => void | Promise<void>;
  /**
   * Optional manual fallback hook (for `paste_code` flows or when the user pastes a
   * redirect URL / code manually while waiting). Resolve with the pasted URL or code.
   */
  onManualUrl?: (prompt: string) => Promise<string | null | undefined>;
  /**
   * When `true` (default), attempts to bind a temporary local HTTP server on
   * `callback.redirect_uri`'s loopback port so remote Omni servers can complete browser
   * OAuth seamlessly. Automatically falls back to direct polling if the port is already
   * bound locally (`EADDRINUSE` — meaning Omni is running on the same machine).
   */
  listenLocally?: boolean;
  /** Overall timeout in milliseconds (defaults to 5 minutes). */
  timeoutMs?: number;
  /** Optional AbortSignal to cancel the OAuth flow and clean up remote listeners. */
  signal?: AbortSignal;
}

const DEFAULT_CALLBACK_SUCCESS_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Omni Sign-in Complete</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:460px;margin:12vh auto;padding:0 20px;color:#111">
<h2>Sign-in received</h2>
<p>Your authorization callback was forwarded to Omni. You can close this browser tab and return to your application.</p>
</body></html>`;

const DEFAULT_CALLBACK_ERROR_HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>Omni Sign-in Failed</title></head>
<body style="font-family:system-ui,-apple-system,sans-serif;max-width:460px;margin:12vh auto;padding:0 20px;color:#111">
<h2>Sign-in was not completed</h2>
<p>The provider returned an authentication error. Return to your application to retry.</p>
</body></html>`;

/**
 * Parse a loopback HTTP `redirect_uri` (e.g. `http://localhost:54321/callback` or
 * `http://127.0.0.1:1455/auth/callback`). Returns `null` for non-loopback or HTTPS URLs.
 */
export function parseLoopbackRedirectUri(redirectUri: string): LoopbackRedirectInfo | null {
  try {
    const parsed = new URL(redirectUri.trim());
    if (parsed.protocol !== "http:") return null;
    const host = parsed.hostname;
    if (host !== "localhost" && host !== "127.0.0.1" && host !== "::1" && host !== "[::1]") {
      return null;
    }
    const port = Number(parsed.port);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
    const originHost = host === "::1" ? "[::1]" : host;
    return {
      host,
      port,
      pathname: parsed.pathname || "/",
      origin: `http://${originHost}:${port}`,
    };
  } catch {
    return null;
  }
}

/**
 * Start a temporary local HTTP server listening on the port from `redirectUri` so a
 * desktop/CLI/local application can intercept the browser's `http://localhost:<port>/...`
 * OAuth redirect and forward it to a remote Omni server via `omni.authSubmit(...)`.
 *
 * Returns `null` cleanly if the port is already in use (`EADDRINUSE`) — which is the
 * expected case when Omni is running locally on the same machine and the plugin's CLI
 * already bound that loopback port.
 */
export async function startLocalOAuthCallbackListener(
  redirectUri: string,
  opts: LocalCallbackListenerOptions = {}
): Promise<LocalOAuthCallbackListener | null> {
  const info = parseLoopbackRedirectUri(redirectUri);
  if (!info) return null;

  const bindHost =
    opts.bindHost ?? (info.host === "::1" || info.host === "[::1]" ? "::1" : "127.0.0.1");

  let resolveCb!: (cb: CapturedOAuthCallback) => void;
  let rejectCb!: (err: Error) => void;
  let settled = false;
  const waitForCallback = new Promise<CapturedOAuthCallback>((resolve, reject) => {
    resolveCb = resolve;
    rejectCb = reject;
  });
  // Prevent Node.js unhandledRejection if close() is called before a consumer awaits waitForCallback
  // (callers that await waitForCallback still receive the rejection).
  waitForCallback.catch(() => {});

  const server = http.createServer((req, res) => {
    const reqUrl = req.url || "/";
    if (reqUrl === "/favicon.ico") {
      res.writeHead(404);
      res.end();
      return;
    }

    const fullUrl = `${info.origin}${reqUrl}`;
    let parsed: URL;
    try {
      parsed = new URL(fullUrl);
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Invalid callback URL");
      return;
    }

    const matchesPath =
      parsed.pathname === info.pathname ||
      parsed.searchParams.has("code") ||
      parsed.searchParams.has("error");
    if (!matchesPath) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const error = parsed.searchParams.get("error") ?? undefined;
    const errorDescription = parsed.searchParams.get("error_description") ?? undefined;
    const code = parsed.searchParams.get("code") ?? undefined;
    const state = parsed.searchParams.get("state") ?? undefined;

    res.writeHead(error ? 400 : 200, {
      "Content-Type": "text/html; charset=utf-8",
      Connection: "close",
    });
    res.end(error ? (opts.errorHtml ?? DEFAULT_CALLBACK_ERROR_HTML) : (opts.successHtml ?? DEFAULT_CALLBACK_SUCCESS_HTML));

    if (!settled) {
      settled = true;
      server.close();
      resolveCb({ redirectUrl: fullUrl, code, state, error, errorDescription });
    }
  });

  const bound = await new Promise<boolean>((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off("listening", onListening);
      if (err.code === "EADDRINUSE" || err.code === "EACCES") {
        resolve(false);
      } else {
        reject(err);
      }
    };
    const onListening = () => {
      server.off("error", onError);
      resolve(true);
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(info.port, bindHost);
  });

  if (!bound) {
    try {
      server.close();
    } catch {
      // ignore
    }
    return null;
  }

  return {
    redirectUri,
    port: info.port,
    waitForCallback,
    close: () =>
      new Promise<void>((resolve) => {
        if (!settled) {
          settled = true;
          rejectCb(new Error("Local OAuth callback listener closed"));
        }
        server.close(() => resolve());
      }),
  };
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
    clientInfo: { name: string; version: string } = { name: "omni-acp-ts", version: "2.1.0" }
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
    await client.initialize(opts.clientInfo ?? { name: "omni-acp-ts", version: "2.1.0" });
    return client;
  }

  /** Connect over WebSocket (`ws://127.0.0.1:4242/acp`) using native global WebSocket (Node 22+ or browser). */
  static async connectWebSocket(
    url = "ws://127.0.0.1:4242/acp",
    clientInfo: { name: string; version: string } = { name: "omni-acp-ts", version: "2.1.0" }
  ): Promise<OmniClient> {
    const WsCtor = globalThis.WebSocket;
    if (!WsCtor) {
      throw new Error("globalThis.WebSocket is unavailable (requires Node 22+ or browser)");
    }
    // Omni makes a new key each time it starts. Versions up to 2.4.0 have none and answer with a page.
    const keyUrl = new URL(url.replace(/^ws/, "http"));
    keyUrl.pathname = keyUrl.pathname.replace(/\/$/, "") + "/token";
    const answer = await fetch(keyUrl).then((r) => (r.ok ? r.text() : "")).catch(() => "");
    const protocols = /^[0-9a-f]{32}$/.test(answer) ? ["omni-acp", answer] : [];
    const ws = await new Promise<WebSocket>((resolve, reject) => {
      const w = new WsCtor(url, protocols);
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

  createAccount(
    id: string,
    pluginId: string,
    label?: string
  ): Promise<Record<string, unknown>> {
    return this.request("_omni/accounts/create", {
      id,
      pluginId,
      ...(label ? { label } : {}),
    });
  }

  deleteAccount(accountId: string): Promise<{ ok: boolean }> {
    return this.request("_omni/accounts/delete", { accountId });
  }

  authMethods(pluginId: string): Promise<AuthMethodDescriptor[]> {
    return this.request("_omni/auth/methods", { pluginId });
  }

  authStatus(accountId: string): Promise<AccountAuthReport> {
    return this.request("_omni/auth/status", { accountId });
  }

  authStart(accountId: string, slot: string, methodId: string): Promise<AuthStep> {
    return this.request("_omni/auth/start", { accountId, slot, methodId });
  }

  authSubmit(
    accountId: string,
    stepId: string,
    payload: Record<string, unknown>
  ): Promise<AuthStep> {
    return this.request("_omni/auth/submit", { accountId, stepId, payload });
  }

  authLogout(accountId: string, slot?: string): Promise<{ ok: boolean }> {
    return this.request("_omni/auth/logout", {
      accountId,
      ...(slot ? { slot } : {}),
    });
  }

  /**
   * Complete an `AuthStep` of `kind: "oauth"` seamlessly for both **local** and **remote**
   * Omni daemons across all plugins (`claude-code`, `codex`, `antigravity`, `opencode`, etc.).
   *
   * - For `local_redirect` callbacks: attempts to bind a temporary local HTTP server on
   *   `callback.redirect_uri`'s port.
   *   - When Omni is **remote**, the local server catches the browser's `localhost` redirect
   *     and forwards the full `redirectUrl` to Omni via `_omni/auth/submit`.
   *   - When Omni is **local**, binding returns `EADDRINUSE` (the plugin already owns the port),
   *     so this helper polls `_omni/auth/submit` with `{ poll: true }` directly.
   * - For `paste_code` callbacks (or optional manual fallback): submits the user-provided
   *   redirect URL or authorization code while optionally polling concurrently.
   */
  async completeOAuthStep(
    accountId: string,
    step: Extract<AuthStep, { kind: "oauth" }>,
    opts: CompleteOAuthOptions = {}
  ): Promise<Extract<AuthStep, { kind: "done" }>> {
    const timeoutMs = opts.timeoutMs ?? 5 * 60_000;
    const cb = step.callback;
    const isLocalRedirect = cb.mode === "local_redirect";
    const redirectUri = cb.mode === "local_redirect" ? cb.redirect_uri : undefined;
    const pollIntervalMs =
      cb.mode === "local_redirect"
        ? Math.max(500, cb.poll_interval_ms ?? 1500)
        : cb.poll_interval_ms
          ? Math.max(500, cb.poll_interval_ms)
          : null;

    let listener: LocalOAuthCallbackListener | null = null;
    if (isLocalRedirect && redirectUri && opts.listenLocally !== false) {
      listener = await startLocalOAuthCallbackListener(redirectUri, opts);
    }

    const mode: "local_listener_proxy" | "direct_local" | "paste_code" = isLocalRedirect
      ? listener
        ? "local_listener_proxy"
        : "direct_local"
      : "paste_code";

    const cancelRemote = () =>
      this.authSubmit(accountId, step.step_id, { cancel: true }).catch(() => undefined);

    let finished = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const cleanup = async () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (listener) {
        const l = listener;
        listener = null;
        await l.close().catch(() => undefined);
      }
    };

    try {
      await opts.openUrl?.(step.authorize_url, { mode, redirectUri });

      return await new Promise<Extract<AuthStep, { kind: "done" }>>((resolve, reject) => {
        const finishOk = (doneStep: Extract<AuthStep, { kind: "done" }>) => {
          if (finished) return;
          finished = true;
          void cleanup().finally(() => resolve(doneStep));
        };
        const finishErr = (err: Error, shouldCancelRemote: boolean) => {
          if (finished) return;
          finished = true;
          const tasks: Promise<unknown>[] = [cleanup()];
          if (shouldCancelRemote) tasks.push(cancelRemote());
          void Promise.all(tasks).finally(() => reject(err));
        };

        const submitCallbackValue = async (rawValue: string) => {
          const trimmed = rawValue.trim();
          if (!trimmed || finished) return;
          try {
            const next = await this.authSubmit(accountId, step.step_id, {
              redirectUrl: trimmed,
              code: trimmed,
            });
            if (next.kind === "done") {
              finishOk(next);
            }
          } catch (err) {
            finishErr(err instanceof Error ? err : new Error(String(err)), false);
          }
        };

        // 1. Timeout
        timer = setTimeout(() => {
          finishErr(new Error(`OAuth sign-in timed out after ${timeoutMs}ms`), true);
        }, timeoutMs);

        // 2. AbortSignal
        if (opts.signal) {
          if (opts.signal.aborted) {
            finishErr(new Error("OAuth sign-in cancelled"), true);
            return;
          }
          opts.signal.addEventListener(
            "abort",
            () => finishErr(new Error("OAuth sign-in cancelled"), true),
            { once: true }
          );
        }

        // 3. Local loopback listener forwarding to remote Omni
        if (listener) {
          listener.waitForCallback.then(
            (captured) => {
              if (finished) return;
              if (captured.error) {
                finishErr(
                  new Error(
                    `OAuth provider error: ${captured.error}${captured.errorDescription ? ` (${captured.errorDescription})` : ""}`
                  ),
                  true
                );
                return;
              }
              void submitCallbackValue(captured.redirectUrl);
            },
            () => {
              // Listener closed during normal cleanup; ignore.
            }
          );
        }

        // 4. Periodic polling for direct local redirects or out-of-band completion
        if (pollIntervalMs != null) {
          let polling = false;
          pollTimer = setInterval(() => {
            if (finished || polling) return;
            polling = true;
            this.authSubmit(accountId, step.step_id, { poll: true })
              .then((next) => {
                if (next.kind === "done") {
                  finishOk(next);
                }
              })
              .catch((err) => {
                finishErr(err instanceof Error ? err : new Error(String(err)), false);
              })
              .finally(() => {
                polling = false;
              });
          }, pollIntervalMs);
        }

        // 5. Optional manual URL/code submission hook (required for pure paste_code without polling)
        if (opts.onManualUrl) {
          const prompt =
            step.callback.mode === "paste_code"
              ? step.callback.prompt
              : (step.callback.paste_prompt ?? "Paste redirect URL or authorization code");
          Promise.resolve(opts.onManualUrl(prompt)).then(
            (val) => {
              if (finished) return;
              if (val && val.trim()) {
                void submitCallbackValue(val);
              } else if (!pollIntervalMs && !listener) {
                finishErr(new Error("OAuth sign-in cancelled (no code/URL provided)"), true);
              }
            },
            (err) => {
              if (!finished) {
                finishErr(err instanceof Error ? err : new Error(String(err)), true);
              }
            }
          );
        } else if (!pollIntervalMs && !listener) {
          finishErr(
            new Error("paste_code OAuth step requires an `onManualUrl` callback"),
            true
          );
        }
      });
    } catch (err) {
      await cleanup();
      await cancelRemote();
      throw err;
    }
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
          ...(opts.storage ? { storage: opts.storage } : {}),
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

  /**
   * Delete a session, and every conversation that providers have of it. With `everywhere`, wait for
   * the providers: `notDeleted` lists what one of them still has. Omni tries those again.
   */
  deleteSession(
    sessionId: string,
    opts: { everywhere?: boolean } = {}
  ): Promise<{
    ok: boolean;
    sessionId: string;
    notDeleted?: Array<{ accountId: string; pluginId: string; nativeSessionId: string }>;
  }> {
    return this.request("_omni/sessions/delete", { sessionId, ...opts });
  }

  /**
   * Mark a session as archived. The provider's copy goes and its history is packed at once, then its
   * profile decides. `level` shrinks it at least that far now. A new prompt takes it out again.
   */
  archiveSession(
    sessionId: string,
    opts: { level?: StorageLevel } = {}
  ): Promise<{ ok: boolean; sessionId: string; storage?: SessionStorage; freedBytes: number; deleted?: boolean }> {
    return this.request("_omni/sessions/archive", { sessionId, ...opts });
  }

  /** Take a session out of the archive. What was cut from it stays cut. */
  unarchiveSession(sessionId: string): Promise<{ ok: boolean; sessionId: string; storage?: SessionStorage }> {
    return this.request("_omni/sessions/unarchive", { sessionId });
  }

  /** Change how long a session keeps its details. What is left out stays as it is. */
  setSessionStorage(
    sessionId: string,
    storage: SessionStorageOptions
  ): Promise<{ ok: boolean; sessionId: string; storage: SessionStorage }> {
    return this.request("_omni/sessions/storage", { sessionId, storage });
  }

  /** What Omni keeps on this disk, the profiles, the settings, and the last clean-up. */
  getStorage(): Promise<StorageReport> {
    return this.request("_omni/storage/get");
  }

  /** Replace the settings in `storage.toml`. To change one value, start from `getStorage()`. */
  setStorage(config: StorageConfig): Promise<StorageReport> {
    return this.request("_omni/storage/set", { config });
  }

  /** Clean up now instead of within the hour. `dryRun` only says what would be freed. */
  applyStorage(opts: { dryRun?: boolean; past?: boolean } = {}): Promise<StorageRound> {
    return this.request("_omni/storage/apply", opts);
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
