import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { openings } from "../../../landing/openings"
import "../../../landing/openings/base.css"
import { Bloom } from "../../../landing/openings/Bloom"
import { Letter } from "../../../landing/openings/Letter"
import { Verse } from "../../../landing/openings/Verse"
import { Compose } from "../../../landing/openings/Compose"
import { Hours } from "../../../landing/openings/Hours"
import { Margins } from "../../../landing/openings/Margins"
import { Fork } from "../../../landing/openings/Fork"
import { Reel } from "../../../landing/openings/Reel"
import { Thread } from "../../../landing/openings/Thread"
import { Zoom } from "../../../landing/openings/Zoom"

export const generateStaticParams = () => openings.map(({ id }) => ({ opening: id }))
const readings = { bloom: Bloom, letter: Letter, verse: Verse, compose: Compose, hours: Hours, margins: Margins, fork: Fork, reel: Reel, thread: Thread, zoom: Zoom }
type Props = { params: Promise<{ opening: string }> }

async function selected({ params }: Props) {
  const { opening } = await params
  const choice = openings.find(item => item.id === opening)
  if (!choice) notFound()
  return choice
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const choice = await selected(props)
  return { title: choice.name + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function OpeningPage(props: Props) {
  const choice = await selected(props)
  const Reading = readings[choice.id]
  return <Landing design="passage" opening={choice.id}>
    <section className="opening" data-opening={choice.id} aria-label="Why we built Silicon Omni"><Reading /></section>
  </Landing>
}
