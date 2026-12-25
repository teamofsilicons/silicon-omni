import { notFound } from "next/navigation"
import { HomeEdition } from "../../../landing/Edition"
import { PageContent } from "../../../landing/PageContent"
import { Passage } from "../../../landing/passage/Passage"
import { IllustratedHero } from "../../../landing/illustrations/IllustratedHero"
import { IdeaBar } from "../IdeaBar"
import { Mosaic } from "../Mosaic"
import { ideas, intro } from "../ideas"

type Props = { params: Promise<{ idea: string }> }

export const dynamicParams = false
export const generateStaticParams = () => ideas.map(({ id }) => ({ idea: id }))

async function find(params: Props["params"]) {
  const { idea } = await params
  return ideas.find(({ id }) => id === idea) ?? notFound()
}

export async function generateMetadata({ params }: Props) {
  const { name } = await find(params)
  return { title: name + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function IdeaPage({ params }: Props) {
  const { id, headline, alt } = await find(params)
  return <HomeEdition key={id}>
    <PageContent footer={false}>
      <Passage endAtHero hero={<IllustratedHero headline={headline} text={intro}>
        <Mosaic id={id} alt={alt} live />
      </IllustratedHero>} />
    </PageContent>
    <IdeaBar id={id} />
  </HomeEdition>
}
