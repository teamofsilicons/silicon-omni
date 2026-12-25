"use client"

import { useEffect } from "react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, SquaresFour } from "@phosphor-icons/react"
import { versionPath, versions } from "./versions"

export function VersionBar() {
  const router = useRouter()
  const path = usePathname()
  const at = versions.findIndex(({ id }) => path.endsWith("/" + id))
  const step = (by: number) => versionPath(versions[(at + by + versions.length) % versions.length].id) + "#site"
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.target !== document.body || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === "ArrowLeft") router.push(step(-1))
      if (e.key === "ArrowRight") router.push(step(1))
    }
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  })
  // The hero grows once its motion starts, so hold the version in place until the visitor takes over.
  useEffect(() => {
    if (location.hash !== "#site") return
    const hold = new ResizeObserver(() => document.getElementById("site")?.scrollIntoView({ behavior: "instant" }))
    hold.observe(document.body)
    const release = () => hold.disconnect()
    const inputs = ["wheel", "touchmove", "pointerdown", "keydown"]
    for (const type of inputs) window.addEventListener(type, release, { passive: true })
    const timer = setTimeout(release, 4000)
    return () => {
      release()
      clearTimeout(timer)
      for (const type of inputs) window.removeEventListener(type, release)
    }
  }, [path])
  return <nav className="sample-tools version-bar" aria-label="Versions">
    <Link prefetch={false} href={step(-1)} aria-label="Previous version" title="Previous (←)"><ArrowLeft aria-hidden size={16} /></Link>
    <span><b>{at + 1}</b> {versions[at]?.name}</span>
    <Link prefetch={false} href={step(1)} aria-label="Next version" title="Next (→)"><ArrowRight aria-hidden size={16} /></Link>
    <Link prefetch={false} href="/preview/sites" aria-label="All versions" title="All versions"><SquaresFour aria-hidden size={16} /></Link>
  </nav>
}
