import { dialPath } from "../dials"

export const finishes = [
  { id: "alloy", name: "Alloy" },
  { id: "ceramic", name: "Ceramic" },
  { id: "glass", name: "Glass" },
  { id: "matrix", name: "Matrix" },
  { id: "print", name: "Print" },
] as const
export type Finish = typeof finishes[number]["id"]
export const finishGallery = "/preview/finishes"
export const getFinish = (id?: string | null) => finishes.find(f => f.id === id)?.id
export function finishPath(id: Finish, search = "") {
  const params = new URLSearchParams(search)
  params.set("finish", id)
  return dialPath("studio") + "?" + params
}
