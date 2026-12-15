import test from "node:test"
import assert from "node:assert/strict"
import { LambdaClient } from "@aws-sdk/client-lambda"

// No credentials or network in tests. Exercise the production integrations
// against in-memory substitutes at the HTTP and Lambda boundaries.
process.env.OMNI_EMBED_FUNCTION = "fixture"
delete process.env.OMNI_STORE_DIR
delete process.env.OMNI_STORE_BUCKET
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

test("SLT exchange verifies audience and every request rechecks revocation", async (t) => {
  const { exchangeSlt, requireAccount } = await import("../lib/store-auth")
  process.env.SILICON_APP_SECRET = "test-fixture-not-a-real-secret"
  const uuid = "11111111-1111-4111-8111-111111111111"
  let active = true
  let aud = "wrong"
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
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

test("S3 signatures bind the payload, size and overwrite protection", async () => {
  const { S3Client, PutObjectCommand } = await import("@aws-sdk/client-s3")
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner")
  const client = new S3Client({ region: "us-east-1", credentials: { accessKeyId: "fixture", secretAccessKey: "fixture" } })
  const command = new PutObjectCommand({
    Bucket: "test", Key: "fixture", ContentLength: 1, IfNoneMatch: "*",
    ChecksumSHA256: Buffer.alloc(32).toString("base64"),
  })
  const url = new URL(await getSignedUrl(client, command, { expiresIn: 600, signableHeaders: new Set(["content-length", "if-none-match"]) }))
  assert.match(url.searchParams.get("X-Amz-SignedHeaders")!, /content-length/)
  assert.match(url.searchParams.get("X-Amz-SignedHeaders")!, /if-none-match/)
  assert.ok(url.searchParams.has("x-amz-checksum-sha256"))
  client.destroy()
})
