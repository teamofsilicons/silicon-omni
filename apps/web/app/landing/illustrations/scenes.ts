export const scenes = [
  { id: "wings", name: "Wingspan", alt: "A blue Silicon spreads a pair of feathered wings, one fiery orange and one ocean blue." },
  { id: "prism", name: "Prism", alt: "A crystal prism brings six rays of colored light together to power a Silicon." },
  { id: "wave", name: "Perfect wave", alt: "A Silicon surfs the crest of a turquoise wave in front of the setting sun." },
  { id: "orbit", name: "Orbit", alt: "A Silicon floats at the center of a small solar system of colorful planets." },
  { id: "rocket", name: "Liftoff", alt: "A Silicon pilots a red rocket that leaves a multicolored trail of stardust." },
] as const

export type SceneId = typeof scenes[number]["id"]
export const sceneGallery = "/preview/silicons"
export const scenePath = (id: SceneId, search = "") => sceneGallery + "/" + id + search + "#hero"

export function sceneSelection(scene: SceneId) {
  const index = scenes.findIndex(item => item.id === scene)
  return {
    index, name: scenes[index].name,
    previous: scenes[(index + scenes.length - 1) % scenes.length],
    next: scenes[(index + 1) % scenes.length],
  }
}
