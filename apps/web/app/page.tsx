import type { Metadata } from "next"
import { HomeEdition } from "./landing/Edition"
import { PageContent } from "./landing/PageContent"
import { BraidHero } from "./landing/illustrations/BraidHero"
import { Passage } from "./landing/passage/Passage"

export const metadata: Metadata = { alternates: { types: { "text/plain": "/llms.txt" } } }

export default function HomePage() {
  return <HomeEdition>
    <PageContent footer={false}>
      <Passage hero={<BraidHero />} endAtHero />
    </PageContent>
  </HomeEdition>
}
