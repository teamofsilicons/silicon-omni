import { dials, dialGallery, dialPath, type DialKind } from "../dials"
import { readingGallery, readingPath, readings, type ReadingStyle } from "../readings"
import { galleryPath, openings, openingPath, type Opening } from "../openings"
import { illustrationGallery, illustrations, isIllustration, isNewPrint, newPrints, type Illustration } from "../illustrations"

export const heroes = [
  { id: "kites", name: "Kites", action: "Fly a different model" },
  { id: "cabin", name: "Cabin", action: "Slide between turns" },
  { id: "express", name: "Express", action: "Reach an account limit" },
  { id: "patch", name: "Patch", action: "Plug in a harness" },
  { id: "portrait", name: "Portrait", action: "Get to know Scout" },
  { id: "pollen", name: "Pollen", action: "Start a new session" },
  { id: "signal", name: "Signal", action: "Explore a session" },
  { id: "airmail", name: "Airmail", action: "Try a remote sign-in" },
  { id: "index", name: "Index", action: "Choose a task" },
  { id: "wallet", name: "Wallet", action: "Bring a subscription" },
] as const

export type Hero = typeof heroes[number]["id"] | Illustration
export type Intro = Opening | "passage"
export type Selection = { kind: "opening"; id: Opening } | { kind: "hero"; id: Hero; intro?: Intro }
  | { kind: "reading"; id: ReadingStyle }
  | { kind: "dial"; id: DialKind }
export const heroGallery = "/preview/heroes"
const galleryFor = (id: Hero) => isIllustration(id) ? illustrationGallery : heroGallery
const samplesFor = (id: Hero) => isNewPrint(id) ? newPrints : isIllustration(id) ? illustrations : heroes
export const heroPath = (id: Hero, intro?: Intro) => galleryFor(id) + "/" + id + (intro ? "/" + intro : "")

export function collection(selection: Selection) {
  const group = selection.kind === "hero"
    ? { gallery: galleryFor(selection.id), items: samplesFor(selection.id)
        .map(item => ({ ...item, path: heroPath(item.id, selection.intro) })) }
    : selection.kind === "dial" ? { gallery: dialGallery, items: dials.map(item => ({ ...item, path: dialPath(item.id) })) }
    : selection.kind === "reading" ? { gallery: readingGallery, items: readings.map(item => ({ ...item, path: readingPath(item.id) })) }
    : { gallery: galleryPath, items: openings.map(item => ({ ...item, path: openingPath(item.id) })) }
  const index = group.items.findIndex(item => item.id === selection.id)
  return {
    ...group, index, current: group.items[index],
    previous: group.items.at(index - 1)!, next: group.items[(index + 1) % group.items.length],
  }
}
