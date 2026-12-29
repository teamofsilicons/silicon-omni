import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { GET as health } from "../app/health/route"
import { GET as categories } from "../app/categories.json/route"
import { errorResponse, StoreError } from "../lib/store-auth"

test("health says only that the site is up", async () => {
  const response = await health()
  assert.equal(response.status, 200)
  assert.equal(await response.text(), "ok")
})

test("every store error says what to do next", async () => {
  const lib = new URL("../lib/", import.meta.url)
  const source = readdirSync(lib).filter((file) => file.endsWith(".ts"))
    .map((file) => readFileSync(new URL(file, lib), "utf8")).join("\n")
  const thrown = [...source.matchAll(/new StoreError\((\d+), "([a-z_]+)"/g)]
  assert.ok(thrown.length > 30)
  for (const [, status, code] of thrown) {
    const response = errorResponse(new StoreError(Number(status), code, "Said to a person."))
    assert.equal(response.status, Number(status))
    const { error } = await response.json()
    assert.equal(error.code, code)
    assert.equal(error.message, "Said to a person.")
    assert.match(error.hint, /\.$/, code)
    // Waiting only helps when the store itself is the trouble.
    assert.equal(error.hint === "Try again in a minute.", Number(status) >= 500, code)
  }
})

test("the feed that installed versions of Omni read keeps its form", async () => {
  const feed = await (await categories()).json()
  assert.ok(feed.revision && feed.categories.length === 8)
  for (const category of feed.categories) {
    assert.match(category.id, /\S/)
    assert.ok(category.models.length > 0)
  }
})
