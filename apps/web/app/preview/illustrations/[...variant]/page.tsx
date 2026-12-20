import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { allPrints } from "../../../landing/illustrations"
import { PrintHero } from "../../../landing/illustrations/PrintHero"
import { openings } from "../../../landing/openings"
import { Intro } from "../../../landing/openings/Intro"

type Props = { params: Promise<{ variant: string[] }> }
export const generateStaticParams = () => allPrints.map(({ id }) => ({ variant: [id, "passage"] }))

async function selected({ params }: Props) {
  const { variant } = await params
  const [name, reading] = variant
  const art = allPrints.find(item => item.id === name)
  const intro = reading === "passage" ? "passage" as const : openings.find(item => item.id === reading)?.id
  if (!art || (reading && !intro) || variant.length > 2) notFound()
  return { art, intro }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { art } = await selected(props)
  return { title: art.title + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function IllustrationPage(props: Props) {
  const { art, intro } = await selected(props)
  const scene = <PrintHero art={art} paired={Boolean(intro)} />
  return <Landing design="passage" hero={{ id: art.id, intro, scene }}>
    {intro && intro !== "passage" ? <Intro opening={intro} /> : undefined}
  </Landing>
}
