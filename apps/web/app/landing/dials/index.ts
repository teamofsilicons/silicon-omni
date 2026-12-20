export const dials = [
  { id: "studio", name: "Studio", action: "After the text", place: "text" },
  { id: "halo", name: "Halo", action: "Inside the ring", place: "hub" },
  { id: "sunrise", name: "Sunrise", action: "Below the arc", place: "under" },
  { id: "drum", name: "Drum", action: "With the question", place: "message" },
  { id: "iris", name: "Iris", action: "In the header", place: "header" },
  { id: "pocket", name: "Pocket", action: "Next to the dial", place: "beside" },
] as const

export type DialKind = typeof dials[number]["id"]
export type Placement = typeof dials[number]["place"]
export const dialGallery = "/preview/dials"
export const dialPath = (id: DialKind) => dialGallery + "/" + id

// Two placements use the space inside a particular instrument. The other
// four can be pinned across all six studies for a side-by-side comparison.
export const placements = [
  ["", "As designed"],
  ["text", "After the text"],
  ["under", "Under the dial"],
  ["message", "With the question"],
  ["header", "In the header"],
] as const
export function placementFor(id: DialKind, override?: string | null): Placement {
  return placements.find(([value]) => value === override)?.[0] || dials.find(item => item.id === id)!.place
}
