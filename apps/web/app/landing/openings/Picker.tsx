"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useLayoutEffect, useState } from "react"
import { Popover, PopoverContent, PopoverTrigger } from "@teamofsilicons/silicon-ui/popover"
import {
  Spiral, Heart, Tree, Palette, Bug, Microscope, Yarn, Checkerboard, Waves, Intersect,
  Fish, Bird, Butterfly, Drop, Wind, WaveSine, DotsThree, Feather, Leaf, Diamond, ArrowClockwise,
  FishSimple, PawPrint, Hexagon, StarFour,
  ArrowLeft, ArrowRight, ArrowUp, ArrowDown, BookOpen, CaretUpDown, Clock, EnvelopeSimple, Flower, FlowerLotus,
  GitBranch, MoonStars, Path, PencilLine, SquaresFour, TextColumns, TextT, VinylRecord, Balloon, House, Train,
  Plugs, Robot, FlowerTulip, Waveform, PaperPlaneTilt, ListNumbers, Wallet, Images, Stack, SunHorizon, CircleDashed, Aperture, Radio, CircleNotch, Sliders, Article, MagnifyingGlass, Gauge, Pulse, Chats,
} from "@phosphor-icons/react"
import { finishes, finishGallery, type Finish } from "../finishes"
import { dialGallery } from "../dials"
import { readingGallery } from "../readings"
import { printSetFor } from "../illustrations"
import { galleryPath, openingNumber, openings } from "./index"
import { collection, heroGallery, heroPath, type Intro, type Selection } from "../heroes"
import "./picker.css"

const symbols = {
  "flying-fish": FishSimple, "silk-panther": PawPrint, "leafy-dragon": Leaf, glasswing: Butterfly, "mosaic-turtle": Hexagon,
  "sugar-glider": Wind, "silk-betta": WaveSine, quetzal: Feather, nautilus: Spiral, "star-whale": StarFour,
  "pilot-fish": Fish, "silk-swifts": Bird, wingbeat: Butterfly, "jelly-bells": Drop, "flying-loom": Wind,
  cuttlefish: WaveSine, "lens-diver": DotsThree, bower: Feather, "flying-dragon": Leaf, encounter: Diamond,
  "hermit-crab": Spiral, "mechanical-heart": Heart, "grafted-tree": Tree, chameleon: Palette, "firefly-lantern": Bug,
  microscope: Microscope, weaver: Yarn, chessboard: Checkerboard, "mechanical-diver": Waves, "shared-shadow": Intersect,
  studio: Radio, halo: CircleDashed, sunrise: SunHorizon, drum: Sliders, iris: Aperture, pocket: CircleNotch,
  inline: Article, lens: MagnifyingGlass, dial: Gauge, current: Pulse, ask: Chats,
  bloom: FlowerLotus, letter: EnvelopeSimple, verse: MoonStars, compose: PencilLine, hours: Clock,
  margins: TextColumns, fork: GitBranch, reel: VinylRecord, thread: Path, zoom: TextT,
  kites: Balloon, cabin: House, express: Train, patch: Plugs, portrait: Robot,
  pollen: FlowerTulip, signal: Waveform, airmail: PaperPlaneTilt, index: ListNumbers, wallet: Wallet,
}

type Props = { selected: Selection; search: string }
const atHero = () => {
  const section = document.getElementById("hero")
  return section && section.getBoundingClientRect().top < window.innerHeight * .5
}

// Keep comparison available when Shift + H hides the controls. Place a paired
// preview at the same section the reader was comparing.
export function OpeningKeys({ selected, search, hidden, changeFinish }: Props & { hidden: boolean; changeFinish?: (id: Finish) => void }) {
  const router = useRouter()
  const paired = selected.kind === "hero" && selected.intro
  useLayoutEffect(() => {
    if (!paired) return
    const hero = document.getElementById("hero")!
    const frame = hero.closest<HTMLElement>(".reading-window")!
    const opening = frame.querySelector(".opening, .passage-text")!
    const header = frame.querySelector(".edition-top")!
    const print = hero.querySelector<HTMLElement>(".print-stage")
    // The control bar, type settings and web font can all change the preceding
    // section's height after the browser has already followed a #hero link.
    let aligned = location.hash === "#hero" ||
      (location.hash === "#play" && !!print && !print.closest("[data-scroll]"))
    let target = 0
    const follow = () => {
      const travel = print ? hero.offsetHeight - print.offsetHeight : 0
      target = frame.scrollTop + hero.getBoundingClientRect().top - header.getBoundingClientRect().bottom + travel
      if (aligned) frame.scrollTop = target
    }
    // A previous scroll event can fire between two quick slider updates. Compare
    // it to the last measured destination, before the new layout is observed.
    const scroll = () => { aligned = Math.abs(frame.scrollTop - target) < 2 }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(opening)
    observer.observe(frame)
    if (print) observer.observe(hero)
    frame.addEventListener("scroll", scroll, { passive: true })
    return () => {
      observer.disconnect()
      frame.removeEventListener("scroll", scroll)
    }
  }, [paired])
  useEffect(() => {
    function move(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return
      if (document.querySelector('dialog[open], [role="dialog"][data-state="open"], #sample-settings, details[open] nav')) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable ||
        e.target.closest('input, textarea, select, [role=slider], [role=listbox], [role=tablist], [role=radiogroup]'))) return
      e.preventDefault()
      if (changeFinish) {
        const id = new URLSearchParams(search).get("finish")
        const index = finishes.findIndex(item => item.id === id)
        const step = e.key === "ArrowLeft" ? -1 : 1
        changeFinish(finishes[(index + step + finishes.length) % finishes.length].id)
        return
      }
      const { previous, next } = collection(selected)
      const target = e.key === "ArrowLeft" ? previous : next
      const hide = hidden ? (search ? "&" : "?") + "controls=off" : ""
      const hash = selected.kind === "hero" && selected.intro && atHero() ? "#hero" : ""
      router.push(target.path + search + hide + hash)
    }
    window.addEventListener("keydown", move)
    return () => window.removeEventListener("keydown", move)
  }, [router, selected, search, hidden, changeFinish])
  return null
}

function Pair({ selected, search }: { selected: Extract<Selection, { kind: "hero" }>; search: string }) {
  const [open, show] = useState(false)
  const id = selected.intro
  const name = id === "passage" ? "Passage" : openings.find(item => item.id === id)?.name
  function link(intro: Intro | undefined, label: string) {
    const Symbol = intro === "passage" ? BookOpen : intro ? symbols[intro] : Images
    return <Link key={label} href={heroPath(selected.id, intro) + search} onClick={() => show(false)}
      aria-current={intro === id ? "page" : undefined} prefetch={false}><Symbol aria-hidden size={18} />{label}</Link>
  }
  return <Popover open={open} onOpenChange={show}>
    <PopoverTrigger className="pair-switch" title="Pair with an opening" aria-label={"Pair with an opening" + (name ? ", " + name : "")}>
      <Stack weight={id ? "fill" : "regular"} aria-hidden size={17} /><span>{name || "Pair"}</span>
    </PopoverTrigger>
    <PopoverContent className="opening-list pair-list" aria-label="Pair with an opening" side="top" sideOffset={12} collisionPadding={10}>
      <div className="picker-title">Show before this hero</div>
      <div className="picker-options">
        {link(undefined, "Hero only")}{link("passage", "Passage")}
        {openings.map(({ id, name }) => link(id, name))}
      </div>
      <div className="picker-originals"><Link href={galleryPath + search}><TextT size={16} aria-hidden />Compare openings</Link></div>
    </PopoverContent>
  </Popover>
}

export function Picker({ selected, search }: Props) {
  const [open, show] = useState(false)
  const [lower, setLower] = useState(false)
  const { items, current, index, previous, next, gallery } = collection(selected)
  const isHero = selected.kind === "hero"
  const paired = isHero && selected.intro
  const print = isHero && printSetFor(selected.id)
  const overview = gallery + search + (print && print.anchor !== "top" ? "#" + print.anchor : "")
  const reading = selected.kind === "reading"
  const dial = selected.kind === "dial"
  const label = isHero ? "hero" : reading ? "reading" : dial ? "dial" : "opening"
  const all = dial ? "all six" : reading ? "all five" : "all ten"
  const number = openingNumber(index) + " / " + String(items.length).padStart(2, "0")
  useEffect(() => {
    if (!paired) return
    const frame = document.querySelector(".reading-window")!
    const sync = () => setLower(Boolean(atHero()))
    sync()
    frame.addEventListener("scroll", sync, { passive: true })
    window.addEventListener("resize", sync)
    return () => {
      frame.removeEventListener("scroll", sync)
      window.removeEventListener("resize", sync)
    }
  }, [paired])
  const suffix = search + (paired && lower ? "#hero" : "")
  return <nav className="opening-picker" data-collection={selected.kind} aria-label={isHero ? "Hero styles" : reading ? "Reading styles" : dial ? "Dial styles" : "Opening styles"}>
    <Link className="opening-overview" aria-label={"View " + all + " " + (isHero ? "heroes" : label + "s")}
      title={"View " + all} href={overview}><SquaresFour aria-hidden size={17} /></Link>
    <Link href={previous.path + suffix} aria-label={"Previous " + label + ", " + previous.name} title={previous.name + " (←)"} aria-keyshortcuts="ArrowLeft">
      <ArrowLeft aria-hidden size={16} />
    </Link>
    <Popover open={open} onOpenChange={show}>
      <PopoverTrigger className="opening-switch" title={"See " + all} aria-label={number + " " + current.name + ", choose " + label}>
        <span>{number}</span> {current.name} <CaretUpDown aria-hidden size={14} />
      </PopoverTrigger>
      <PopoverContent className="opening-list" aria-label={isHero ? "Choose a hero" : reading ? "Choose a reading" : dial ? "Choose a dial" : "Choose an opening"} side="top" align="center" sideOffset={12} collisionPadding={10}>
        <div className="picker-title">
          <Link href={overview}><SquaresFour aria-hidden size={16} /> View {all}</Link>
          <span>Use ← → to compare</span>
        </div>
        <div className="picker-options">
          {items.map(({ id, name, action, path }, i) => {
            const Symbol = symbols[id]
            return <Link key={id} href={path + suffix} onClick={() => show(false)} aria-current={id === selected.id ? "page" : undefined} prefetch={false}>
              <Symbol aria-hidden size={21} /><span>{name}<small>{action}</small></span>
              <span>{openingNumber(i)}</span>
            </Link>
          })}
        </div>
        <div className="picker-originals">
          {dial ? <Link href={finishGallery + search}><Radio aria-hidden /> Studio finishes</Link>
            : reading ? <Link href={dialGallery + search}><Gauge aria-hidden /> Six dials</Link>
            : <Link href={"/preview/passage" + search}><BookOpen aria-hidden /> Original Passage</Link>}
          {isHero ? <Link href={"/preview/garden" + search}><Flower aria-hidden /> Garden</Link>
            : reading ? <Link href={galleryPath + search}><TextT aria-hidden /> Openings</Link>
            : <Link href={readingGallery + search}><MagnifyingGlass aria-hidden /> Zoom styles</Link>}
          <Link href={(isHero ? galleryPath : heroGallery) + search}>
            {isHero ? <TextT aria-hidden /> : <Images aria-hidden />}{isHero ? "Openings" : "Heroes"}
          </Link>
        </div>
      </PopoverContent>
    </Popover>
    <Link href={next.path + suffix} aria-label={"Next " + label + ", " + next.name} title={next.name + " (→)"} aria-keyshortcuts="ArrowRight">
      <ArrowRight aria-hidden size={16} />
    </Link>
    {paired && print && <button className="print-replay" type="button" aria-label="Replay scroll reveal" title="Replay scroll reveal"
      onClick={() => document.getElementById("hero")?.dispatchEvent(new Event("print-replay"))}>
      <ArrowClockwise aria-hidden size={17} /><span>Replay</span>
    </button>}
    {isHero && <Pair selected={selected} search={search} />}
    {paired && <a className="pair-jump" href={lower ? "#start" : "#hero"} aria-label={lower ? "Back to opening" : "Go to hero"}
      title={lower ? "Back to opening" : "Go to hero"}>{lower ? <ArrowUp aria-hidden /> : <ArrowDown aria-hidden />}</a>}
  </nav>
}
