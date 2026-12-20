"use client"

import Link from "next/link"
import { SquaresFour } from "@phosphor-icons/react"
import { createContext } from "react"
import { finishGallery, finishes, type Finish } from "./index"
import "./swatches.css"

export const Surface = createContext<{ finish: Finish; report: (words: number) => void } | null>(null)

export function Swatches({ current, change, search, words }: {
  current: Finish; change: (id: Finish) => void; search: string; words?: number
}) {
  const params = new URLSearchParams(search)
  params.delete("finish")
  if (words) params.set("words", String(words))
  return <nav className="finish-choices" aria-label="Studio finishes">
    <Link aria-label="Compare five finishes" title="Compare five finishes" href={finishGallery + (params.size ? "?" + params : "")}>
      <SquaresFour aria-hidden size={17} />
    </Link>
    {finishes.map(({ id, name }) => <button type="button" key={id} title={name} aria-label={name}
      aria-pressed={id === current} onClick={() => change(id)}>
      <i aria-hidden className={"sample-" + id} /><span>{name}</span>
    </button>)}
  </nav>
}
