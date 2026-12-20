import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { dials } from "../../../landing/dials"
import { Study } from "../../../landing/dials/Study"
import { readings } from "../../../landing/readings"
import { Zoom } from "../../../landing/openings/Zoom"
import { openings } from "../../../landing/openings"
import { Intro } from "../../../landing/openings/Intro"
import { reveals } from "../../../landing/reveals"
import { RevealScene } from "../../../landing/reveals/RevealScene"
import { Koi } from "../../../landing/reveals/Koi"
import { Prism } from "../../../landing/reveals/Prism"
import { Pencil } from "../../../landing/reveals/Pencil"
import { Flock } from "../../../landing/reveals/Flock"
import { Console } from "../../../landing/reveals/Console"
import { Tide } from "../../../landing/reveals/Tide"
import { Overprint } from "../../../landing/reveals/Overprint"
import { Orbit } from "../../../landing/reveals/Orbit"
import { Frames } from "../../../landing/reveals/Frames"
import { Recall } from "../../../landing/reveals/Recall"

const concepts = { koi: Koi, prism: Prism, pencil: Pencil, flock: Flock, console: Console,
  tide: Tide, overprint: Overprint, orbit: Orbit, frames: Frames, recall: Recall }

type Props = { params: Promise<{ variant: string[] }> }

export const generateStaticParams = () => reveals.map(({ id }) => ({ variant: [id, "passage"] }))

async function selected({ params }: Props) {
  const { variant } = await params
  const [name, reading] = variant
  const concept = reveals.find(item => item.id === name)
  const opening = openings.find(item => item.id === reading)?.id
  const dial = dials.find(item => item.id === reading)?.id
  const style = readings.find(item => item.id === reading)?.id
  const intro = reading === "passage" ? "passage" as const : opening ?? dial ?? style
  if (!concept || (reading && !intro) || variant.length > 2) notFound()
  return { concept, intro, opening, dial, style }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { concept } = await selected(props)
  return { title: concept.name + " · One Silicon. Many models.", robots: { index: false, follow: false } }
}

export default async function RevealPage(props: Props) {
  const { concept: { id }, intro, opening, dial, style } = await selected(props)
  const Concept = concepts[id]
  const scene = <RevealScene id={id}><Concept /></RevealScene>
  return <Landing design="passage" hero={{ id, intro, scene }}>
    {opening ? <Intro opening={opening} /> : (dial || style) ?
      <section className="opening" data-opening="zoom" aria-label="How Silicon Omni powers your agent">
        {dial ? <Study kind={dial} /> : <Zoom style={style} />}
      </section> : undefined}
  </Landing>
}
