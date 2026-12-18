"use client"

import { createContext, useContext, useState, type ReactNode } from "react"
import { choices, type AgentId } from "./agents"

const Selection = createContext<{ selected: AgentId; select: (id: AgentId) => void } | null>(null)

export function PluginSelection({ children }: { children: ReactNode }) {
  const [selected, select] = useState<AgentId>(choices[0].id)
  return <Selection.Provider value={{ selected, select }}>{children}</Selection.Provider>
}

export function usePluginSelection() {
  const choice = useContext(Selection)
  if (!choice) throw new Error("Missing PluginSelection provider")
  return choice
}

// Both groups still operate as native radios before hydration.
export function PluginRadio({ group, id, name }: { group: "turn" | "setup"; id: AgentId; name: string }) {
  const choice = usePluginSelection()
  return <input
    aria-label={name}
    id={group + "-" + id} name={group} value={id}
    type="radio" checked={choice.selected === id} onChange={() => choice.select(id)}
  />
}
