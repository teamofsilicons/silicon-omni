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

// Only the selected story and its artwork are put into the document.
const pages = { passage: Passage, postcards: Postcards, atlas: Atlas, score: Score, garden: Garden }

export function Landing({ design }: { design: Design }) {
  const Story = pages[design]
  return <Edition design={design} key={design}>
    <a className="skip" href="#start">Skip to content</a>
    <Navigation />
    <main id="start" tabIndex={-1}>
      <Story />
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
