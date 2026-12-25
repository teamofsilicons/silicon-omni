"use client"

import { useEffect, useState } from "react"
import { CaretDown } from "@phosphor-icons/react"

export type Part = { name: string; title: string; chapters: readonly (readonly [string, string])[] }

export function Contents({ parts }: { parts: readonly Part[] }) {
  const ids = parts.flatMap(part => part.chapters.map(([id]) => id))
  const [at, setAt] = useState(-1)
  // Undefined until the script runs, so the list is simply there without it.
  const [open, setOpen] = useState<boolean>()
  useEffect(() => {
    setOpen(false)
    let frame = 0
    function find() {
      frame = 0
      const line = window.innerHeight * .3
      setAt(ids.findLastIndex(id => document.getElementById(id)!.getBoundingClientRect().top < line))
    }
    const schedule = () => { frame ||= requestAnimationFrame(find) }
    find()
    window.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", schedule)
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", schedule); window.removeEventListener("resize", schedule) }
  }, [])
  const here = parts.flatMap(part => part.chapters)[at]?.[1]
  return <nav className="contents" aria-label="Handbook contents" data-open={open}>
    <button type="button" aria-expanded={open ?? true} onClick={() => setOpen(!open)}><span>{here ?? "Contents"}</span><CaretDown aria-hidden size={16} /></button>
    <ol>{parts.map(({ name, title, chapters }) => <li key={name}>
      <span>{title}</span>
      <ol>{chapters.map(([id, label]) => <li key={id}>
        <a href={"#" + id} aria-current={ids[at] === id ? "location" : undefined} data-read={ids.indexOf(id) < at || undefined} onClick={() => setOpen(false)}>{label}</a>
      </li>)}</ol>
    </li>)}</ol>
  </nav>
}
