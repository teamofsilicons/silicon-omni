// Run: npx tsx "app/preview/sites/(versions)/planner/plan.check.ts"
import assert from "node:assert/strict"
import { commands, route, stops, type Choice } from "./plan"

const pick = (have: string[], more: Partial<Choice> = {}): Choice => ({ have, work: "code", harness: "opencode", place: "computer", out: [], ...more })
const first = (choice: Choice) => stops(choice)[0] && stops(choice)[0].model + ":" + stops(choice)[0].accounts.map(({ id }) => id)

assert.equal(first(pick(["claude-max", "chatgpt-pro"])), "Astra:chatgpt-pro")
assert.equal(first(pick(["claude-max", "chatgpt-pro"], { out: ["chatgpt-pro"] })), "Opus:claude-max")
assert.equal(first(pick(["claude-pro", "claude-max-2", "claude-max"])), "Opus:claude-max,claude-max-2", "equal tiers share, lower tiers wait")
assert.equal(stops(pick(["claude-pro", "claude-max"]))[1].accounts[0].id, "claude-pro", "same model before the next one")
assert.equal(first(pick(["openrouter", "chatgpt-plus"])), "Astra:chatgpt-plus", "subscriptions before keys")
assert.equal(first(pick(["local"])), undefined)
assert.equal(route(pick([])).length, 5)
assert.deepEqual(commands(pick(["claude-max", "claude-pro"])).plugins, ["omni add claude-code"])
assert.ok(commands(pick(["chatgpt-pro"], { place: "server" })).accounts[1].endsWith("--slot openai --method device_code"))
assert.ok(commands(pick(["openrouter"], { harness: "pi" })).accounts[0].endsWith("--plugin pi"))
assert.ok(commands(pick(["openrouter"])).accounts[1].endsWith("--slot openrouter --method api_key"))
console.log("ok")
