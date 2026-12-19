import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Landing } from "../../../landing/Landing"
import { Intro } from "../../../landing/openings/Intro"
import { openings } from "../../../landing/openings"
import { heroes } from "../../../landing/heroes"
import { Scene } from "../../../landing/heroes/Hero"
import { Kites } from "../../../landing/heroes/Kites"
import { Cabin } from "../../../landing/heroes/Cabin"
import { Express } from "../../../landing/heroes/Express"
import { Patch } from "../../../landing/heroes/Patch"
import { Portrait } from "../../../landing/heroes/Portrait"
import { Pollen } from "../../../landing/heroes/Pollen"
import { Signal } from "../../../landing/heroes/Signal"
import { Airmail } from "../../../landing/heroes/Airmail"
import { IndexHero } from "../../../landing/heroes/IndexHero"
import { Wallet } from "../../../landing/heroes/Wallet"

const scenes = { kites: Kites, cabin: Cabin, express: Express, patch: Patch, portrait: Portrait, pollen: Pollen, signal: Signal, airmail: Airmail, index: IndexHero, wallet: Wallet }
type Props = { params: Promise<{ variant: string[] }> }

// Pre-render the ten standalone views. Pairings use the same components on demand.
export const generateStaticParams = () => heroes.map(({ id }) => ({ variant: [id] }))

async function selected({ params }: Props) {
  const { variant } = await params
  const [name, reading] = variant
  const hero = heroes.find(item => item.id === name)
  const opening = reading === "passage" ? "passage" as const : openings.find(item => item.id === reading)?.id
  if (!hero || (reading && !opening) || variant.length > 2) notFound()
  return { hero, opening }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { hero } = await selected(props)
  return { title: hero.name + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function HeroPage(props: Props) {
  const { hero, opening } = await selected(props)
  const Concept = scenes[hero.id]
  const scene = <Scene id={hero.id}><Concept /></Scene>
  return <Landing design="passage" hero={{ id: hero.id, intro: opening, scene }}>
    {opening && opening !== "passage" ? <Intro opening={opening} /> : undefined}
  </Landing>
}
