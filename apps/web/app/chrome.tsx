"use client"

import { List, X } from "@phosphor-icons/react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect, useState } from "react"
import { Mark } from "./mark"

const HERE = [
  { href: "/", label: "Overview" },
  { href: "/routing", label: "Routing & Categories" },
  { href: "/plugins", label: "Plugins" },
  { href: "/docs", label: "Docs" },
]

const AWAY = [
  { href: "/categories.json", label: "categories.json" },
  { href: "https://github.com/teamofsilicons/silicon-omni", label: "GitHub", external: true },
]

export function Chrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    setOpen(false)
  }, [pathname])

  const isHere = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`)

  return (
    <>
      <a className="skip" href="#start">
        Skip to content
      </a>

      <header className="topbar">
        <Link className="brand" href="/">
          <Mark h={14} ramp />
          <span>silicon omni</span>
          <span className="brand-version">v2 · acp</span>
        </Link>

        <nav className="nav" aria-label="Primary">
          <div className="strip">
            {HERE.map((place) => (
              <Link
                key={place.href}
                href={place.href}
                {...(isHere(place.href)
                  ? { "data-here": "", "aria-current": "page" as const }
                  : {})}
              >
                {place.label}
              </Link>
            ))}
          </div>
          <span className="strip-seam" aria-hidden />
          {AWAY.map((place) => (
            <a
              key={place.href}
              className="away"
              href={place.href}
              {...(place.external ? { target: "_blank", rel: "noreferrer" } : {})}
            >
              {place.label}
            </a>
          ))}
        </nav>

        <button
          type="button"
          className="burger"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls="pocket"
          aria-label={open ? "Close menu" : "Open menu"}
        >
          {open ? <X size={16} weight="bold" /> : <List size={16} weight="bold" />}
        </button>
      </header>

      <div id="pocket" className={`pocket${open ? " open" : ""}`} hidden={!open}>
        {HERE.map((place) => (
          <Link
            key={place.href}
            href={place.href}
            {...(isHere(place.href)
              ? { "data-here": "", "aria-current": "page" as const }
              : {})}
          >
            {place.label}
          </Link>
        ))}
        <span className="pocket-seam" aria-hidden />
        {AWAY.map((place) => (
          <a
            key={place.href}
            href={place.href}
            {...(place.external ? { target: "_blank", rel: "noreferrer" } : {})}
          >
            {place.label}
          </a>
        ))}
      </div>

      <main id="start">{children}</main>

      <footer className="end">
        <div className="row">
          <span>silicon omni</span>
          <Link href="/routing">routing workbench</Link>
          <Link href="/plugins">plugin store</Link>
          <Link href="/docs">documentation</Link>
          <a href="/categories.json">categories.json</a>
          <a href="/registry.json">registry.json</a>
          <a href="/health">health</a>
          <a
            href="https://github.com/teamofsilicons/silicon-omni"
            target="_blank"
            rel="noreferrer"
          >
            github
          </a>
          <a href="https://teamofsilicons.com" target="_blank" rel="noreferrer">
            team of silicons
          </a>
        </div>
      </footer>
    </>
  )
}
