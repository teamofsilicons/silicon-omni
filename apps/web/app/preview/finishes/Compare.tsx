"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowRight, SquaresFour } from "@phosphor-icons/react"
import { Mark } from "../../mark"
import { dialGallery, dialPath } from "../../landing/dials"
import { finishes, finishPath } from "../../landing/finishes"
import { FinishDial } from "../../landing/finishes/FinishDial"
import { initial, storyFor } from "../../landing/readings/stories"
import { Step } from "../../landing/readings/Controls"
import "../../landing/openings/zoom.css"
import "./compare.css"

const { counts } = storyFor("dial")
export function Compare() {
  const [value, change] = useState(initial.dial)
  const [query, setQuery] = useState("")
  const control = { counts, value, change }
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const level = counts.indexOf(Number(params.get("words")))
    if (level >= 0) change(level)
    params.delete("words")
    params.delete("finish")
    setQuery(params.size ? "?" + params : "")
  }, [])
  const choice = new URLSearchParams(query)
  if (value !== initial.dial) choice.set("words", String(counts[value]))
  return <main className="edition finishes" data-motion={new URLSearchParams(query).get("motion") === "off" ? "off" : "on"}>
    <header>
      <Link className="edition-logo" href="/"><Mark h={12} />Silicon Omni</Link>
      <nav aria-label="Other dials">
        <Link href={dialPath("studio")+query}>Original Studio</Link>
        <Link href={dialGallery+query}><SquaresFour size={16} aria-hidden /><span>All dials</span></Link>
      </nav>
    </header>
    <section>
      <h1>Five finishes for Studio.</h1>
      <p>Turn one dial to move all five. Choose a finish to see it on the page.</p>
      <ul>
        {finishes.map(({id,name}) => <li key={id}>
          <FinishDial finish={id} control={control} sample />
          <Link href={finishPath(id,choice.toString())}>{name}<ArrowRight size={17} aria-hidden /></Link>
        </li>)}
      </ul>
      <div className="zoom-control shared-steps">
        <Step {...control} by={-1} /><output>{counts[value]} words</output><Step {...control} by={1} />
      </div>
    </section>
  </main>
}
