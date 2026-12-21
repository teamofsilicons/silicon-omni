"use client"

import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { ArrowUpRight, ArrowDownRight, GithubLogo } from "@phosphor-icons/react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { MobileMenu } from "./components/MobileMenu"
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
    <Mark h={15} ramp />
    <span>Silicon <span>Omni</span></span>
  </Link>
}

export function Chrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const overview = pathname === "/" || pathname.startsWith("/preview/")
  if (overview) return <>{children}</>

  const pages = links.map(([href, label]) => (
    <Link key={href} href={href} aria-current={
      pathname === href || (href !== "/" && pathname.startsWith(href + "/")) ? "page" : undefined
    }>{label}</Link>
  ))
  const github = <a href={repo}><GithubLogo aria-hidden weight="fill" size={19} />GitHub</a>

  return (
    <>
      <a className="skip" href="#start">Skip to content</a>
      <header className="omni-bar">
        <div className="omni-wrap">
          <Wordmark />
          <nav aria-label="Primary">{pages}</nav>
          <div className="omni-actions">
            {github}
            <ButtonLink href="/#get-started" size="sm">Get started <ArrowDownRight aria-hidden size={15} /></ButtonLink>
            <MobileMenu key={pathname}>{pages}{github}</MobileMenu>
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
