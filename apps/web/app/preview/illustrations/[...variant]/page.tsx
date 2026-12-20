import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { Scene } from "../../../landing/heroes/Hero"
import { illustrations, imagePath } from "../../../landing/illustrations"
import { openings } from "../../../landing/openings"
import { Intro } from "../../../landing/openings/Intro"
import "./hero.css"

type Props = { params: Promise<{ variant: string[] }> }
export const generateStaticParams = () => illustrations.map(({ id }) => ({ variant: [id, "passage"] }))

async function selected({ params }: Props) {
  const { variant } = await params
  const [name, reading] = variant
  const art = illustrations.find(item => item.id === name)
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
  const scene = <Scene id={art.id}>
    <div className="illustrated-hero">
      <h1>One Silicon.<br /><span className="accent">Many models.</span></h1>
      <p className="intro">Silicon Omni lets your agent switch models and carry on the same conversation.</p>
      <img src={imagePath(art.id)} width={1983} height={793} alt={art.alt} fetchPriority="high" />
    </div>
  </Scene>
  return <Landing design="passage" hero={{ id: art.id, intro, scene }}>
    {intro && intro !== "passage" ? <Intro opening={intro} /> : undefined}
  </Landing>
}
