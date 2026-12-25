import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { ideas } from "../app/preview/ideas/ideas"
import { carry, lift, type Scene } from "../app/preview/ideas/motion"
import { marks, type Cell, type Part } from "../app/preview/ideas/print"

test("every hero idea has artwork the mosaic can print", () => {
  assert.equal(new Set(ideas.map(({ id }) => id)).size, ideas.length)
  for (const { id } of ideas) {
    const svg = readFileSync(new URL("../public/ideas/" + id + ".svg", import.meta.url), "utf8")
    assert.match(svg, /viewBox="0 0 1200 480"/, id)
    assert.doesNotMatch(svg, /<(script|foreignObject|text|filter)\b|\shref="(?!#|data:image\/png;base64,)/, id)
    const values = (key: string) => [...svg.matchAll(new RegExp("data-" + key + '="([^"]*)"', "g"))].flatMap(m => m[1].split(/\s+/))
    const names = new Set(values("name"))
    assert.ok(values("mark").length, id)
    for (const mark of values("mark")) assert.ok(mark in marks, id + " uses the unknown mark " + mark)
    for (const name of [...values("lend"), ...values("when"), ...values("until"), ...values("by")]) {
      assert.ok(names.has(name), id + " refers to the missing layer " + name)
    }
    // A part has to land back on the grid, and balloons need something to carry.
    for (const [dx, dy] of [...svg.matchAll(/data-to="(\S+) (\S+) \S+"/g)].map(m => [+m[1], +m[2]])) assert.ok(dx % 5 === 0 && dy % 5 === 0, id)
    if (values("string").length) assert.ok(values("part").includes("basket"), id)
  }
})

const cells = [[20, 20], [60, 20], [20, 60], [60, 60]].map(([x, y], i) => ({ x, y, chance: .1 + i * .25, pick: i / 4, grain: .5 }) as Cell)
const part = (name: string, rest: Partial<Part>) => ({ name, cells, to: [], by: "", string: [], x: 0, y: 0, ...rest }) as unknown as Part
function run(update: (scene: Scene) => boolean, active: string, calm = false) {
  for (let i = 0; i < 1000; i++) if (!update({ t: i / 60, delta: 1000 / 60, active, live: false, calm })) return
  assert.fail("The motion never settled")
}

test("the pebble lands in its place and comes back", () => {
  for (const calm of [false, true]) {
    const pebble = part("pebble", { to: [190, 200, 90], by: "agent" }), update = carry(pebble)
    update({ t: 0, delta: calm ? 130 : 575, active: "agent", live: false, calm })
    assert.ok(cells.some(c => pebble.place!(c).x > 0))
    run(update, "agent", calm)
    assert.deepEqual([pebble.x, pebble.y, pebble.place], [190, 200, undefined])
    run(update, "", calm)
    assert.deepEqual([pebble.x, pebble.y, pebble.place], [0, 0, undefined])
  }
})

test("one balloon bursts, the others hold, and it fills again", () => {
  for (const calm of [false, true]) {
    const balloons = ["b1", "b2"].map((name, i) => part(name, { string: [40 + i * 200, 80, 100, 200] })), basket = part("basket", {})
    const { update } = lift([...balloons, basket])
    // Crossing it quickly does nothing.
    for (let i = 0; i < 4; i++) update({ t: 0, delta: 16, active: "b1", live: false, calm })
    update({ t: 0, delta: 16, active: "", live: false, calm })
    assert.equal(balloons[0].place, undefined)
    for (let i = 0; i < 200; i++) update({ t: 0, delta: 16, active: "b1", live: false, calm })
    for (const c of cells) assert.equal(balloons[0].place!(c).alpha, 0)
    assert.equal(balloons[1].place, undefined)
    assert.ok(calm ? basket.y === 0 : basket.y > 5 && basket.y < 9)
    run(update, "", calm)
    assert.equal(balloons[0].place, undefined)
    assert.ok(Math.abs(basket.y) < .2)
  }
})
