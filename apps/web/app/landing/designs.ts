export const designs = [
  { value: "passage", label: "Passage" },
  { value: "postcards", label: "Postcards" },
  { value: "atlas", label: "Atlas" },
  { value: "score", label: "Score" },
  { value: "garden", label: "Garden" },
] as const

export type Design = typeof designs[number]["value"]
export const isDesign = (value: string): value is Design => designs.some(d => d.value === value)

export const defaults = { space: 100, type: 100, art: 100, motion: true }
export type Settings = typeof defaults
export const dimensions = [
  { key: "space", label: "Spacing", min: 70, max: 140 },
  { key: "type", label: "Headline size", min: 80, max: 120 },
  { key: "art", label: "Artwork size", min: 75, max: 120 },
] as const

export function readSettings(params: URLSearchParams): Settings {
  const settings = { ...defaults, motion: params.get("motion") !== "off" }
  for (const { key, min, max } of dimensions) {
    const n = Number(params.get(key))
    if (Number.isInteger(n) && n >= min && n <= max) settings[key] = n
  }
  return settings
}

export function previewURL(url: URL, design: Design, settings: Settings) {
  const result = new URL(url)
  result.pathname = "/preview/" + design
  for (const { key } of dimensions) {
    if (settings[key] === defaults[key]) result.searchParams.delete(key)
    else result.searchParams.set(key, String(settings[key]))
  }
  if (settings.motion) result.searchParams.delete("motion")
  else result.searchParams.set("motion", "off")
  return result
}
