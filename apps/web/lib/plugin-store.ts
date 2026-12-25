// The Omni plugin store: one JSON index plus one archive per (plugin, version, target),
// kept in a private S3 bucket. Reading is public; publishing needs a signed-in owner.
import { createHash, randomBytes } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { awsCredentialsProvider } from "@vercel/oidc-aws-credentials-provider"
import { devStoreDir, myOrganizations, resolveAccount, StoreError, type Organizations, type Viewer } from "./store-auth"

export const TARGETS = ["linux-x86_64", "linux-aarch64", "macos-x86_64", "macos-aarch64"]
const ID = /^[a-z0-9][a-z0-9_-]{1,29}$/
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const BLOB_KEY = /^plugins\/[a-z0-9][a-z0-9_-]{1,29}\/\d+\.\d+\.\d+\/[a-z0-9_-]+\.[a-f0-9]{32}\.tar\.gz$/
const MAX_BYTES = 64 * 1024 * 1024
// Names people already trust from Omni's own plugins: only the first-party organization may claim them.
const FIRST_PARTY = ["claude-code", "codex", "antigravity", "opencode", "pi"]
const INDEX_KEY = "store.json"
const MAX_INVITES = 200

export type Owner =
  | { type: "carbon" | "silicon"; uuid: string; id: string; name: string }
  | { type: "organization"; id: string; name: string }

export interface PluginVersion {
  published_at: string
  published_by: { uuid: string; id: string }
  targets: Record<string, { sha256: string; size: number; key: string }>
}

export interface Plugin {
  id: string
  name: string
  description: string
  owner: Owner
  /** Absent means public. A private plugin is readable only by its owner's team and the invited accounts. */
  visibility?: "private"
  access?: { uuid: string; id: string }[]
  created_at: string
  updated_at: string
  versions: Record<string, PluginVersion>
}

// shortcut: the whole catalog is one JSON document guarded by an ETag; move to a database when it passes a few thousand plugins or publishes start colliding.
interface StoreIndex {
  plugins: Record<string, Plugin>
}

class Conflict extends Error {}

// ---------------------------------------------------------------- storage

function s3(): S3Client {
  return new S3Client({
    region: process.env.OMNI_AWS_REGION || "us-east-1",
    ...(process.env.AWS_ROLE_ARN ? { credentials: awsCredentialsProvider({ roleArn: process.env.AWS_ROLE_ARN }) } : {}),
  })
}

function bucket(): string {
  const name = process.env.OMNI_STORE_BUCKET
  if (!name) throw new StoreError(503, "store_not_configured", "Plugin store storage is not configured.")
  return name
}

function missing(error: unknown): boolean {
  const { name, code } = error as { name?: string; code?: string }
  return name === "NoSuchKey" || name === "NotFound" || code === "ENOENT"
}

/** Maps a blob key to its file in the development folder, refusing anything that is not a plugin archive. */
export function devBlobPath(key: string): string {
  const dir = devStoreDir()
  if (!dir || !BLOB_KEY.test(key)) throw new StoreError(404, "not_found", "No such file.")
  return path.join(dir, key)
}

async function readIndex(): Promise<{ index: StoreIndex; revision: string | null }> {
  const empty = { index: { plugins: {} }, revision: null }
  const dir = devStoreDir()
  if (dir) {
    const raw = await readFile(path.join(dir, INDEX_KEY), "utf8").catch(() => null)
    return raw === null ? empty : { index: JSON.parse(raw), revision: createHash("sha256").update(raw).digest("hex") }
  }
  // An unconfigured store is simply empty, so the site and `omni add` fail soft before the bucket exists.
  if (!process.env.OMNI_STORE_BUCKET) return empty
  try {
    const result = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: INDEX_KEY }))
    if (!result.Body || !result.ETag) throw new Error("Plugin store returned an empty index.")
    return { index: JSON.parse(await result.Body.transformToString()), revision: result.ETag }
  } catch (error) {
    if (missing(error)) return empty
    throw error
  }
}

async function writeIndex(index: StoreIndex, revision: string | null): Promise<void> {
  const body = JSON.stringify(index)
  const dir = devStoreDir()
  if (dir) {
    if ((await readIndex()).revision !== revision) throw new Conflict()
    await mkdir(dir, { recursive: true })
    return writeFile(path.join(dir, INDEX_KEY), body)
  }
  try {
    await s3().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: INDEX_KEY,
        Body: body,
        ContentType: "application/json",
        ...(revision ? { IfMatch: revision } : { IfNoneMatch: "*" }),
      })
    )
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    if (status === 412 || status === 409) throw new Conflict()
    throw error
  }
}

// Every upload gets its own random key, so an address handed out earlier (to anyone) can never overwrite a published archive.
const blobKey = (id: string, version: string, target: string, uploadId: string) =>
  `plugins/${id}/${version}/${target}.${uploadId}.tar.gz`

function blobUrl(key: string, origin: string, write: boolean): Promise<string> {
  if (devStoreDir()) return Promise.resolve(`${origin}/api/dev-blob/${key}`)
  const command = write
    ? new PutObjectCommand({ Bucket: bucket(), Key: key })
    : new GetObjectCommand({ Bucket: bucket(), Key: key })
  return getSignedUrl(s3(), command, { expiresIn: write ? 600 : 300 })
}

/** Hashes the stored archive itself, so the index never records a checksum the uploader merely claimed. */
async function hashBlob(key: string): Promise<{ sha256: string; size: number } | null> {
  try {
    const body: AsyncIterable<Uint8Array> = devStoreDir()
      ? createReadStream(devBlobPath(key))
      : ((await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }))).Body as AsyncIterable<Uint8Array>)
    const hash = createHash("sha256")
    let size = 0
    for await (const chunk of body) {
      hash.update(chunk)
      size += chunk.length
    }
    return { sha256: hash.digest("hex"), size }
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

async function removeBlob(key: string): Promise<void> {
  if (devStoreDir()) return rm(devBlobPath(key), { force: true })
  await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }))
}

// ------------------------------------------------------------------ reading

export function compareVersions(a: string, b: string): number {
  const x = a.split(".").map(Number)
  const y = b.split(".").map(Number)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

/** Highest published version, optionally only among those built for `target`. */
export function latestVersion(plugin: Plugin, target?: string): string | undefined {
  return Object.keys(plugin.versions)
    .filter((v) => !target || plugin.versions[v].targets[target])
    .sort(compareVersions)
    .at(-1)
}

/** What readers get: the plugin without its invite list, which only the owner may see. */
export function publicView({ access: _access, ...plugin }: Plugin): Omit<Plugin, "access"> {
  return plugin
}

/** The caller's organizations, fetched at most once per request and only if a private plugin needs it. */
function teamsOf(viewer?: Viewer): () => Promise<Organizations> {
  let teams: Promise<Organizations> | undefined
  return () => (teams ??= viewer ? myOrganizations(viewer) : Promise.resolve(new Map()))
}

async function canRead(plugin: Plugin, viewer: Viewer | undefined, teams: () => Promise<Organizations>): Promise<boolean> {
  if (plugin.visibility !== "private") return true
  if (!viewer) return false
  if (plugin.access?.some((invited) => invited.uuid === viewer.account.uuid)) return true
  return plugin.owner.type === "organization" ? (await teams()).has(plugin.owner.id) : plugin.owner.uuid === viewer.account.uuid
}

/** Public plugins, plus the private ones this viewer's team owns or was invited to. */
export async function listPlugins(query = "", viewer?: Viewer): Promise<Plugin[]> {
  const needle = query.trim().toLowerCase()
  const teams = teamsOf(viewer)
  const found: Plugin[] = []
  for (const plugin of Object.values((await readIndex()).index.plugins)) {
    const matches = !needle || [plugin.id, plugin.name, plugin.description, plugin.owner.id, plugin.owner.name].some((s) => s.toLowerCase().includes(needle))
    if (matches && (await canRead(plugin, viewer, teams))) found.push(plugin)
  }
  return found.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

/** A private plugin the viewer may not read answers exactly like one that does not exist. */
export async function getPlugin(id: string, viewer?: Viewer): Promise<Plugin> {
  const plugin = ID.test(id) ? (await readIndex()).index.plugins[id] : undefined
  if (!plugin || !(await canRead(plugin, viewer, teamsOf(viewer)))) {
    throw new StoreError(404, "not_found", `No plugin named \`${id}\` is published, or it is private and you are not signed in with access.`)
  }
  return plugin
}

export async function resolveDownload(id: string, target: string, version: string | null, origin: string, viewer?: Viewer) {
  const plugin = await getPlugin(id, viewer)
  if (!TARGETS.includes(target)) throw new StoreError(400, "invalid_request", `Unknown target. Use one of: ${TARGETS.join(", ")}.`)
  const chosen = version ?? latestVersion(plugin, target)
  const build = chosen ? plugin.versions[chosen]?.targets[target] : undefined
  if (!chosen || !build) {
    throw new StoreError(404, "no_build", `\`${id}\`${version ? ` ${version}` : ""} has no build for ${target}.`)
  }
  return { id, version: chosen, target, sha256: build.sha256, size: build.size, url: await blobUrl(build.key, origin, false) }
}

// --------------------------------------------------------------- publishing

interface PublishRequest {
  version: string
  target: string
  sha256: string
  size: number
  name: string
  description: string
  organization?: string
  visibility?: "public" | "private"
}

const bad = (message: string) => new StoreError(400, "invalid_request", message)

function parsePublish(id: string, body: Record<string, unknown>): PublishRequest {
  const text = (key: string, max: number) => {
    const value = body[key]
    if (typeof value !== "string" || !value.trim() || value.length > max) throw bad(`\`${key}\` must be 1 to ${max} characters.`)
    return value.trim()
  }
  if (!ID.test(id)) throw bad("Plugin ids are 2 to 30 characters: lowercase letters, digits, `-` and `_`.")
  const { version, target, sha256, size, organization, visibility } = body
  if (typeof version !== "string" || !VERSION.test(version)) throw bad("`version` must look like 1.2.3.")
  if (typeof target !== "string" || !TARGETS.includes(target)) throw bad(`\`target\` must be one of: ${TARGETS.join(", ")}.`)
  if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) throw bad("`sha256` must be 64 lowercase hex characters.")
  if (!Number.isInteger(size) || (size as number) < 1 || (size as number) > MAX_BYTES) throw bad("The archive must be between 1 byte and 64 MiB.")
  if (organization !== undefined && typeof organization !== "string") throw bad("`organization` must be an organization id.")
  if (visibility !== undefined && visibility !== "public" && visibility !== "private") throw bad("`visibility` must be `public` or `private`.")
  return {
    version,
    target,
    sha256,
    size: size as number,
    name: text("name", 80),
    description: text("description", 500),
    organization: organization?.toLowerCase(),
    visibility,
  }
}

/** Asked live on every call: is this account an owner or admin of `org` right now? */
async function requireOrgAdmin(viewer: Viewer, org: string): Promise<Owner> {
  const team = (await myOrganizations(viewer)).get(org)
  if (!team?.admin) throw new StoreError(403, "organization_forbidden", `Only owners and admins of \`${org}\` can publish for it.`)
  return { type: "organization", id: org, name: team.name }
}

/** The caller as this plugin's owner, or a 403. Organization plugins belong to whoever administers the organization today. */
async function requireOwner(plugin: Plugin, viewer: Viewer): Promise<Owner> {
  const { owner } = plugin
  if (owner.type === "organization") return requireOrgAdmin(viewer, owner.id)
  if (owner.uuid !== viewer.account.uuid) throw new StoreError(403, "not_owner", `Only ${owner.id} can manage \`${plugin.id}\`.`)
  return { ...owner, id: viewer.account.id, name: viewer.account.display_name }
}

/** Decides who owns this publish, or refuses it. Runs before the upload and again before the index changes. */
async function authorize(existing: Plugin | undefined, id: string, request: PublishRequest, viewer: Viewer): Promise<Owner> {
  if (existing) {
    const { owner } = existing
    if (request.organization && (owner.type !== "organization" || owner.id !== request.organization)) {
      throw new StoreError(409, "owner_mismatch", `\`${id}\` already belongs to ${owner.id}. Plugins cannot change owner.`)
    }
    return requireOwner(existing, viewer)
  }
  const { account } = viewer
  const owner: Owner = request.organization
    ? await requireOrgAdmin(viewer, request.organization)
    : { type: account.kind, uuid: account.uuid, id: account.id, name: account.display_name }
  if (FIRST_PARTY.includes(id) && (owner.type !== "organization" || owner.id !== process.env.OMNI_FIRST_PARTY_ORG)) {
    throw new StoreError(403, "reserved_id", `\`${id}\` is reserved for Omni's own plugins.`)
  }
  return owner
}

const alreadyPublished = (id: string, r: PublishRequest) =>
  new StoreError(409, "version_exists", `\`${id}\` ${r.version} for ${r.target} is already published. Published builds cannot be replaced; bump the version.`)

/** Step 1: check the publisher and hand back a short-lived upload address. Nothing is listed yet. */
export async function beginPublish(id: string, body: Record<string, unknown>, viewer: Viewer, origin: string) {
  const request = parsePublish(id, body)
  const existing = (await readIndex()).index.plugins[id]
  await authorize(existing, id, request, viewer)
  if (existing?.versions[request.version]?.targets[request.target]) throw alreadyPublished(id, request)
  const upload_id = randomBytes(16).toString("hex")
  return { upload_id, upload_url: await blobUrl(blobKey(id, request.version, request.target, upload_id), origin, true) }
}

/** Runs `change` against the freshest index and saves it, retrying when someone else published in between. */
async function updateIndex<T>(change: (index: StoreIndex) => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { index, revision } = await readIndex()
    const result = await change(index)
    try {
      await writeIndex(index, revision)
      return result
    } catch (error) {
      if (!(error instanceof Conflict) || attempt >= 3) throw error
    }
  }
}

/** Step 2: verify the uploaded bytes and list the build. */
export async function completePublish(id: string, body: Record<string, unknown>, viewer: Viewer): Promise<Plugin> {
  const request = parsePublish(id, body)
  if (typeof body.upload_id !== "string" || !/^[a-f0-9]{32}$/.test(body.upload_id)) {
    throw bad("`upload_id` from the first publish step is required.")
  }
  const key = blobKey(id, request.version, request.target, body.upload_id)
  return updateIndex(async (index) => {
    const existing = index.plugins[id]
    const owner = await authorize(existing, id, request, viewer)
    if (existing?.versions[request.version]?.targets[request.target]) throw alreadyPublished(id, request)
    const stored = await hashBlob(key)
    if (!stored) throw new StoreError(400, "upload_missing", "Upload the archive before completing the publish.")
    if (stored.sha256 !== request.sha256 || stored.size !== request.size) {
      await removeBlob(key)
      throw new StoreError(400, "checksum_mismatch", "The uploaded archive does not match the declared checksum and size.")
    }
    const now = new Date().toISOString()
    const plugin: Plugin = existing ?? { id, name: request.name, description: request.description, owner, created_at: now, updated_at: now, versions: {} }
    plugin.versions[request.version] ??= { published_at: now, published_by: { uuid: viewer.account.uuid, id: viewer.account.id }, targets: {} }
    plugin.versions[request.version].targets[request.target] = { ...stored, key }
    plugin.owner = owner
    plugin.updated_at = now
    if (request.visibility === "private") plugin.visibility = "private"
    if (request.visibility === "public") delete plugin.visibility
    if (latestVersion(plugin) === request.version) {
      plugin.name = request.name
      plugin.description = request.description
    }
    index.plugins[id] = plugin
    return plugin
  })
}

/** Owner only: invite accounts to a private plugin, remove them, or (with neither) just read the list. */
export async function updateAccess(id: string, body: Record<string, unknown>, viewer: Viewer) {
  const list = (key: string): string[] => {
    const value = body[key] ?? []
    if (!Array.isArray(value) || value.length > 20 || value.some((item) => typeof item !== "string")) {
      throw bad(`\`${key}\` must be a list of up to 20 account ids.`)
    }
    return value.map((item: string) => item.trim().toLowerCase())
  }
  const remove = list("remove")
  // Resolved before the index is locked in, so a typo fails the whole request instead of half-applying it.
  const invite = await Promise.all(list("invite").map(resolveAccount))
  return updateIndex(async (index) => {
    const plugin = ID.test(id) ? index.plugins[id] : undefined
    if (!plugin) throw new StoreError(404, "not_found", `No plugin named \`${id}\` is published.`)
    await requireOwner(plugin, viewer)
    const access = (plugin.access ?? []).filter((entry) => !remove.includes(entry.uuid) && !remove.includes(entry.id))
    for (const account of invite) {
      if (!access.some((entry) => entry.uuid === account.uuid)) access.push(account)
    }
    if (access.length > MAX_INVITES) throw bad(`A plugin can have at most ${MAX_INVITES} invited accounts.`)
    plugin.access = access
    return { id, visibility: plugin.visibility ?? "public", access }
  })
}
