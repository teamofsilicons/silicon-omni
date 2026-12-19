/** Each opening replaces the essay in Passage and ends at the same koi scene. */
export const openings = [
  { id: "bloom", name: "Bloom", action: "Open the flowers" },
  { id: "letter", name: "Letter", action: "Turn the page" },
  { id: "verse", name: "Verse", action: "Play the lines" },
  { id: "compose", name: "Compose", action: "Write your own example" },
  { id: "hours", name: "Hours", action: "Move the sun" },
  { id: "margins", name: "Margins", action: "Follow the footnotes" },
  { id: "fork", name: "Fork", action: "Choose what happens" },
  { id: "reel", name: "Reel", action: "Spin through harnesses" },
  { id: "thread", name: "Thread", action: "Trace a conversation" },
  { id: "zoom", name: "Zoom", action: "Change the length" },
] as const

export type Opening = typeof openings[number]["id"]
export const galleryPath = "/preview/openings"
export const openingPath = (opening: Opening) => galleryPath + "/" + opening
export const openingNumber = (index: number) => String(index + 1).padStart(2, "0")
export function adjacentOpening(id: Opening, direction: 1 | -1) {
  const index = openings.findIndex(item => item.id === id)
  return openings[(index + direction + openings.length) % openings.length]
}
