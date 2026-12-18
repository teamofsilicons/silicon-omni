"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { choices } from "./agents"

type PluginId = typeof choices[number]["id"]
const Selection = createContext<{ selected: PluginId; select: (id: PluginId) => void } | null>(null)

export function PluginSelection({ children }: { children: ReactNode }) {
  const [selected, select] = useState<PluginId>(choices[0].id)
  return <Selection.Provider value={{ selected, select }}>{children}</Selection.Provider>
}

export function usePluginSelection() {
  const choice = useContext(Selection)
  if (!choice) throw new Error("Missing PluginSelection provider")
  return choice
}

// Both fieldsets still operate independently with native HTML and CSS before hydration.
export function PluginRadio({ group, id, name }: { group: "turn" | "setup"; id: PluginId; name: string }) {
  const choice = usePluginSelection()
  return <input
    aria-label={name} aria-describedby={group === "turn" ? "reply-" + id : undefined}
    id={group + "-" + id} name={group} value={id}
    type="radio" checked={choice.selected === id} onChange={() => choice.select(id)}
  />
}
