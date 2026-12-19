import type { Opening } from "./index"
import "./base.css"
import { Bloom } from "./Bloom"
import { Letter } from "./Letter"
import { Verse } from "./Verse"
import { Compose } from "./Compose"
import { Hours } from "./Hours"
import { Margins } from "./Margins"
import { Fork } from "./Fork"
import { Reel } from "./Reel"
import { Thread } from "./Thread"
import { Zoom } from "./Zoom"

const readings = { bloom: Bloom, letter: Letter, verse: Verse, compose: Compose, hours: Hours, margins: Margins, fork: Fork, reel: Reel, thread: Thread, zoom: Zoom }

export function Intro({ opening }: { opening: Opening }) {
  const Reading = readings[opening]
  return <section className="opening" data-opening={opening} aria-label="Why we built Silicon Omni"><Reading /></section>
}
