import test from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { Readable } from "node:stream"
import { S3Client } from "@aws-sdk/client-s3"
import { LambdaClient } from "@aws-sdk/client-lambda"

// No credentials or network in tests. Exercise the production integrations
// against in-memory substitutes at the HTTP and Lambda boundaries.
process.env.OMNI_EMBED_FUNCTION = "fixture"
delete process.env.OMNI_STORE_DIR
process.env.OMNI_STORE_BUCKET = "fixture-marketplace"
process.env.AWS_ACCESS_KEY_ID = "fixture"
process.env.AWS_SECRET_ACCESS_KEY = "fixture"
delete process.env.AWS_SESSION_TOKEN
delete process.env.AWS_PROFILE
delete process.env.OMNI_STORE_ROLE_ARN
delete process.env.VERCEL_ENV

test("browsing, privacy, exact IDs, semantic ranking and provider outage", async (t) => {
  const { rankPlugins, indexPublic } = await import("../lib/plugin-search")
  const { summary, publicView } = await import("../lib/plugin-store")
  const listing = (id: string) => ({
    name: id, id, description: "A test plugin",
    created_at: "", updated_at: "",
    owner: { type: "silicon" as const, id: "si:author", uuid: "author-uuid", name: "Author" },
    versions: { "1.0.0": { published_by: { uuid: "author-uuid", id: "si:author" }, published_at: "",
      targets: { "linux-x86_64": { key: "internal", size: 5, sha256: "digest" } } } },
  })
  const hidden = { ...listing("confidential"), visibility: "private" as const, access: [{ id: "si:invitee", uuid: "invitee-uuid" }] }
  const items = [listing("one"), listing("two"), hidden]
  const invoke = t.mock.method(LambdaClient.prototype, "send", async () => ({
    Payload: Buffer.from(JSON.stringify({ scores: { one: 0.68, two: 0.88 } })),
  }))
  assert.equal((await rankPlugins(items, "")).plugins.length, 3)
  await indexPublic([hidden])
  assert.equal(invoke.mock.callCount(), 0)
  const query = "an offline plugin for confidential"
  const result = await rankPlugins(items, query)
  assert.equal(result.ranking, "hybrid")
  assert.equal(result.plugins[0].id, "two")
  assert.equal(invoke.mock.callCount(), 1)
  const body = Buffer.from((invoke.mock.calls[0].arguments[0]!.input as { Payload: Uint8Array }).Payload).toString()
  assert.doesNotMatch(body, /confidential|internal|uuid|digest|invitee|an offline plugin/)
  assert.match(body, /local open-weight/)
  assert.equal((await rankPlugins([listing("codex"), ...items], "CODEX")).plugins[0].id, "codex")
  assert.doesNotMatch(JSON.stringify([summary(hidden), publicView(hidden)]), /internal|uuid|access|invitee/)
  invoke.mock.mockImplementation(async () => { throw new Error("offline") })
  const fallback = await rankPlugins([{ ...listing("three"), description: "runs offline" }], "offline")
  assert.equal(fallback.ranking, "text")
  assert.equal(fallback.plugins[0].id, "three")
  assert.deepEqual((await rankPlugins(items, "absent")).plugins, [])
})

test("only signed-out listings may be cached", async (t) => {
  const { GET } = await import("../app/api/plugins/route")
  const { listing } = await import("../lib/store-auth")
  const read = t.mock.method(S3Client.prototype, "send", async () => ({ Body: { transformToString: async () => '{"plugins":{}}' }, ETag: "fixture" }))
  const anonymous = await GET(new Request("https://example.com/api/plugins"))
  assert.equal(anonymous.status, 200)
  assert.match(anonymous.headers.get("cache-control")!, /s-maxage=60/)
  assert.equal(anonymous.headers.get("vary"), "Authorization")
  const viewer = { account: { id: "si:example", kind: "silicon" as const, uuid: "example", display_name: "Example" }, accessToken: "fixture" }
  assert.equal(listing({}, viewer).headers.get("cache-control"), "no-store")
  read.mock.mockImplementation(async () => { throw new Error("simulated outage") })
  assert.equal((await GET(new Request("https://example.com/api/plugins"))).headers.get("cache-control"), "no-store")
})

test("SLT exchange verifies audience and every request rechecks revocation", async (t) => {
  const { exchangeSlt, requireAccount } = await import("../lib/store-auth")
  process.env.SILICON_APP_SECRET = "test-fixture-not-a-real-secret"
  const uuid = "11111111-1111-4111-8111-111111111111"
  let active = true
  let aud = "wrong"
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(new URL(url).origin, "https://backend.accounts.teamofsilicons.com")
    const form = options.body as URLSearchParams
    if (url.endsWith("/token")) {
      assert.equal(form.get("slt"), "example")
      return Response.json({ account: { uuid }, access_token: "fixture", expires_in: 1800 })
    }
    assert.equal(form.get("token"), "fixture")
    return Response.json({ active, aud, sub: uuid, id: "si:example", kind: "silicon", exp: Date.now() / 1000 + 1800 })
  })
  await assert.rejects(exchangeSlt("example"), /mismatched/)
  aud = "omni"
  const result = await exchangeSlt("example")
  assert.ok(!result.session_token.includes("fixture"))
  const request = new Request("https://example.com", { headers: { Authorization: "Bearer " + result.session_token } })
  assert.equal((await requireAccount(request)).account.id, "si:example")
  active = false
  await assert.rejects(requireAccount(request), /revoked/)
})

test("signed upload authorization binds the actual payload and protects existing IDs", async (t) => {
  const { beginPublish } = await import("../lib/plugin-store")
  t.mock.method(S3Client.prototype, "send", async () => { throw Object.assign(new Error(), { name: "NoSuchKey" }) })
  const viewer = { account: { id: "si:example", kind: "silicon" as const, uuid: "example", display_name: "Example" }, accessToken: "fixture" }
  const request = { version: "1.0.0", target: "linux-aarch64", size: 1, sha256: "ab".repeat(32), name: "Harness", description: "Fixture" }
  await assert.rejects(beginPublish("pi", request, viewer, "https://example.com"), /requires --org/)
  const result = await beginPublish("example", request, viewer, "https://example.com")
  const url = new URL(result.upload_url)
  assert.equal(url.protocol, "https:")
  assert.match(url.searchParams.get("X-Amz-SignedHeaders")!, /content-length/)
  assert.match(url.searchParams.get("X-Amz-SignedHeaders")!, /if-none-match/)
  assert.equal(url.searchParams.get("x-amz-checksum-sha256"), Buffer.from(request.sha256, "hex").toString("base64"))
  assert.equal(url.searchParams.get("X-Amz-Expires"), "600")
})

test("release metadata is ranked locally, linked to its intended organization without claiming a publish, and invalidated on edit", async (t) => {
  const { archivedPlugins, summary, listPlugins } = await import("../lib/plugin-store")
  const { rankPlugins } = await import("../lib/plugin-search")
  const releases = Object.values(archivedPlugins())
  assert.equal(releases.length, 5)
  for (const plugin of releases) {
    assert.equal(summary(plugin).organization_id, "tos")
    assert.equal(summary(plugin).publisher_url, "/plugins/org/tos")
    assert.equal(plugin.owner.type, "repository")
    assert.equal(plugin.owner.id, "teamofsilicons/silicon-omni")
    assert.equal(Object.keys(summary(plugin).targets).length, 4)
    assert.notEqual(plugin.id, "mock")
  }
  const invoke = t.mock.method(LambdaClient.prototype, "send", async () => { throw new Error("offline") })
  for (const [query, id] of Object.entries({ offline: "opencode", lightweight: "pi", ChatGPT: "codex", Google: "antigravity", Anthropic: "claude-code" })) {
    const result = await rankPlugins(releases, query)
    assert.equal(result.ranking, "hybrid")
    assert.equal(result.plugins[0].id, id)
  }
  assert.equal((await rankPlugins(releases, "coding assistant terminal")).weak, true)
  assert.equal((await rankPlugins(releases, "codex")).plugins.length, 1)
  assert.equal(invoke.mock.callCount(), 0)
  const revised = { ...releases[0], description: "new offline capability" }
  assert.equal((await rankPlugins([revised], "offline")).ranking, "text")
  assert.equal(invoke.mock.callCount(), 1)
  t.mock.method(S3Client.prototype, "send", async () => { throw new Error("simulated outage") })
  await assert.rejects(listPlugins("offline"), /temporarily unavailable/)
})

test("an actual organization publication needs current admin access and preserves previous artifacts", async (t) => {
  const { beginPublish, completePublish, publisherCatalog, resolveDownload, publicView } = await import("../lib/plugin-store")
  const viewer = { account: { id: "si:example", kind: "silicon" as const, uuid: "example", display_name: "Example" }, accessToken: "fixture" }
  const archive = Buffer.from("plugin archive")
  const request = { version: "2.3.0", target: "linux-aarch64", size: archive.length, sha256: createHash("sha256").update(archive).digest("hex"), name: "Harness", description: "Fixture", organization: "tos" }
  let uploaded: Buffer | null = null
  const origin = "https://example.com"
  let admin = false
  let index = '{"plugins":{}}'
  const logo = "https://backend.organizations.teamofsilicons.com/v1/logos/logo-id"
  t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.equal(url, "https://backend.organizations.teamofsilicons.com/v1/integrations/omni/me")
    return Response.json({ organizations: [
      { org_id: "tos", name: "Example organization", logo_url: logo, capabilities: { admin } },
    ] })
  })
  t.mock.method(S3Client.prototype, "send", async (command: { input: { Key: string; Body?: string } }) => {
    const { Key, Body } = command.input
    // Like S3 after a presigned upload: the bytes and its own CRC64, never a SHA-256.
    if (Key !== "store.json") {
      if (!uploaded) throw Object.assign(new Error(), { name: "NoSuchKey" })
      return { ContentLength: uploaded.length, ChecksumCRC64NVME: "fixture", Body: Readable.from([uploaded.subarray(0, 5), uploaded.subarray(5)]) }
    }
    if (Body) index = Body
    return { Body: { transformToString: async () => index }, ETag: "fixture" }
  })
  t.mock.method(LambdaClient.prototype, "send", async () => ({}))
  const before = await publisherCatalog("tos")
  assert.equal(before.current.length, 0)
  assert.equal(before.previous.length, 5)
  const old = await resolveDownload("pi", request.target, "2.2.2", origin)
  await assert.rejects(beginPublish("pi", request, viewer, origin), /owners and admins/)
  admin = true
  await assert.rejects(beginPublish("pi", { ...request, organization: "another" }, viewer, origin), /requires --org/)
  await assert.rejects(beginPublish("pi", { ...request, version: "2.2.2" }, viewer, origin), /already published/)
  const { upload_id } = await beginPublish("pi", request, viewer, origin)
  admin = false
  await assert.rejects(completePublish("pi", { ...request, upload_id }, viewer), /owners and admins/)
  admin = true
  await assert.rejects(completePublish("pi", { ...request, upload_id }, viewer), /Upload the archive/)
  uploaded = Buffer.from("other  archive")
  await assert.rejects(completePublish("pi", { ...request, upload_id }, viewer), /does not match/)
  uploaded = archive
  const plugin = await completePublish("pi", { ...request, upload_id }, viewer)
  const published = publicView(plugin)
  assert.equal(published.owner.type, "organization")
  assert.equal(published.organization?.logo_url, logo)
  assert.deepEqual(published.versions["2.3.0"].published_by, { id: "si:example", type: "silicon" })
  assert.equal(published.versions["2.2.2"].published_by.type, "repository")
  assert.deepEqual(await resolveDownload("pi", request.target, "2.2.2", origin), old)
  const after = await publisherCatalog("tos")
  assert.equal(after.current.length, 1)
  assert.equal(after.previous.length, 4)
  assert.equal(after.organization.name, "Example organization")
})
