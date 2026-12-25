import test from "node:test"
import assert from "node:assert/strict"
import { agents, choose, modelOn } from "./patch"

test("a limit moves work to the same model first, then down the list", () => {
  const [code, , writing] = agents
  assert.deepEqual(choose(code, []), { account: "chatgpt-pro", model: "astra" })
  assert.deepEqual(choose(code, ["chatgpt-pro"], "astra"), { account: "chatgpt-plus", model: "astra" })
  assert.deepEqual(choose(code, ["chatgpt-pro", "chatgpt-plus", "openrouter"], "astra"), { account: "claude-max", model: "opus" })
  assert.equal(choose(writing, ["claude-max", "chatgpt-pro", "gemini-ultra", "claude-pro", "chatgpt-plus", "openrouter"], "opus"), null)
  assert.equal(modelOn(code, "ollama"), "qwen")
})
