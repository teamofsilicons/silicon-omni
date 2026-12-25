import type { Metadata } from "next"
import type { ReactNode } from "react"
import { HomeEdition } from "@/app/landing/Edition"
import { PageContent } from "@/app/landing/PageContent"
import { IllustratedHero } from "@/app/landing/illustrations/IllustratedHero"
import { PrintArt } from "@/app/landing/illustrations/PrintArt"
import { Passage } from "@/app/landing/passage/Passage"
import { VersionBar } from "../VersionBar"
import "../sites.css"

export const metadata: Metadata = {
  title: "Twenty sites for Omni · Silicon Omni", robots: { index: false, follow: false },
}

export default function VersionLayout({ children }: { children: ReactNode }) {
  return <HomeEdition>
    <PageContent footer={false}>
      <Passage hero={<IllustratedHero><PrintArt scene="strings" /></IllustratedHero>} endAtHero />
      <div id="site">{children}</div>
    </PageContent>
    <VersionBar />
  </HomeEdition>
}
