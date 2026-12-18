import test from "node:test"
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import HomePage from "../app/page"
import { Landing } from "../app/landing/Landing"
import { defaults, designs, isDesign, previewURL, readSettings } from "../app/landing/designs"
import PowerUsersPage from "../app/power-users/page"

// tsx uses the classic JSX transform for this project's jsx:preserve.
Object.assign(globalThis, { React })

function render(page: React.ComponentType) {
  const html = renderToStaticMarkup(React.createElement(page))
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
  assert.equal(ids.size, [...html.matchAll(/ id="([^"]+)"/g)].length, "Duplicate IDs")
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

test("all five agents have a reel, reply and independent no-script setup instructions", () => {
  const html = render(HomePage)
  const hero = html.split("</section>")[0]
  for (const [id, name] of Object.entries({
    "claude-code": "Claude Code", codex: "Codex", antigravity: "Antigravity", opencode: "OpenCode", pi: "Pi",
  })) {
    assert.ok(hero.includes(name))
    assert.ok(hero.includes(`for="turn-${id}"`))
    assert.equal(html.split(`for="turn-${id}"`).length - 1, 2)
    assert.match(html, new RegExp(`<input[^>]*id="turn-${id}"[^>]*type="radio"`))
    assert.ok(html.includes(`for="setup-${id}"`))
    assert.ok(html.includes(`href="/plugins/${id}"`))
    assert.ok(html.includes(`omni add ${id}\nomni plugin list\nomni account create work --plugin ${id}\nomni auth methods ${id}`))
  }
  for (const group of ["turn", "setup"]) {
    const checked = [...html.matchAll(new RegExp(`<input[^>]*id="${group}-([^"]+)"[^>]*checked`, "g"))]
    assert.deepEqual(checked.map(match => match[1]), ["antigravity"])
  }
  assert.match(html, /<legend>Who takes the next turn/)
  assert.ok(hero.includes('href="/docs/plugins"'))
  assert.ok(hero.includes('href="#remote-login"'))
})

test("remote login and workflows link to practical instructions without scripts", () => {
  const home = render(HomePage)
  const power = render(PowerUsersPage)
  for (const id of ["remote-login", "accounts", "categories", "fork", "integrations"]) {
    assert.ok(home.includes(`href="/power-users#${id}"`))
    assert.ok(power.includes(`id="${id}"`))
  }
  for (const html of [home, power]) assert.ok(html.includes("omni auth login devbox --slot openai --method device_code"))
  for (const example of ["omni auth status devbox", "omni route resolve research", "omni limits studio", "omni.listModels()", "/docs#remote-auth"]) {
    assert.ok(power.includes(example), example)
  }
})

test("advanced examples and initial fallback order render without client execution", () => {
  const html = render(PowerUsersPage)
  assert.match(html, /Account A[\s\S]+Active[\s\S]+Account B[\s\S]+Standby[\s\S]+Codex Pro[\s\S]+Standby/)
  for (const example of ["omni route resolve", "omni models work", "omni session fork", "omni route replace remove", "omni init my-plugin"]) {
    assert.ok(html.includes(example), example)
  }
  for (const href of ["/", "/routing", "/docs/plugins#publish"]) assert.ok(html.includes(`href="${href}"`))
})

test("compact marketplace and labeled guide commands share selectable fallback text", async () => {
  const { CopyCommand } = await import("../app/components/CopyCommand")
  for (const label of ["Example", undefined]) {
    const html = render(() => React.createElement(CopyCommand, { text: "omni add pi", label }))
    assert.match(html, /href="#command-/)
    assert.match(html, /<code[^>]*tabindex="-1"[^>]*>omni add pi<\/code>/i)
  }
})

test("the sixth reel opens an example and a local starter, never a fictitious listing", () => {
  const html = render(HomePage)
  const hero = html.split("</section>")[0]
  assert.equal(hero.match(/class="reel /g)?.length, 6)
  for (const id of ["claude-code", "codex", "antigravity", "opencode", "pi", "custom"]) {
    assert.ok(hero.includes(`src="/landing/${id}.svg"`))
  }
  assert.ok(hero.includes('for="turn-custom"'))
  assert.ok(hero.includes('>Your plugin</span>'))
  assert.equal(html.match(/for="turn-custom"/g)?.length, 2)
  const customLabel = html.split('for="setup-custom">')[1].split("</label>")[0]
  assert.equal(customLabel.replace(/<[^>]*>/g, ""), "Your plugin")
  assert.match(html, /omni init my-plugin &amp;&amp;\s+\.\/my-plugin\/omni-plugin --test &quot;Hello&quot;/)
  assert.match(html, /omni plugin install \.\/my-plugin &amp;&amp;\s+omni account create work --plugin my-plugin/)
  assert.match(html, /href="\/docs\/plugins">Plugin authoring guide/)
  assert.match(html, /href="\/plugins">Explore the marketplace/)
  assert.doesNotMatch(html, /omni add (?:custom|my-plugin)|href="\/plugins\/(?:custom|my-plugin)"/)
})

test("each design renders a complete landing page and plugin picker without scripts", () => {
  const artwork = {
    glow: 'class="glow-figure"',
    relay: 'class="railway"',
    camp: 'class="campsite"',
  }
  for (const { value } of designs) {
    const html = render(() => React.createElement(Landing, { initialDesign: value }))
    assert.ok(html.includes(`data-design="${value}"`))
    assert.equal(html.match(/<h1>/g)?.length, 1)
    assert.ok(html.includes(artwork[value]))
    assert.equal(html.match(/class="reel /g)?.length, 6)
    for (const group of ["turn", "setup"]) {
      assert.equal(html.match(new RegExp(`<input[^>]*id="${group}-`, "g"))?.length, 6)
    }
    for (const id of ["agent-prompt", "remote-login", "init-plugin", "get-started"]) {
      assert.ok(html.includes(`id="${id}"`), id)
    }
    for (const [, src] of html.matchAll(/<img[^>]* src="(\/landing\/[^"]+)"/g)) {
      assert.ok(existsSync("public" + src), src)
    }
  }
  assert.ok(render(PowerUsersPage).includes('src="/landing/silicon.svg"'))
  assert.ok(existsSync("public/landing/silicon.svg"))
})

test("Relay has local scenery for both breakpoints and an independent train", () => {
  const relay = render(() => React.createElement(Landing, { initialDesign: "relay" }))
  assert.ok(relay.includes('src="/landing/train.svg"'))
  for (const file of ["harbor.png", "harbor-small.png"]) {
    assert.ok(existsSync("public/landing/" + file), file)
  }
  assert.ok(!render(HomePage).includes('src="/landing/train.svg"'))
})

test("Camp keeps the six characters and serves its scene locally", () => {
  const camp = render(() => React.createElement(Landing, { initialDesign: "camp" }))
  assert.equal(camp.match(/class="glow-figure"/g)?.length, 6)
  assert.ok(camp.includes('class="campfire"'))
  for (const file of ["camp.png", "camp-small.png", "campfire.png", "moon.svg", "stars.svg"]) {
    assert.ok(existsSync("public/landing/" + file), file)
  }
})

test("design links keep the current section and only carry changed settings", () => {
  const page = new URL("https://example.org/?from=review#remote-login")
  const settings = { space: 70, type: 120, art: 90, motion: false }
  const next = previewURL(page, "relay", settings)
  assert.equal(next.pathname, "/preview/relay")
  assert.deepEqual(readSettings(next.searchParams), settings)
  assert.equal(previewURL(next, "glow", defaults).href, "https://example.org/preview/glow?from=review#remote-login")
  assert.equal(page.pathname, "/")
  assert.deepEqual(readSettings(new URLSearchParams("type=0&space=141&art=78.5&motion=maybe")), defaults)
  assert.ok(!isDesign("unknown"))
})
