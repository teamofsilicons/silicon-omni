import type { Metadata } from "next"
import { HomeEdition } from "./landing/Edition"
import { PageContent } from "./landing/PageContent"
import { PrintArt } from "./landing/illustrations/PrintArt"
import { IllustratedHero } from "./landing/illustrations/IllustratedHero"
import { Passage } from "./landing/passage/Passage"
import { Chapters } from "./landing/chapters/Chapters"

const title = "Silicon Omni — Build with the models you already pay for"
const description = "Connect your agents and apps to existing AI subscriptions, provider APIs, on-device models and custom models with the Silicon Omni SDK."

export const metadata: Metadata = {
  title, description,
  openGraph: { title, description, siteName: "Silicon Omni", type: "website" },
  alternates: { types: { "text/plain": "/llms.txt" } },
}

export default function HomePage() {
  return <HomeEdition>
    <PageContent footer={false}>
      <Passage hero={<IllustratedHero><PrintArt scene="strings" /></IllustratedHero>} endAtHero />
      <Chapters />
    </PageContent>
  </HomeEdition>
}
