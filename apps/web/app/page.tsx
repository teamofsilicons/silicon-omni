import type { Metadata } from "next"
import { HomeEdition } from "./landing/Edition"
import { PageContent } from "./landing/PageContent"
import { FocusArt } from "./landing/illustrations/FocusArt"
import { IllustratedHero } from "./landing/illustrations/IllustratedHero"
import { Passage } from "./landing/passage/Passage"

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
      <Passage hero={<IllustratedHero><FocusArt /></IllustratedHero>} endAtHero />
    </PageContent>
  </HomeEdition>
}
