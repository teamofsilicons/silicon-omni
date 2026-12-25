"use client"

import { useEffect } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowRight, SquaresFour } from "@phosphor-icons/react"
import { ideaPath, ideas } from "./ideas"
import "../../landing/illustrations/scene-picker.css"
import "./ideas.css"

export function IdeaBar({ id }: { id: string }) {
  const router = useRouter()
  const index = ideas.findIndex(idea => idea.id === id)
  const previous = ideas[(index + ideas.length - 1) % ideas.length]
  const next = ideas[(index + 1) % ideas.length]
  useEffect(() => {
    function move(e: KeyboardEvent) {
      if (e.repeat || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || document.querySelector("dialog[open]")) return
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") router.push(ideaPath(e.key === "ArrowLeft" ? previous.id : next.id), { scroll: false })
    }
    window.addEventListener("keydown", move)
    return () => window.removeEventListener("keydown", move)
  }, [router, previous, next])
  return <div className="sample-tools">
    <nav className="scene-controls idea-controls" aria-label="Hero ideas">
      <Link href={"/preview/ideas#" + id} aria-label="All ideas" title="All ideas"><SquaresFour size={18} aria-hidden /></Link>
      <Link href={ideaPath(previous.id)} scroll={false} aria-label={"Previous idea, " + previous.name} title={previous.name}><ArrowLeft size={17} aria-hidden /></Link>
      <span aria-live="polite"><b>{ideas[index].name}</b> {index + 1} / {ideas.length}</span>
      <Link href={ideaPath(next.id)} scroll={false} aria-label={"Next idea, " + next.name} title={next.name}><ArrowRight size={17} aria-hidden /></Link>
    </nav>
  </div>
}
