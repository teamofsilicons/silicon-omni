import test from "node:test"
import assert from "node:assert/strict"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import HomePage from "../app/page"
import PowerUsersPage from "../app/power-users/page"

// tsx uses the classic JSX transform for this project's jsx:preserve.
Object.assign(globalThis, { React })

function render(page: React.ComponentType) {
  const html = renderToStaticMarkup(React.createElement(page))
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
  for (const [, anchor] of html.matchAll(/ href="#([^"]+)"/g)) {
    assert.ok(ids.has(anchor), `Missing target for #${anchor} with scripts disabled`)
  }
  for (const [, target] of html.matchAll(/ for="([^"]+)"/g)) {
    assert.ok(ids.has(target), `Missing form control for ${target}`)
  }
  return html
}

test("the setup prompt and a fresh installation path are available in the original HTML", () => {
  const html = render(HomePage)
  assert.match(html, /href="\/power-users"/)
  assert.match(html, /id="agent-prompt"[^>]*>[^<]+https:\/\/omni\.teamofsilicons\.com\/#get-started/)
  assert.match(html, /omni search[\s\S]+omni add codex[\s\S]+omni account create work --plugin codex[\s\S]+omni auth login work[\s\S]+omni daemon/)
  assert.match(html, /omni plugin list --json/)
  assert.match(html, /omni search --json/)
})

test("both reels drive the transcript with native controls before hydration", () => {
  const html = render(HomePage)
  for (const id of ["turn-claude", "turn-codex"]) {
    assert.equal(html.split(`for="${id}"`).length - 1, 2)
    assert.match(html, new RegExp(`<input[^>]*id="${id}"[^>]*type="radio"`))
  }
  assert.match(html, /<fieldset><legend>Who takes the next turn/)
})

test("advanced examples and initial fallback order render without client execution", () => {
  const html = render(PowerUsersPage)
  assert.match(html, /Account A[\s\S]+Active[\s\S]+Account B[\s\S]+Standby[\s\S]+Codex Pro[\s\S]+Standby/)
  for (const example of ["omni route resolve", "omni models work", "omni session fork", "omni route replace remove", "omni init my-plugin"]) {
    assert.ok(html.includes(example), example)
  }
  for (const href of ["/", "/routing", "/docs/plugins#publish"]) assert.ok(html.includes(`href="${href}"`))
})
