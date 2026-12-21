"use client"

import { createContext, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react"
import Link from "next/link"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { GitHubMark } from "./GitHubMark"
import { MobileMenu } from "../components/MobileMenu"
import { Mark } from "../mark"
import type { Design, Settings } from "./designs"
import { repository } from "./product"
import { AskPlacement, AskAction } from "./dials/AskAction"

const links = [
  ["/plugins", "Marketplace"], ["/power-users", "Power users"], ["/routing", "Routing"], ["/docs", "Docs"],
]
const Motion = createContext(false)
export const useMotion = () => useContext(Motion)

function LinkGroup({ children }: { children: ReactNode }) {
  // Keep one moving highlight without changing native link focus or gap clicks.
  return <div className="edition-group" onPointerOver={event => {
    if (event.pointerType === "touch") return
    const item = (event.target as Element).closest("a")
    if (!item) return
    const group = event.currentTarget
    group.toggleAttribute("data-glide", group.hasAttribute("data-lit"))
    group.style.setProperty("--left", item.offsetLeft + "px")
    group.style.setProperty("--width", item.offsetWidth + "px")
    group.setAttribute("data-lit", "")
  }} onPointerLeave={event => event.currentTarget.removeAttribute("data-lit")}>
    {children}
  </div>
}

export function Navigation() {
  const inHeader = useContext(AskPlacement) === "header"
  const menu = links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)
  const github = <a href={repository} className="edition-repo" aria-label="Silicon Omni on GitHub" title="GitHub"><GitHubMark /></a>
  return <header className="edition-top">
    <a href="#start" className="edition-logo" aria-label="Silicon Omni home"><Mark h={12} ramp />Silicon Omni</a>
    <nav className="edition-mid" aria-label="Primary"><LinkGroup>{menu}</LinkGroup><LinkGroup>{github}</LinkGroup></nav>
    <div className="edition-actions">
      <ButtonLink href="#get-started" size="sm">Get started</ButtonLink>
      <MobileMenu>{menu}{inHeader ? <a href="#get-started">Get started</a> : <a href="#for-agents">For agents</a>}{github}</MobileMenu>
      {inHeader ? <AskAction /> : <ButtonLink href="#for-agents" size="sm" variant="secondary">For agents</ButtonLink>}
    </div>
  </header>
}

export function useReducedMotion() {
  const [reduce, setReduce] = useState<boolean>()
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduce(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  return reduce
}

type Props = { design: Design; settings: Settings; children: ReactNode; preview?: boolean }

export function Edition({ design, settings, children, preview = false }: Props) {
  const { type, art, space, motion } = settings
  const style = { "--text-scale": type / 100, "--picture-scale": art / 100, "--spacing": space / 100 } as CSSProperties
  return <div className="edition" data-home={!preview || undefined} data-design={design} data-motion={motion ? "on" : "off"} style={style}>
    <Motion.Provider value={motion}>{children}</Motion.Provider>
  </div>
}

export function HomeEdition({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion()
  const settings = { art: 120, type: 100, space: 100, motion: reduce === false }
  return <Edition design="passage" settings={settings}>
    <AskPlacement.Provider value="header">{children}</AskPlacement.Provider>
  </Edition>
}
