import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { openings } from "../../../landing/openings"
import { Intro } from "../../../landing/openings/Intro"

export const generateStaticParams = () => openings.map(({ id }) => ({ opening: id }))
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
  return <Landing design="passage" opening={choice.id}>
    <Intro opening={choice.id} />
  </Landing>
}
