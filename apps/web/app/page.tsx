import type { Metadata } from "next"
import { HomeEdition } from "./landing/Edition"
import { PageContent } from "./landing/PageContent"
import { silkBraid } from "./landing/illustrations"
import { PrintHero } from "./landing/illustrations/PrintHero"
import { Passage } from "./landing/passage/Passage"

export const metadata: Metadata = { alternates: { types: { "text/plain": "/llms.txt" } } }

export default function HomePage() {
  return <HomeEdition>
    <PageContent footer={false}>
      <Passage hero={<PrintHero art={silkBraid} paired />} endAtHero />
    </PageContent>
  </HomeEdition>
}
