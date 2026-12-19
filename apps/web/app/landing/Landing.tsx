import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Mark } from "../mark"
import type { Design } from "./designs"
import { repository } from "./product"
import { Edition, Navigation } from "./Edition"
import { Start } from "./Start"
import { Passage } from "./passage/Passage"
import { Postcards } from "./postcards/Postcards"
import { Atlas } from "./atlas/Atlas"
import { Score } from "./score/Score"
import { Garden } from "./garden/Garden"
import type { Opening } from "./openings"
import type { ReactNode } from "react"

// Only the selected story and its artwork are put into the document.
const pages = { passage: Passage, postcards: Postcards, atlas: Atlas, score: Score, garden: Garden }

type Page = { design: Design; opening?: never; children?: never } | { design: "passage"; opening: Opening; children: ReactNode }

export function Landing({ design, opening, children }: Page) {
  const Story = pages[design]
  return <Edition design={design} opening={opening} key={opening ?? design}>
    <a className="skip" href="#start">Skip to content</a>
    <Navigation />
    <main id="start" tabIndex={-1}>
      {opening ? <Passage>{children}</Passage> : <Story />}
      <Start />
    </main>
    <footer className="edition-end">
      <a href="https://teamofsilicons.com"><Mark h={12} /> Team of Silicons</a>
      <nav aria-label="Resources">
        <a href="/plugins">Marketplace</a>
        <a href="/power-users#create">Create a plugin</a>
        <a href="/docs">Docs</a>
        <a href={repository}>GitHub <ArrowUpRight aria-hidden size={14} /></a>
      </nav>
      <a href="#get-started">Get started</a>
    </footer>
  </Edition>
}
