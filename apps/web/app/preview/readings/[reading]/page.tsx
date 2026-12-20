import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { readings } from "../../../landing/readings"
import { Zoom } from "../../../landing/openings/Zoom"
import "../../../landing/openings/base.css"

export const generateStaticParams = () => readings.map(({ id }) => ({ reading: id }))
type Props = { params: Promise<{ reading: string }> }

async function selected({ params }: Props) {
  const { reading } = await params
  const choice = readings.find(item => item.id === reading)
  if (!choice) notFound()
  return choice
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const choice = await selected(props)
  return { title: choice.name + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function ReadingPage(props: Props) {
  const choice = await selected(props)
  return <Landing design="passage" reading={choice.id}>
    <section className="opening" data-opening="zoom" aria-label="How Silicon Omni powers your agent">
      <Zoom style={choice.id} />
    </section>
  </Landing>
}
