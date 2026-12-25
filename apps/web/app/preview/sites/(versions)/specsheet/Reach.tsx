"use client"

import { useState } from "react"
import { PLUGINS_REGISTRY } from "@/lib/omni-data"

const families = [...new Set(PLUGINS_REGISTRY.flatMap(plugin => plugin.families))]
type By = "name" | "count" | string

// Which model families each plugin can offer, sortable by any column.
export function Reach() {
  const [by, setBy] = useState<By>("name")
  const rows = [...PLUGINS_REGISTRY].sort((a, b) =>
    by === "count" ? b.families.length - a.families.length
    : by === "name" ? 0
    : Number(b.families.includes(by)) - Number(a.families.includes(by)))
  const head = (key: By, label: string) => <th key={key} scope="col" aria-sort={by === key ? "descending" : "none"}>
    <button type="button" onClick={() => setBy(key)}>{label}<span aria-hidden>{by === key ? "↓" : ""}</span></button>
  </th>
  return <table className="grid reach">
    <caption>Model families by plugin. What you see depends on the account behind it.</caption>
    <thead><tr>{head("name", "Plugin")}{families.map(family => head(family, family))}{head("count", "Total")}</tr></thead>
    <tbody>{rows.map(({ id, name, families: has }) => <tr key={id}>
      <th scope="row"><a href={"/plugins/" + id}>{name}</a></th>
      {families.map(family => <td key={family} data-family={family}>{has.includes(family)
        ? <><i aria-hidden /><span>Yes</span></> : <span>No</span>}</td>)}
      <td>{has.length}</td>
    </tr>)}</tbody>
  </table>
}
