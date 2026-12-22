export const scenes = [
  { id: "wings", name: "Wingspan", alt: "A blue Silicon spreads a pair of feathered wings, one fiery orange and one ocean blue." },
  { id: "prism", name: "Prism", alt: "A crystal prism brings six rays of colored light together to power a Silicon." },
  { id: "wave", name: "Perfect wave", alt: "A Silicon surfs the crest of a turquoise wave in front of the setting sun." },
  { id: "orbit", name: "Orbit", alt: "A Silicon floats at the center of a small solar system of colorful planets." },
  { id: "rocket", name: "Liftoff", alt: "A Silicon pilots a red rocket that leaves a multicolored trail of stardust." },
] as const

export const prisms = [
  { id: "focus", name: "Focus", alt: "Six bands of color meet inside a glass prism. A single beam fades into blue pixels beside a Silicon." },
  { id: "aurora", name: "Aurora", alt: "A wave of colored light flows through an inverted prism and curls toward a Silicon." },
  { id: "relay", name: "Relay", alt: "Two glass prisms split a beam into a spectrum, then reunite the colors to power a Silicon." },
  { id: "halo", name: "Halo", alt: "Two prisms gather warm and cool light around a Silicon inside a luminous ring." },
  { id: "portal", name: "Portal", alt: "A Silicon steps through the opening of a hollow triangular prism filled with rainbow light." },
] as const

export const prints = [
  { id: "downbeat", name: "The downbeat", alt: "A Silicon raises its baton between a vermilion cello and a cobalt grand piano. Notes gather above the little conductor." },
  { id: "songbirds", name: "Songbirds", alt: "A cardinal and a blue jay share a musical perch. Between them, a Silicon reads the score." },
  { id: "confluence", name: "Confluence", alt: "Two streams, one lit by sunrise and one in the blue shade of the mountains, carry a Silicon downstream in a red canoe." },
  { id: "leaf", name: "Leaf ferry", alt: "Three colored currents join beneath a curled leaf. A Silicon sails past a lotus and a hovering dragonfly." },
  { id: "rhapsody", name: "Rhapsody", alt: "Five lines of music pour from a golden French horn and become one river, carrying a Silicon in a paper boat." },
] as const

export const encore = [
  { id: "overture", name: "Overture", alt: "Two swallows hold up a curving score while a Silicon gives them the first cue." },
  { id: "keys", name: "Four hands", alt: "A scarlet finch and a blue jay join a Silicon on a ribbon of piano keys." },
  { id: "strings", name: "Strings", alt: "A little bird sings from the crown of a golden harp. A Silicon brings in a blue cello from behind its music stand." },
  { id: "chorus", name: "Dawn chorus", alt: "Four songbirds perch on flowering branches. A Silicon in the center of a camellia cues their morning song." },
  { id: "jazz", name: "Blue note", alt: "A Silicon sings into a vintage microphone, accompanied by two songbirds on saxophone and drums." },
] as const

export const allScenes = [...scenes, ...prisms, ...prints, ...encore]
export type SceneId = typeof allScenes[number]["id"]
export type PrintId = (typeof prints | typeof encore)[number]["id"]
export const sceneGallery = "/preview/silicons"
export const prismGallery = "/preview/prisms"
export const printGallery = "/preview/prints"
export const encoreGallery = "/preview/encore"
export const isPrismStudy = (scene: string) => prisms.some(item => item.id === scene)
export const isPrint = (scene: string): scene is PrintId =>
  prints.some(item => item.id === scene) || encore.some(item => item.id === scene)

function collection(scene: SceneId) {
  if (encore.some(item => item.id === scene)) return { items: encore, gallery: encoreGallery }
  if (isPrint(scene)) return { items: prints, gallery: printGallery }
  if (isPrismStudy(scene)) return { items: prisms, gallery: prismGallery }
  return { items: scenes, gallery: sceneGallery }
}

export const scenePath = (id: SceneId, search = "") =>
  collection(id).gallery + "/" + id + search + "#hero"

export function sceneSelection(scene: SceneId) {
  const { items, gallery } = collection(scene)
  const index = items.findIndex(item => item.id === scene)
  return {
    index, name: items[index].name, alt: items[index].alt, count: items.length, gallery,
    previous: items[(index + items.length - 1) % items.length],
    next: items[(index + 1) % items.length],
  }
}

// Keep comparison links shareable. While the original is visible, the arrows
// still move in the set of studies and toggling returns to the same study.
export function sceneLinks(scene: SceneId, search: string, hidden = false) {
  const params = new URLSearchParams(search)
  const reference = scene === "prism" ? prisms.find(item => item.id === params.get("compare")) : undefined
  const current = reference?.id ?? scene
  const selection = sceneSelection(current)
  params.delete("compare")
  if (hidden) params.set("controls", "off")
  const url = (id: SceneId) => scenePath(id, params.size ? "?" + params : "")
  const previous = url(selection.previous.id)
  const next = url(selection.next.id)
  if (!reference && isPrismStudy(scene)) params.set("compare", scene)
  const compare = reference ? url(current) : isPrismStudy(scene) ? url("prism") : undefined
  return { selection, previous, next, compare, original: Boolean(reference) }
}
