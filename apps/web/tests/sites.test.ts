import test from "node:test"
import assert from "node:assert/strict"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import EnterprisePage from "../app/enterprise/page"
import PowerUsersPage from "../app/power-users/page"
import { versions } from "../app/preview/sites/versions"
import "../app/preview/sites/(versions)/departures/schedule.test"
import "../app/preview/sites/(versions)/patchbay/patch.test"
import "../app/preview/sites/(versions)/planner/plan.check"

Object.assign(globalThis, { React })

const power = renderToStaticMarkup(React.createElement(PowerUsersPage))
const enterprise = renderToStaticMarkup(React.createElement(EnterprisePage))

for (const { id, name } of versions) test(`${name} covers the whole site without scripts`, async () => {
  const { default: Page } = await import(`../app/preview/sites/(versions)/${id}/page`)
  const html = renderToStaticMarkup(React.createElement(Page))
  for (const href of ["/enterprise", "/power-users", "/plugins", "/docs", "#get-started"]) {
    assert.ok(html.includes(`href="${href}"`), "missing link " + href)
  }
  assert.doesNotMatch(html, /<h1/)
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map(match => match[1])
  assert.deepEqual(ids.filter((value, i) => ids.indexOf(value) !== i), [], "repeated IDs")
  for (const [, path, anchor] of html.matchAll(/href="([^"#]*)#([^"]+)"/g)) {
    if (path === "" && !["start", "get-started", "hero"].includes(anchor)) assert.ok(ids.includes(anchor), "#" + anchor)
    if (path === "/power-users") assert.ok(power.includes(`id="${anchor}"`), path + "#" + anchor)
    if (path === "/enterprise") assert.ok(enterprise.includes(`id="${anchor}"`), path + "#" + anchor)
  }
})
