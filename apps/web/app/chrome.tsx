"use client"

import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { ArrowUpRight, ArrowDownRight, List, X, GithubLogo } from "@phosphor-icons/react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useRef } from "react"
import { Mark } from "./mark"

const links = [
  ["/", "Overview"],
  ["/power-users", "Power users"],
  ["/plugins", "Plugins"],
  ["/routing", "Routing"],
  ["/docs", "Docs"],
]
const repo = "https://github.com/teamofsilicons/silicon-omni"

function Wordmark() {
  return <Link className="omni-wordmark" href="/" aria-label="Silicon Omni home">
    <Mark h={15} />
    <span>Silicon <span>Omni</span></span>
  </Link>
}

export function Chrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const overview = pathname === "/" || pathname.startsWith("/preview/")
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => { menu.current?.removeAttribute("open") }, [pathname])

  const pages = links.map(([href, label]) => (
    <Link key={href} href={href} aria-current={
      pathname === href || (href !== "/" && pathname.startsWith(href + "/")) ? "page" : undefined
    }>{label}</Link>
  ))
  const github = <a href={repo}><GithubLogo aria-hidden weight="fill" size={19} />GitHub</a>

  return (
    <>
      <a className="skip" href="#start">Skip to content</a>
      <header className={overview ? "omni-bar review-header" : "omni-bar"}>
        <div className="omni-wrap">
          <Wordmark />
          <nav aria-label="Primary">{pages}</nav>
          <div className="omni-actions">
            {github}
            <ButtonLink href={overview ? "#get-started" : "/#get-started"} size="sm">Get started <ArrowDownRight aria-hidden size={15} /></ButtonLink>
            <details ref={menu} onKeyDown={(event) => {
              if (event.key === "Escape") {
                menu.current?.removeAttribute("open")
                menu.current?.querySelector("summary")?.focus()
              }
            }} onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
            }}>
              <summary aria-label="Navigation menu"><List size={23} /><X size={23} /></summary>
              <nav aria-label="Mobile" onClick={() => menu.current?.removeAttribute("open")}>
                {pages}
                {github}
              </nav>
            </details>
          </div>
        </div>
      </header>
      <main id="start">{children}</main>
      <footer className="omni-footer">
        <div className="omni-wrap">
          <Wordmark />
          <div><strong>Explore</strong>{pages}</div>
          <div>
            <strong>Build</strong>
            <Link href="/power-users#fallback">Configure fallbacks</Link>
            <Link href="/power-users#create">Create your plugin</Link>
            <a href={repo + "/tree/main/sdk/ts"}>TypeScript SDK</a>
            {github}
          </div>
          <div>
            <strong>Resources</strong>
            <a href="/categories.json">categories.json</a>
            <a href="/registry.json">registry.json</a>
            <a href="/health">Health</a>
            <a href="https://teamofsilicons.com">Team of Silicons <ArrowUpRight aria-hidden size={13} /></a>
          </div>
        </div>
      </footer>
    </>
  )
}
