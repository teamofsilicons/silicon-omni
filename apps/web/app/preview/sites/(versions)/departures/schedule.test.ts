import test from "node:test"
import assert from "node:assert/strict"
import { line, lines, steps, tabs } from "./schedule"

test("every row fits its columns, so no word is cut off by the board", () => {
  for (const { columns, rows, id } of tabs) {
    assert.equal(columns.reduce((sum, [, width]) => sum + width, 0), 50, id)
    assert.ok(rows.length <= lines, id)
    const all = id === "work" ? [...rows.map(row => row.cells), ...steps.flatMap(step => Object.values(step).map(({ cells }) => cells))] : rows.map(row => row.cells)
    for (const cells of all) {
      cells.forEach((text, i) => assert.ok(text.length <= columns[i][1], text))
      assert.equal(line(columns, cells).length, 50)
    }
  }
  const ids = tabs.flatMap(tab => tab.rows.map(row => row.id))
  assert.equal(new Set(ids).size, ids.length)
})
