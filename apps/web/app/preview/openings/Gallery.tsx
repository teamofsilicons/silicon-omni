"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { ArrowRight, BookOpen, Flower, Images, Stack, TextT } from "@phosphor-icons/react"
import { Mark } from "../../mark"
import { readings, readingGallery, readingPath } from "../../landing/readings"
import { galleryPath, openingNumber, openingPath, openings } from "../../landing/openings"
import { heroes, heroGallery, heroPath } from "../../landing/heroes"
import { previewURL, readSettings } from "../../landing/designs"

export function Gallery({ section = "openings" }: { section?: "openings" | "heroes" | "readings" }) {
  const reading = section === "readings"
  const hero = section === "heroes"
  const samples = hero ? heroes.map(item => ({ ...item, path: heroPath(item.id) }))
    : reading ? readings.map(item => ({ ...item, path: readingPath(item.id) }))
    : openings.map(item => ({ ...item, path: openingPath(item.id) }))
  const [query, setQuery] = useState("")
  useEffect(() => {
    const settings = readSettings(new URLSearchParams(location.search))
    setQuery(previewURL(new URL(location.origin), "passage", settings).search)
  }, [])

  return <main className="opening-gallery" data-gallery={section}>
    <header>
      <Link href={"/" + query}><Mark h={12} />Silicon Omni</Link>
      <nav aria-label="More previews">
        <Link className="gallery-other" href={(hero || reading ? galleryPath : heroGallery) + query}>{hero || reading ? <TextT aria-hidden size={17} /> : <Images aria-hidden size={17} />}{hero || reading ? "Openings" : "Heroes"}</Link>
        <Link href={"/preview/passage" + query}><BookOpen aria-hidden size={17} /> Passage</Link>
        {reading ? <Link href={heroGallery + query}><Images aria-hidden size={17} /> Heroes</Link>
          : hero ? <Link href={"/preview/garden" + query}><Flower aria-hidden size={17} /> Garden</Link>
          : <Link href={readingGallery + query}><TextT aria-hidden size={17} /> Zoom styles</Link>}
      </nav>
    </header>
    <div className="gallery-intro">
      <h1>{reading ? "Omni in a few words." : hero ? "Ten heroes for Omni." : "Ten ways to begin."}</h1>
      <p>{reading ? "Choose a version. Drag to change the length, or tap a picture to try an example." : hero ? <>Choose a hero. Use <kbd><Stack aria-hidden /> Pair</kbd> to add an opening.</> : "Choose an opening to try it."}
        <span> Compare with <kbd>←</kbd> <kbd>→</kbd> and hide the controls with <kbd>Shift + H</kbd>.</span>
      </p>
    </div>
    <ol>
      {samples.map(({ id, name, action, path }, i) => <li key={id}>
        <Link className="opening-preview" prefetch={false} href={path + query}>
          <img width={900} height={480} src={"/" + section + "/" + id + ".webp"} alt="" loading={i < 4 ? "eager" : "lazy"} />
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
