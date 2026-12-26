import test from "node:test"
import assert from "node:assert/strict"
import { NextRequest } from "next/server"
import { GET } from "../app/choose.json/route"
import { runnable } from "../lib/choose"
import catalog from "../models.json"

// What Omni 0.10.5, the one built into Silicon, sends and reads:
// crates/omni-core/src/choose.rs at 5881a3a. It cannot be updated from here,
// so the answer has to stay in this form.
const WORDS = ["fast", "code", "design", "research", "writing", "cost", "general"]
const CLAUDE = "claude-code-cli", CODEX = "codex-app-server", GOOGLE = "antigravity-cli"
const SETS = [[CLAUDE], [CODEX], [GOOGLE], [CLAUDE, CODEX], [GOOGLE, CLAUDE], [GOOGLE, CODEX], [GOOGLE, CLAUDE, CODEX]]

async function ask(question: string, providers: string[], google: string[] = []) {
  const available = providers.includes(GOOGLE) ? { [GOOGLE]: google } : {}
  const url = `https://backend.omni.teamofsilicons.com/choose.json?providers=${encodeURIComponent(providers.join("+"))}` +
    `&${question}&available_models=${encodeURIComponent(JSON.stringify(available))}`
  const response = await GET(new NextRequest(url))
  return { status: response.status, body: await response.json() }
}

test("every word gives a model that can run, for every set of signed-in providers", async () => {
  assert.deepEqual(Object.keys(catalog.keys).sort(), [...WORDS].sort())
  for (const word of WORDS) for (const providers of SETS) {
    const { status, body } = await ask(`key=${word}`, providers)
    const asked = `${word} for ${providers}`
    assert.equal(status, 200, asked)
    assert.ok(providers.includes(body.pick.provider), asked)
    assert.match(body.pick.model, /\S/, asked)
    assert.equal(typeof body.pick.effort, "string", asked)
    assert.equal(typeof body.pick.fast, "boolean", asked)
    assert.ok(runnable(body.pick), asked)
  }
})

test("every number on the dial gives a model too", async () => {
  for (let level = 0; level <= 10; level++) for (const providers of SETS)
    assert.ok((await ask(`intelligence=${level}`, providers)).body.pick.model, `${level} for ${providers}`)
})

test("a Google model that the account does not list is never picked", async () => {
  const pick = async (google: string[]) => (await ask("key=code", [GOOGLE], google)).body.pick.model
  assert.equal(await pick(["gemini-4-argon-high", "gemini-3.8-flash-high"]), "gemini-4-argon-high")
  assert.equal(await pick(["gemini-3.8-flash-high", "gemini-4-hydrogen-high"]), "gemini-3.8-flash-high")
  assert.equal(await pick(["gemini-4-hydrogen-high"]), "gemini-4-hydrogen-high")
  assert.equal(await pick([]), "gemini-4-hydrogen-high")
})

test("a wrong question is refused, not guessed at", async () => {
  for (const question of ["key=nonsense", "key=constructor", "intelligence=11", "intelligence=5&bench=nonsense"])
    assert.equal((await ask(question, [CLAUDE])).status, 400, question)
  assert.equal((await ask("key=code", ["nobody"])).status, 400)
})
