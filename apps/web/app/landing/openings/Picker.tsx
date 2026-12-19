"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@teamofsilicons/silicon-ui/popover"
import { ArrowLeft, ArrowRight, BookOpen, CaretUpDown, Clock, EnvelopeSimple, Flower, FlowerLotus, GitBranch, MoonStars, Path, PencilLine, SquaresFour, TextColumns, TextT, VinylRecord } from "@phosphor-icons/react"
import { adjacentOpening, galleryPath, openingNumber, openingPath, openings, type Opening } from "./index"
import "./picker.css"

const symbols = {
  bloom: FlowerLotus, letter: EnvelopeSimple, verse: MoonStars, compose: PencilLine, hours: Clock,
  margins: TextColumns, fork: GitBranch, reel: VinylRecord, thread: Path, zoom: TextT,
}

type Selection = { selected: Opening; search: string }

// Keep comparison available when Shift + H hides the controls.
export function OpeningKeys({ selected, search, hidden }: Selection & { hidden: boolean }) {
  const router = useRouter()
  useEffect(() => {
    function move(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], #sample-settings')) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable ||
        e.target.closest('input, textarea, select, [role=slider], [role=listbox], [role=tablist]'))) return
      e.preventDefault()
      const target = adjacentOpening(selected, e.key === "ArrowLeft" ? -1 : 1)
      const hide = hidden ? (search ? "&" : "?") + "controls=off" : ""
      router.push(openingPath(target.id) + search + hide)
    }
    window.addEventListener("keydown", move)
    return () => window.removeEventListener("keydown", move)
  }, [router, selected, search, hidden])
  return null
}

export function Picker({ selected, search }: Selection) {
  const [open, show] = useState(false)
  const index = openings.findIndex(item => item.id === selected)
  const previous = adjacentOpening(selected, -1)
  const next = adjacentOpening(selected, 1)
  const href = (id: Opening) => openingPath(id) + search
  return <nav className="opening-picker" aria-label="Opening styles">
    <Link className="opening-overview" aria-label="View all ten openings" title="View all ten openings" href={galleryPath + search}>
      <SquaresFour aria-hidden size={17} />
    </Link>
    <Link href={href(previous.id)} aria-label={"Previous opening, " + previous.name} title={previous.name + " (←)"} aria-keyshortcuts="ArrowLeft">
      <ArrowLeft aria-hidden size={16} />
    </Link>
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger className="opening-switch" title="See all ten openings" aria-label={openingNumber(index) + " / 10 " + openings[index].name + ", choose opening"}>
        <span>{openingNumber(index)} / 10</span> {openings[index].name} <CaretUpDown aria-hidden size={14} />
      </PopoverTrigger>
      <PopoverContent className="opening-list" aria-label="Choose an opening" side="top" align="center" sideOffset={12}>
        <div className="picker-title">
          <Link href={galleryPath + search}><SquaresFour aria-hidden size={16} /> View all ten</Link>
          <span>Use ← → to compare</span>
        </div>
        <div className="picker-options">
          {openings.map(({ id, name, action }, i) => {
            const Symbol = symbols[id]
            return <Link key={id} href={href(id)} onClick={() => show(false)} aria-current={id === selected ? "page" : undefined} prefetch={false}>
              <Symbol aria-hidden size={21} /><span>{name}<small>{action}</small></span>
              <span>{openingNumber(i)}</span>
            </Link>
          })}
        </div>
        <div className="picker-originals">
          <Link href={"/preview/passage" + search}><BookOpen aria-hidden /> Original Passage</Link>
          <Link href={"/preview/garden" + search}><Flower aria-hidden /> Garden</Link>
        </div>
      </PopoverContent>
    </Popover>
    <Link href={href(next.id)} aria-label={"Next opening, " + next.name} title={next.name + " (→)"} aria-keyshortcuts="ArrowRight">
      <ArrowRight aria-hidden size={16} />
    </Link>
  </nav>
}
