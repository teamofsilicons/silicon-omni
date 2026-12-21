import { notFound } from "next/navigation"
import { PreviewEdition } from "../../landing/PreviewEdition"
import { PageContent } from "../../landing/PageContent"
import { Passage } from "../../landing/passage/Passage"
import { IllustratedHero } from "../../landing/illustrations/IllustratedHero"
import { SiliconArt } from "../../landing/illustrations/SiliconArt"
import { allScenes } from "../../landing/illustrations/scenes"

type Props = { params: Promise<{ scene: string }> }

async function resolveScene(params: Props["params"]) {
  const { scene } = await params
  return allScenes.find(item => item.id === scene) ?? notFound()
}

export async function generateMetadata({ params }: Props) {
  const { name } = await resolveScene(params)
  return { title: name + " · Silicon Omni", robots: { index: false, follow: false } }
}

export default async function ScenePreview({ params }: Props) {
  const { id } = await resolveScene(params)
  return <PreviewEdition key={id} design="passage" scene={id}>
    <PageContent footer={false}>
      <Passage hero={<IllustratedHero><SiliconArt scene={id} /></IllustratedHero>} endAtHero />
    </PageContent>
  </PreviewEdition>
}
