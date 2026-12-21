"use client"

import { useEffect, useRef } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, ArrowCounterClockwise, SquaresFour } from "@phosphor-icons/react"
import { SceneDownload } from "./SceneDownload"
import { sceneGallery, scenePath, scenes, sceneSelection, type SceneId } from "./scenes"
import "./scene-picker.css"

type Props = { scene: SceneId; search: string }

export function SceneKeys({ scene, search, hidden }: Props & { hidden: boolean }) {
  const router = useRouter()
  useEffect(() => {
    function move(e: KeyboardEvent) {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      if (e.defaultPrevented || e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], #sample-settings, details[open] nav')) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable ||
        e.target.closest('input, textarea, select, [role=slider], [role=listbox], [role=tablist], [role=radiogroup]'))) return
      e.preventDefault()
      const { previous, next } = sceneSelection(scene)
      const target = e.key === "ArrowLeft" ? previous : next
      const query = hidden ? search + (search ? "&" : "?") + "controls=off" : search
      router.push(scenePath(target.id, query), { scroll: false })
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
  const { index, name, previous, next } = sceneSelection(scene)
  return <nav className="scene-controls" aria-label="Silicon artwork">
    <Link href={sceneGallery} aria-label="Compare all five" title="Compare all five"><SquaresFour size={18} aria-hidden /></Link>
    <Link href={scenePath(previous.id, search)} scroll={false} title={previous.name} aria-label={"Previous artwork, " + previous.name} aria-keyshortcuts="ArrowLeft">
      <ArrowLeft size={17} aria-hidden />
    </Link>
    <span aria-live="polite"><b>{name}</b> {index + 1} / {scenes.length}</span>
    <Link href={scenePath(next.id, search)} scroll={false} title={next.name} aria-label={"Next artwork, " + next.name} aria-keyshortcuts="ArrowRight">
      <ArrowRight size={17} aria-hidden />
    </Link>
    {motion && <Replay />}
    <SceneDownload scene={scene} />
  </nav>
}
