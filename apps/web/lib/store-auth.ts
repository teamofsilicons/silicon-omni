// Silicon Accounts sign-in for the plugin store: the CLI trades a one-time SLT
// for a short Omni session, and every publish re-checks that session live.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto"

const APP_ID = "omni"
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const SESSION_SECONDS = 30 * 60
type Json = Record<string, unknown>

export interface Account {
  uuid: string
  id: string
  kind: "carbon" | "silicon"
  display_name: string
}

/** A signed-in caller: who they are, plus the Accounts token used to ask Organizations about them. */
export interface Viewer {
  account: Account
  accessToken: string
}

export type Organizations = Map<string, { name: string; logo_url?: string; admin: boolean }>

export class StoreError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message)
  }
}

/** Local development only: a folder that replaces S3 and enables `dev:<uuid>:<id>` sessions. Never honoured on Vercel. */
export function devStoreDir(): string | undefined {
  return process.env.VERCEL ? undefined : process.env.OMNI_STORE_DIR || undefined
}

export function json(value: unknown, status = 200, cache = "no-store"): Response {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": cache, "Access-Control-Allow-Origin": "*" },
  })
}

/** A listing. Signed-out callers all see the same one, so Vercel may answer them from its edge for a minute. */
export function listing(value: unknown, viewer?: Viewer): Response {
  const response = json(value, 200, viewer ? "no-store" : "public, max-age=0, s-maxage=60")
  // Keeps a signed-in caller from being given the public copy, which lacks their private plugins.
  response.headers.set("Vary", "Authorization")
  return response
}

/** What to do next, by error code. */
const HINTS: Record<string, string> = {
  account_not_found: "Check the spelling of the account id, or use its UUID.",
  checksum_mismatch: "Build the archive again and repeat `omni publish`.",
  id_unavailable: "Choose another id in `plugin.toml`.",
  invalid_grant: "Run `omni login` again.",
  invalid_request: "Correct the request as described and send it again.",
  invalid_session: "Run `omni login` again.",
  no_build: "Ask the plugin's publisher for a build for your computer, or choose another version.",
  not_found: "Run `omni search` to see the plugins you can use, or `omni login` if it is private.",
  not_owner: "Publish under an id of your own, or ask the owner.",
  organization_forbidden: "Ask an owner or admin of the organization to do it.",
  owner_mismatch: "Leave out `--org` or use the plugin's organization, or choose another id.",
  reserved_id: "Choose another id in `plugin.toml`.",
  session_expired: "Run `omni login` again.",
  sign_in_required: "Run `omni login`, then try again.",
  upload_missing: "Repeat `omni publish`.",
  version_exists: "Raise the version in `plugin.toml` and publish again.",
}

export function errorResponse(error: unknown): Response {
  const answer = (status: number, code: string, message: string) =>
    json({ error: { code, message, hint: HINTS[code] ?? "Try again in a minute." } }, status)
  if (error instanceof StoreError) return answer(error.status, error.code, error.message)
  console.error("Plugin store failure", error instanceof Error ? error.name : "unknown")
  return answer(500, "internal_error", "The plugin store could not complete this request.")
}

export async function readJson(request: Request): Promise<Json> {
  const text = await request.text()
  if (text.length > 16384) throw new StoreError(413, "invalid_request", "The request is too large.")
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new StoreError(400, "invalid_request", "Send a JSON object.")
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new StoreError(400, "invalid_request", "Send a JSON object.")
  }
  return body as Json
}

function serviceOrigin(value: string): string {
  const url = new URL(value)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && local)) || url.username || url.password || url.pathname !== "/") {
    throw new StoreError(503, "auth_not_configured", "Authentication service URLs must be HTTPS origins.")
  }
  return url.origin
}

const accountsOrigin = () => serviceOrigin(process.env.SILICON_ACCOUNTS_URL || "https://backend.accounts.teamofsilicons.com")
const organizationsOrigin = () =>
  serviceOrigin(process.env.SILICON_ORGANIZATIONS_URL || "https://backend.organizations.teamofsilicons.com")

function appSecret(): string {
  const secret = process.env.SILICON_APP_SECRET
  if (!secret || secret.length < 16) {
    throw new StoreError(503, "auth_not_configured", "Silicon Accounts sign-in is not configured.")
  }
  return secret
}

async function accounts(path: string, body?: Json): Promise<Json> {
  let response: Response
  try {
    response = await fetch(`${accountsOrigin()}${path}`, {
      method: body ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${APP_ID}:${appSecret()}`).toString("base64")}`,
      },
      ...(body ? { body: new URLSearchParams(body as Record<string, string>) } : {}),
    })
  } catch (error) {
    if (error instanceof StoreError) throw error
    throw new StoreError(503, "accounts_unavailable", "Silicon Accounts is unavailable. Try again shortly.")
  }
  const data = (await response.json().catch(() => null)) as Json | null
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new StoreError(503, "accounts_unavailable", "Silicon Accounts returned an invalid response.")
  }
  if (!response.ok) {
    const code = typeof data.error === "string" ? data.error : (data.error as Json | undefined)?.code
    if (code === "invalid_grant") {
      throw new StoreError(401, "invalid_grant", "This sign-in token expired or was already used. Request a new one.")
    }
    if (!body && (response.status === 404 || response.status === 400)) {
      throw new StoreError(404, "account_not_found", "Silicon Accounts has no such account.")
    }
    throw new StoreError(503, "accounts_unavailable", "Silicon Accounts could not complete this request.")
  }
  return data
}

function sessionKey(): Buffer {
  return createHmac("sha256", appSecret()).update("omni:store-session:v1").digest()
}

function seal(value: Json): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", sessionKey(), iv)
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64url")
}

function unseal(value: string): Json {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(value) || value.length > 12000) throw new Error()
    const bytes = Buffer.from(value, "base64url")
    const decipher = createDecipheriv("aes-256-gcm", sessionKey(), bytes.subarray(0, 12))
    decipher.setAuthTag(bytes.subarray(12, 28))
    const data = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"))
    if (!data || typeof data !== "object" || !Number.isInteger(data.exp) || data.exp <= Date.now() / 1000) throw new Error()
    return data
  } catch (error) {
    if (error instanceof StoreError) throw error
    throw new StoreError(401, "session_expired", "Your session expired. Run `omni login` again.")
  }
}

/** Asks Accounts whether the access token is still valid right now (catches revocation). */
async function verifyAccess(accessToken: string, uuid?: string): Promise<{ account: Account; exp: number }> {
  const seen = await accounts("/v1/oauth/introspect", { token: accessToken })
  if (seen.active !== true) {
    throw new StoreError(401, "session_expired", "Your session expired or was revoked. Run `omni login` again.")
  }
  if (
    seen.aud !== APP_ID ||
    typeof seen.sub !== "string" ||
    !UUID.test(seen.sub) ||
    (uuid && seen.sub !== uuid) ||
    (seen.kind !== "carbon" && seen.kind !== "silicon") ||
    typeof seen.id !== "string" ||
    !seen.id.startsWith(seen.kind === "carbon" ? "c:" : "si:") ||
    typeof seen.exp !== "number" ||
    seen.exp <= Date.now() / 1000
  ) {
    throw new StoreError(401, "invalid_session", "Silicon Accounts returned a mismatched identity.")
  }
  return {
    account: {
      uuid: seen.sub,
      id: seen.id,
      kind: seen.kind,
      display_name: typeof seen.display_name === "string" ? seen.display_name : seen.id,
    },
    exp: seen.exp,
  }
}

function devAccount(token: string): Account {
  const [, uuid, id] = token.match(/^dev:([0-9a-f-]{36}):((?:c|si):[a-z0-9._-]{1,60})$/i) || []
  if (!uuid || !UUID.test(uuid)) throw new StoreError(401, "invalid_session", "Use `dev:<uuid>:<c:id|si:id>` in development.")
  return { uuid, id, kind: id.startsWith("c:") ? "carbon" : "silicon", display_name: id }
}

export async function exchangeSlt(slt: unknown): Promise<{ session_token: string; account: Account; expires_at: string }> {
  if (typeof slt !== "string" || !slt || slt.length > 8192 || /\s/.test(slt)) {
    throw new StoreError(400, "invalid_request", "A Silicon Login Token is required.")
  }
  if (devStoreDir()) {
    return { session_token: slt, account: devAccount(slt), expires_at: new Date(Date.now() + SESSION_SECONDS * 1000).toISOString() }
  }
  const pair = await accounts("/v1/oauth/token", { grant_type: "urn:silicon:params:oauth:grant-type:slt", slt })
  const uuid = (pair.account as Json | undefined)?.uuid
  if (typeof pair.access_token !== "string" || typeof pair.expires_in !== "number" || typeof uuid !== "string") {
    throw new StoreError(503, "accounts_unavailable", "Silicon Accounts returned an invalid session.")
  }
  const verified = await verifyAccess(pair.access_token, uuid)
  const now = Date.now() / 1000
  const exp = Math.floor(Math.min(verified.exp, now + pair.expires_in, now + SESSION_SECONDS))
  // shortcut: the session ends with the Accounts access token (30 minutes); store refresh tokens server-side before offering longer sign-ins.
  return {
    session_token: seal({ access_token: pair.access_token, uuid: verified.account.uuid, exp }),
    account: verified.account,
    expires_at: new Date(exp * 1000).toISOString(),
  }
}

/** The signed-in publisher behind a request, or a 401. */
export async function requireAccount(request: Request): Promise<Viewer> {
  const viewer = await optionalAccount(request)
  if (!viewer) throw new StoreError(401, "sign_in_required", "Sign in first: run `omni login`.")
  return viewer
}

/** The signed-in caller if the request carries a session; an expired or forged one is a 401, never "anonymous". */
export async function optionalAccount(request: Pick<Request, "headers">): Promise<Viewer | undefined> {
  const header = request.headers.get("authorization")
  if (!header) return undefined
  const token = header.match(/^Bearer (\S+)$/)?.[1]
  if (!token) throw new StoreError(401, "invalid_session", "Run `omni login` again.")
  if (devStoreDir()) return { account: devAccount(token), accessToken: token }
  const saved = unseal(token)
  if (typeof saved.access_token !== "string" || typeof saved.uuid !== "string") {
    throw new StoreError(401, "invalid_session", "Run `omni login` again.")
  }
  return { account: (await verifyAccess(saved.access_token, saved.uuid)).account, accessToken: saved.access_token }
}

/** Every organization the caller belongs to right now, asked live from Silicon Organizations (never cached). */
export async function myOrganizations(viewer: Viewer): Promise<Organizations> {
  const found: Organizations = new Map()
  if (devStoreDir()) {
    // Development: OMNI_STORE_DEV_ORGS="acme:<uuid>*,acme:<uuid>" lists members; `*` marks an admin.
    for (const entry of (process.env.OMNI_STORE_DEV_ORGS || "").split(",")) {
      const [org, member = ""] = entry.split(":")
      if (member.replace("*", "") === viewer.account.uuid) found.set(org, { name: org, admin: member.endsWith("*") })
    }
    return found
  }
  let response: Response
  try {
    response = await fetch(`${organizationsOrigin()}/v1/integrations/${APP_ID}/me`, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: `Bearer ${viewer.accessToken}` },
    })
  } catch {
    throw new StoreError(503, "organizations_unavailable", "Silicon Organizations is unavailable. Try again shortly.")
  }
  if (response.status === 401) throw new StoreError(401, "session_expired", "Your session expired. Run `omni login` again.")
  const data = (await response.json().catch(() => null)) as { organizations?: Json[] } | null
  if (!response.ok || !Array.isArray(data?.organizations)) {
    throw new StoreError(503, "organizations_unavailable", "Silicon Organizations could not confirm your teams.")
  }
  for (const org of data.organizations) {
    if (typeof org.org_id !== "string") continue
    const caps = org.capabilities as Json | undefined
    found.set(org.org_id.toLowerCase(), {
      name: typeof org.name === "string" ? org.name : org.org_id,
      logo_url: typeof org.logo_url === "string" &&
        /^https:\/\/(?:backend\.)?organizations\.teamofsilicons\.com\/v1\/logos\/[a-zA-Z0-9_-]+$/.test(org.logo_url) ? org.logo_url : undefined,
      admin: caps?.owner === true || caps?.admin === true,
    })
  }
  return found
}

/** Turns `c:name`, `si:name` or a UUID into the account's permanent UUID, so an invite survives id changes. */
export async function resolveAccount(who: unknown): Promise<{ uuid: string; id: string }> {
  const value = typeof who === "string" ? who.trim().toLowerCase() : ""
  const isUuid = UUID.test(value)
  if (!isUuid && !/^(c|si):[a-z0-9._-]{1,60}$/.test(value)) {
    throw new StoreError(400, "invalid_request", "Name accounts by id (`c:name`, `si:name`) or UUID.")
  }
  if (devStoreDir()) {
    if (!isUuid) throw new StoreError(400, "invalid_request", "In development, name accounts by UUID.")
    return { uuid: value, id: value }
  }
  const found = await accounts(`/v1/accounts/${isUuid ? "" : "by-id/"}${encodeURIComponent(value)}`)
  if (typeof found.uuid !== "string" || typeof found.id !== "string") {
    throw new StoreError(503, "accounts_unavailable", "Silicon Accounts returned an invalid account.")
  }
  return { uuid: found.uuid, id: found.id }
}
