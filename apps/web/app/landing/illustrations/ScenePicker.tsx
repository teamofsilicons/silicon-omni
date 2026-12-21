"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, ArrowsLeftRight, ArrowCounterClockwise, SquaresFour } from "@phosphor-icons/react"
import { SceneDownload } from "./SceneDownload"
import { sceneLinks, type SceneId } from "./scenes"
import "./scene-picker.css"

type Props = { scene: SceneId; search: string }

export function SceneKeys({ scene, search, hidden }: Props & { hidden: boolean }) {
  const router = useRouter()
  useEffect(() => {
    function move(e: KeyboardEvent) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "o") return
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], #sample-settings, details[open] nav')) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable ||
        e.target.closest('input, textarea, select, [role=slider], [role=listbox], [role=tablist], [role=radiogroup]'))) return
      const links = sceneLinks(scene, search, hidden)
      const url = e.key === "o" ? links.compare : e.key === "ArrowLeft" ? links.previous : links.next
      if (!url) return
      e.preventDefault()
      router.push(url, { scroll: false })
    }
    window.addEventListener("keydown", move)
    return () => window.removeEventListener("keydown", move)
  }, [router, scene, search, hidden])
  return null
}

// Replay by moving through the real scroll transition. Yield immediately to
// the reader on any input and stop on navigation or a motion change.
function Replay() {
  const stop = useRef<() => void>(() => {})
  useEffect(() => () => stop.current(), [])
  function replay() {
    stop.current()
    const track = document.querySelector<HTMLElement>(".duet-track")!
    const start = Math.max(0, window.scrollY + track.getBoundingClientRect().top)
    const end = document.documentElement.scrollHeight - window.innerHeight
    const controller = new AbortController()
    const began = performance.now()
    let frame = 0
    const cancel = () => {
      cancelAnimationFrame(frame)
      controller.abort()
    }
    stop.current = cancel
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      window.addEventListener(event, cancel, { once: true, passive: true, signal: controller.signal })
    }
    function tick(now: number) {
      const t = Math.max(0, Math.min(1, (now - began) / 2600))
      window.scrollTo(0, start + (end - start) * t)
      if (t < 1) frame = requestAnimationFrame(tick)
      else cancel()
    }
    frame = requestAnimationFrame(tick)
  }
  return <button type="button" onClick={replay} aria-label="Replay reveal" title="Replay reveal">
    <ArrowCounterClockwise size={18} aria-hidden />
  </button>
}

export function ScenePicker({ scene, search, motion }: Props & { motion: boolean }) {
  const links = sceneLinks(scene, search)
  const { index, name, previous, next, count, gallery } = links.selection
  const comparison = links.original ? "Return to " + name : "Compare with original Prism"
  return <nav className="scene-controls" aria-label="Silicon artwork">
    <Link href={gallery} aria-label="Compare all five" title="Compare all five"><SquaresFour size={18} aria-hidden /></Link>
    <Link href={links.previous} scroll={false} title={previous.name} aria-label={"Previous artwork, " + previous.name} aria-keyshortcuts="ArrowLeft">
      <ArrowLeft size={17} aria-hidden />
    </Link>
    {links.compare
      ? <Link className="scene-toggle" href={links.compare} scroll={false} aria-keyshortcuts="O"
          aria-label={comparison} title={comparison + " (O)"} data-original={links.original || undefined}>
          <ArrowsLeftRight size={15} aria-hidden /><b>{links.original ? "Original" : name}</b> {index + 1} / {count}
        </Link>
      : <span aria-live="polite"><b>{name}</b> {index + 1} / {count}</span>}
    <Link href={links.next} scroll={false} title={next.name} aria-label={"Next artwork, " + next.name} aria-keyshortcuts="ArrowRight">
      <ArrowRight size={17} aria-hidden />
    </Link>
    {motion && <Replay />}
    <SceneDownload scene={scene} />
  </nav>
}
