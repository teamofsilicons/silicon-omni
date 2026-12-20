import type { ReactNode } from "react"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Mark } from "../mark"
import { repository } from "./product"
import { Navigation } from "./Edition"
import { Start } from "./Start"

export function PageContent({ children, footer = true }: { children: ReactNode; footer?: boolean }) {
  return <>
    <a className="skip" href="#start">Skip to content</a>
    <Navigation />
    <main id="start" tabIndex={-1}>
      {children}
      <Start />
    </main>
    {footer && <footer className="edition-end">
      <a href="https://teamofsilicons.com"><Mark h={12} /> Team of Silicons</a>
      <nav aria-label="Resources">
        <a href="/plugins">Marketplace</a>
        <a href="/power-users#create">Create a plugin</a>
        <a href="/docs">Docs</a>
        <a href={repository}>GitHub <ArrowUpRight aria-hidden size={14} /></a>
      </nav>
      <a href="#get-started">Get started</a>
    </footer>}
  </>
}
