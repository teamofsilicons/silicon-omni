"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowRight, BookOpen, Flower } from "@phosphor-icons/react"
import { Mark } from "../../mark"
import { openingNumber, openingPath, openings } from "../../landing/openings"
import { previewURL, readSettings } from "../../landing/designs"

export function Gallery() {
  const [query, setQuery] = useState("")
  useEffect(() => {
    const settings = readSettings(new URLSearchParams(location.search))
    setQuery(previewURL(new URL(location.origin), "passage", settings).search)
  }, [])

  return <main className="opening-gallery">
    <header>
      <Link href={"/" + query}><Mark h={12} />Silicon Omni</Link>
      <nav aria-label="Original designs">
        <Link href={"/preview/passage" + query}><BookOpen aria-hidden size={17} /> Passage</Link>
        <Link href={"/preview/garden" + query}><Flower aria-hidden size={17} /> Garden</Link>
      </nav>
    </header>
    <div className="gallery-intro">
      <h1>Ten ways to begin.</h1>
      <p>Choose an opening to try it.<span> Compare with <kbd>←</kbd> <kbd>→</kbd> and hide the controls with <kbd>Shift + H</kbd>.</span></p>
    </div>
    <ol>
      {openings.map(({ id, name, action }, i) => <li key={id}>
        <Link className="opening-preview" prefetch={false} href={openingPath(id) + query}>
          <img width={900} height={480} src={"/openings/" + id + ".webp"} alt="" loading={i < 4 ? "eager" : "lazy"} />
          <div>
            <span>{openingNumber(i)}</span>
            <h2>{name}</h2>
            <span>{action}</span>
            <ArrowRight aria-hidden size={17} />
          </div>
        </Link>
      </li>)}
    </ol>
  </main>
}
