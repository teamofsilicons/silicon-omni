// The Omni plugin store: one JSON index plus one archive per (plugin, version, target),
// kept in a private S3 bucket. Reading is public; publishing needs a signed-in owner.
import { createHash, randomBytes } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, readFile, rename, writeFile } from "node:fs/promises"
import path from "node:path"
import type { Readable } from "node:stream"
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { aws, storeBucket } from "./marketplace-aws"
import { indexPublic, rankPlugins } from "./plugin-search"
import archived from "./legacy-catalog.json"
import { devStoreDir, myOrganizations, resolveAccount, StoreError, type Organizations, type Viewer } from "./store-auth"

export const TARGETS = ["linux-x86_64", "linux-aarch64", "macos-x86_64", "macos-aarch64"]
const ID = /^[a-z0-9][a-z0-9_-]{1,29}$/
const VERSION = /^(0|[1-9]\d{0,12})\.(0|[1-9]\d{0,12})\.(0|[1-9]\d{0,12})$/
const BLOB_KEY = /^plugins\/[a-z0-9][a-z0-9_-]{1,29}\/\d+\.\d+\.\d+\/[a-z0-9_-]+\.[a-f0-9]{32}\.tar\.gz$/
const MAX_BYTES = 256 * 1024 * 1024
const INDEX_KEY = "store.json"
const MAX_INVITES = 200

export interface OrganizationProfile {
  id: string
  name: string
  logo_url?: string
}

export type Owner =
  | { type: "carbon" | "silicon"; uuid: string; id: string; name: string }
  | ({ type: "organization" } & OrganizationProfile)
  | { type: "repository"; id: string; name: string; organization: OrganizationProfile }

export interface PluginVersion {
  published_at: string
  published_by: { uuid?: string; id: string; type?: "carbon" | "silicon" | "repository" }
  targets: Record<string, { sha256: string; size: number; key: string; published_by?: { id: string; type: "carbon" | "silicon" } }>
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

const client = new S3Client(aws)

function bucket(): string {
  const name = storeBucket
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
  if (!storeBucket) return empty
  try {
    const result = await client.send(new GetObjectCommand({ Bucket: bucket(), Key: INDEX_KEY }))
    if (!result.Body || !result.ETag) throw new Error("Plugin store returned an empty index.")
    return { index: JSON.parse(await result.Body.transformToString()), revision: result.ETag }
  } catch (error) {
    if (missing(error)) return empty
    // Avoid sending AWS responses, claims, bucket names or credentials to clients.
    const name = error instanceof Error ? error.name : ""
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
    const cause = name === "InvalidIdentityToken" ? "identity" :
      name === "PermanentRedirect" || status === 301 ? "region" :
      name === "TypeError" ? "client" : name === "ReferenceError" ? "runtime" :
      name === "SignatureDoesNotMatch" || status === 403 ? "forbidden" :
      name === "AccessDenied" ? "access" : name === "NoSuchBucket" ? "bucket" :
      name === "VercelOidcTokenError" || name === "CredentialsProviderError" ? "credentials" :
      name === "SyntaxError" ? "index" : status ? "request" : "unavailable"
    throw new StoreError(503, "store_" + cause, "Plugin storage is temporarily unavailable.")
  }
}

async function writeIndex(index: StoreIndex, revision: string | null): Promise<void> {
  const body = JSON.stringify(index)
  const dir = devStoreDir()
  if (dir) {
    if ((await readIndex()).revision !== revision) throw new Conflict()
    await mkdir(dir, { recursive: true })
    const next = path.join(dir, randomBytes(16).toString("hex"))
    await writeFile(next, body)
    return rename(next, path.join(dir, INDEX_KEY))
  }
  try {
    await client.send(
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

function blobUrl(key: string, origin: string, upload?: PublishRequest): Promise<string> {
  if (devStoreDir()) return Promise.resolve(`${origin}/api/dev-blob/${key}`)
  const location = { Bucket: bucket(), Key: key }
  if (!upload) return getSignedUrl(client, new GetObjectCommand(location), { expiresIn: 300 })
  // Binds the signed PUT to this size and to a key that does not exist yet, so a replay cannot
  // overwrite a build. The checksum ends up in the query string, where S3 does not check it:
  // `hashBlob` is what verifies the bytes.
  const command = new PutObjectCommand({
    ...location,
    IfNoneMatch: "*",
    ContentLength: upload.size,
    ChecksumSHA256: Buffer.from(upload.sha256, "hex").toString("base64"),
  })
  return getSignedUrl(client, command, { expiresIn: 600, signableHeaders: new Set(["content-length", "if-none-match"]) })
}

async function hashBlob(key: string): Promise<{ sha256: string; size: number } | null> {
  try {
    // Read the stored bytes back, a chunk at a time so large archives never sit in memory.
    const stream = devStoreDir()
      ? createReadStream(devBlobPath(key))
      : ((await client.send(new GetObjectCommand({ Bucket: bucket(), Key: key }))).Body as Readable | undefined)
    if (!stream) return null
    const hash = createHash("sha256")
    let size = 0
    for await (const chunk of stream) {
      hash.update(chunk)
      size += chunk.length
    }
    return { sha256: hash.digest("hex"), size }
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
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

export function organizationOf(plugin: Plugin): OrganizationProfile | undefined {
  const { owner } = plugin
  if (owner.type === "repository") return owner.organization
  if (owner.type === "organization") return { id: owner.id, name: owner.name, logo_url: owner.logo_url }
}

/** What readers get: the plugin without its invite list, which only the owner may see. */
export function summary(plugin: Plugin) {
  const { id, name, description, owner, visibility = "public" } = plugin
  const version = latestVersion(plugin)!
  const organization = organizationOf(plugin)
  return {
    id, name, description, visibility, version,
    publisher: owner.id,
    owner: { type: owner.type, id: owner.id, name: owner.name },
    ...(organization && {
      organization_id: organization.id, organization,
      publisher_url: `/plugins/org/${organization.id}`,
    }),
    targets: Object.keys(plugin.versions[version].targets).sort(),
  }
}

export function publicView(plugin: Plugin) {
  const versions = Object.fromEntries(Object.entries(plugin.versions).map(([version, release]) => [
    version,
    {
      published_by: { id: release.published_by.id, type: release.published_by.type ??
        (release.published_by.id.startsWith("si:") ? "silicon" : "carbon") },
      published_at: release.published_at,
      targets: Object.fromEntries(Object.entries(release.targets).map(([platform, { size, sha256, published_by }]) => [platform, { size, sha256, published_by }])),
    },
  ]))
  return { ...summary(plugin), created_at: plugin.created_at, updated_at: plugin.updated_at, versions }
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
  if (plugin.owner.type === "organization") return (await teams()).has(plugin.owner.id)
  return "uuid" in plugin.owner && plugin.owner.uuid === viewer.account.uuid
}

// A frozen migration snapshot of the public 2.2 releases. It is never
// regenerated by the release pipeline. New builds must pass the ordinary
// owner checks and signed upload flow. A stored record always takes precedence.
export function archivedPlugins(): Record<string, Plugin> {
  if (devStoreDir() && process.env.OMNI_STORE_SKIP_RELEASES === "1") return {}
  return structuredClone(archived as Record<string, Plugin>)
}

function existingPlugin(index: StoreIndex, id: string): Plugin | undefined {
  if (!ID.test(id) || id === "constructor") return
  if (Object.hasOwn(index.plugins, id)) return index.plugins[id]
  const snapshot = archivedPlugins()
  return Object.hasOwn(snapshot, id) ? snapshot[id] : undefined
}

/** Filter before scoring. Never fall back to older visibility on a storage error. */
export async function listPlugins(query = "", viewer?: Viewer, organizationId?: string) {
  const teams = teamsOf(viewer)
  const found: Plugin[] = []
  const all = { ...archivedPlugins(), ...(await readIndex()).index.plugins }
  for (const plugin of Object.values(all)) {
    if (organizationId && organizationOf(plugin)?.id !== organizationId) continue
    if (await canRead(plugin, viewer, teams)) found.push(plugin)
  }
  return { ...await rankPlugins(found, query), degraded: false }
}

export async function publisherCatalog(id: string, viewer?: Viewer) {
  if (!/^[a-z0-9_-]{3,30}$/.test(id)) throw new StoreError(404, "not_found", "No visible plugins.")
  const { plugins } = await listPlugins("", viewer, id)
  const current = plugins.filter((p) => p.owner.type === "organization")
  const previous = plugins.filter((p) => p.owner.type === "repository")
  const latest = current[0] ?? previous[0]
  if (!latest) throw new StoreError(404, "not_found", "No visible plugins.")
  return { organization: organizationOf(latest)!, current, previous }
}

/** A private plugin the viewer may not read answers exactly like one that does not exist. */
export async function getPlugin(id: string, viewer?: Viewer): Promise<Plugin> {
  const plugin = existingPlugin((await readIndex()).index, id)
  if (!plugin || !(await canRead(plugin, viewer, teamsOf(viewer)))) {
    throw new StoreError(404, "not_found", `No plugin named \`${id}\` is published, or it is private and you are not signed in with access.`)
  }
  return plugin
}

export async function resolveDownload(id: string, target: string, version: string | null, origin: string, viewer?: Viewer) {
  const plugin = await getPlugin(id, viewer)
  if (!TARGETS.includes(target)) throw new StoreError(400, "invalid_request", `Unknown target. Use one of: ${TARGETS.join(", ")}.`)
  const chosen = version ?? latestVersion(plugin, target)
  const build = chosen && VERSION.test(chosen) ? plugin.versions[chosen]?.targets[target] : undefined
  if (!chosen || !build) {
    throw new StoreError(404, "no_build", `No build of ${id}${version ? " " + version : ""} for ${target}.`)
  }
  // Only immutable historical entries already present in the migration data
  // can point off-site. New uploads have random bucket keys.
  const prior = archivedPlugins()[id]?.versions[chosen]?.targets[target]
  const url = prior && prior.key === build.key && prior.sha256 === build.sha256
    ? prior.key : await blobUrl(build.key, origin)
  return { id, version: chosen, target, sha256: build.sha256, size: build.size, url }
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
    if (typeof value !== "string" || !value.trim() || value.length > max || /[\u0000-\u001f\u007f-\u009f]/.test(value)) throw bad(`\`${key}\` must be 1 to ${max} characters.`)
    return value.trim()
  }
  if (id === "mock" || id === "constructor") throw new StoreError(403, "reserved_id", "This plugin id is reserved.")
  if (!ID.test(id)) throw bad("Plugin ids are 2 to 30 characters: lowercase letters, digits, `-` and `_`.")
  const { version, target, sha256, size, organization, visibility } = body
  if (typeof version !== "string" || !VERSION.test(version)) throw bad("`version` must look like 1.2.3.")
  if (typeof target !== "string" || !TARGETS.includes(target)) throw bad(`\`target\` must be one of: ${TARGETS.join(", ")}.`)
  if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) throw bad("`sha256` must be 64 lowercase hex characters.")
  if (!Number.isInteger(size) || (size as number) < 1 || (size as number) > MAX_BYTES) throw bad("The archive must be between 1 byte and 256 MiB.")
  if (organization !== undefined && (typeof organization !== "string" || !/^[a-z0-9_-]{3,30}$/i.test(organization))) throw bad("`organization` must be an organization id.")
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
  return { type: "organization", id: org, name: team.name, logo_url: team.logo_url }
}

/** The caller as this plugin's owner, or a 403. Organization plugins belong to whoever administers the organization today. */
async function requireOwner(plugin: Plugin, viewer: Viewer): Promise<Owner> {
  const { owner } = plugin
  if (owner.type === "organization") return requireOrgAdmin(viewer, owner.id)
  if (!("uuid" in owner) || owner.uuid !== viewer.account.uuid) throw new StoreError(403, "not_owner", `Only ${owner.id} can manage \`${plugin.id}\`.`)
  return { ...owner, id: viewer.account.id, name: viewer.account.display_name }
}

/** Decides who owns this publish, or refuses it. Runs before the upload and again before the index changes. */
async function authorize(existing: Plugin | undefined, id: string, request: PublishRequest, viewer: Viewer): Promise<Owner> {
  if (existing) {
    if (existing.visibility === "private" && !(await canRead(existing, viewer, teamsOf(viewer)))) {
      throw new StoreError(409, "id_unavailable", "This plugin id is unavailable.")
    }
    const { owner } = existing
    if (owner.type === "repository") {
      if (request.organization !== owner.organization.id) {
        throw new StoreError(403, "not_owner", `This existing plugin requires --org ${owner.organization.id}.`)
      }
      // Require a newer version. The original publisher and bytes are immutable.
      const previous = latestVersion(existing)!
      if (compareVersions(request.version, previous) < 0) throw alreadyPublished(id, request)
      return requireOrgAdmin(viewer, owner.organization.id)
    }
    if (request.organization && (owner.type !== "organization" || owner.id !== request.organization)) {
      throw new StoreError(409, "owner_mismatch", `\`${id}\` already belongs to ${owner.id}. Plugins cannot change owner.`)
    }
    return requireOwner(existing, viewer)
  }
  const { account } = viewer
  const owner: Owner = request.organization
    ? await requireOrgAdmin(viewer, request.organization)
    : { type: account.kind, uuid: account.uuid, id: account.id, name: account.display_name }
  return owner
}

const alreadyPublished = (id: string, r: PublishRequest) =>
  new StoreError(409, "version_exists", `\`${id}\` ${r.version} for ${r.target} is already published. Published builds cannot be replaced; bump the version.`)

/** Step 1: check the publisher and hand back a short-lived upload address. Nothing is listed yet. */
export async function beginPublish(id: string, body: Record<string, unknown>, viewer: Viewer, origin: string) {
  const request = parsePublish(id, body)
  const existing = existingPlugin((await readIndex()).index, id)
  await authorize(existing, id, request, viewer)
  if (existing?.versions[request.version]?.targets[request.target]) throw alreadyPublished(id, request)
  const upload_id = randomBytes(16).toString("hex")
  return { upload_id, upload_url: await blobUrl(blobKey(id, request.version, request.target, upload_id), origin, request) }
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
  let stored: Awaited<ReturnType<typeof hashBlob>> = null
  const published = await updateIndex(async (index) => {
    const existing = existingPlugin(index, id)
    const owner = await authorize(existing, id, request, viewer)
    if (existing?.versions[request.version]?.targets[request.target]) throw alreadyPublished(id, request)
    stored ??= await hashBlob(key) // The key is never rewritten, so a retry can reuse the result.
    if (!stored) throw new StoreError(400, "upload_missing", "Upload the archive before completing the publish.")
    if (stored.sha256 !== request.sha256 || stored.size !== request.size) {
      throw new StoreError(400, "checksum_mismatch", "The uploaded archive does not match the declared checksum and size.")
    }
    const now = new Date().toISOString()
    const plugin: Plugin = existing ?? { id, name: request.name, description: request.description, owner, created_at: now, updated_at: now, versions: {} }
    plugin.versions[request.version] ??= { published_at: now, published_by: { uuid: viewer.account.uuid, id: viewer.account.id, type: viewer.account.kind }, targets: {} }
    plugin.versions[request.version].targets[request.target] = { ...stored, key, published_by: { id: viewer.account.id, type: viewer.account.kind } }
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
  await indexPublic([published])
  return published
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
  await requireOwner(await getPlugin(id, viewer), viewer)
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
