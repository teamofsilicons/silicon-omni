import type { Design } from "./designs"
import { PreviewEdition } from "./PreviewEdition"
import { PageContent } from "./PageContent"
import { Passage } from "./passage/Passage"
import { Postcards } from "./postcards/Postcards"
import { Atlas } from "./atlas/Atlas"
import { Score } from "./score/Score"
import { Garden } from "./garden/Garden"
import type { DialKind } from "./dials"
import type { ReadingStyle } from "./readings"
import type { Opening } from "./openings"
import type { Hero, Intro, Selection } from "./heroes"
import type { ReactNode } from "react"

// Only the selected story and its artwork are put into the document.
const pages = { passage: Passage, postcards: Postcards, atlas: Atlas, score: Score, garden: Garden }

type Page =
  | { design: Design; dial?: never; reading?: never; opening?: never; hero?: never; children?: never }
  | { design: "passage"; dial?: never; reading?: never; opening: Opening; hero?: never; children: ReactNode }
  | { design: "passage"; dial: DialKind; reading?: never; opening?: never; hero?: never; children: ReactNode }
  | { design: "passage"; dial?: never; reading: ReadingStyle; opening?: never; hero?: never; children: ReactNode }
  | { design: "passage"; dial?: never; reading?: never; opening?: never; hero: { id: Hero; intro?: Intro; scene: ReactNode }; children?: ReactNode }

export function Landing({ design, opening, dial, reading, hero, children }: Page) {
  const Story = pages[design]
  const preview: Selection | undefined = hero ? { kind: "hero", id: hero.id, intro: hero.intro }
    : dial ? { kind: "dial", id: dial }
    : reading ? { kind: "reading", id: reading }
    : opening ? { kind: "opening", id: opening } : undefined
  return <PreviewEdition design={design} preview={preview} key={hero ? hero.id + "/" + hero.intro : dial ?? reading ?? opening ?? design}>
    <PageContent>
      {preview ? <Passage hero={hero?.scene}>{hero && !hero.intro ? false : children}</Passage> : <Story />}
    </PageContent>
  </PreviewEdition>
}
