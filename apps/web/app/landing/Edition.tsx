"use client"

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import Link from "next/link"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Slider } from "@teamofsilicons/silicon-ui/slider"
import { Switch } from "@teamofsilicons/silicon-ui/switch"
import { ArrowCounterClockwise, BookOpen, EyeSlash, Flower, GithubLogo, GlobeHemisphereWest, Images, SlidersHorizontal, TextT, Waveform } from "@phosphor-icons/react"
import { MobileMenu } from "../components/MobileMenu"
import { Mark } from "../mark"
import { defaults, designs, dimensions, previewURL, readSettings, type Design, type Settings } from "./designs"
import { repository } from "./product"
import { placementFor, placements } from "./dials"
import { AskPlacement, AskAction } from "./dials/AskAction"
import { Surface, Swatches } from "./finishes/Swatches"
import { getFinish, type Finish } from "./finishes"
import { galleryPath } from "./openings"
import type { Selection } from "./heroes"
import { OpeningKeys, Picker } from "./openings/Picker"

const links = [
  ["/plugins", "Marketplace"], ["/power-users", "Power users"], ["/routing", "Routing"], ["/docs", "Docs"],
]
const Motion = createContext(false)
export const useMotion = () => useContext(Motion)

export function Navigation() {
  const inHeader = useContext(AskPlacement) === "header"
  const menu = links.map(([href, label]) => <Link key={href} href={href}>{label}</Link>)
  const github = <a href={repository} aria-label="Silicon Omni on GitHub" title="GitHub"><GithubLogo size={18} weight="fill" aria-hidden /></a>
  return <header className="edition-top">
    <a href="#start" className="edition-logo" aria-label="Silicon Omni home"><Mark h={12} />Silicon Omni</a>
    <nav className="edition-mid" aria-label="Primary"><div>{menu}</div>{github}</nav>
    <div className="edition-actions">
      <ButtonLink href="#get-started" size="sm">Get started</ButtonLink>
      {inHeader ? <AskAction /> : <ButtonLink href="#for-agents" size="sm" variant="secondary">For agents</ButtonLink>}
      <MobileMenu>{menu}{inHeader && <a href="#get-started">Get started</a>}<a href="#for-agents">For agents</a>{github}</MobileMenu>
    </div>
  </header>
}

const icons = { passage: BookOpen, postcards: Images, atlas: GlobeHemisphereWest, score: Waveform, garden: Flower }
const percent = (v: number) => v + "%"

export function Edition({ design, preview, children }: { design: Design; preview?: Selection; children: ReactNode }) {
  const [words, setWords] = useState<number>()
  const [prefs, setPrefs] = useState<Settings>(defaults)
  const [url, setUrl] = useState<URL>()
  const [reduce, setReduce] = useState(false)
  const [open, setOpen] = useState(false)
  const [state, show] = useState<"normal" | "small" | "hidden">("normal")
  const dock = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)")
    const update = () => setReduce(media.matches)
    function load() {
      const url = new URL(location.href)
      setUrl(url)
      setPrefs(readSettings(url.searchParams))
      if (url.searchParams.get("controls") === "off") show("hidden")
    }
    load()
    update()
    const dismiss = (e: Event) => {
      if (e.target instanceof Node && !dock.current?.contains(e.target)) setOpen(false)
    }
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
      if (e.key === "Escape" && trigger.current?.getAttribute("aria-expanded") === "true") {
        setOpen(false)
        trigger.current.focus()
      }
      if (!e.shiftKey || document.querySelector('dialog[open], [role="dialog"][data-state="open"]')) return
      if (e.target instanceof HTMLElement && (e.target.isContentEditable || e.target.closest("input:not([type=range]),textarea,select,[role=textbox]"))) return
      if (e.key.toLowerCase() === "h") {
        e.preventDefault()
        setOpen(false)
        show(current => current === "normal" ? "hidden" : "normal")
      }
    }
    media.addEventListener("change", update)
    window.addEventListener("popstate", load)
    window.addEventListener("keydown", key)
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", dismiss)
    return () => {
      media.removeEventListener("change", update)
      window.removeEventListener("popstate", load)
      window.removeEventListener("keydown", key)
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("focusin", dismiss)
    }
  }, [])

  function apply(next: Settings, place?: string) {
    setPrefs(next)
    const changed = previewURL(new URL(location.href), design, next)
    changed.pathname = location.pathname
    if (place) changed.searchParams.set("ask", place)
    else if (place === "") changed.searchParams.delete("ask")
    if (state !== "hidden") changed.searchParams.delete("controls")
    window.history.replaceState(null, "", changed)
    setUrl(changed)
  }
  const enabled = prefs.motion && !reduce
  const search = new URLSearchParams(url?.search)
  search.delete("controls")
  const query = search.size ? "?" + search : ""
  const finish = preview?.kind === "dial" && preview.id === "studio" ? getFinish(search.get("finish")) : undefined
  function changeFinish(id: Finish) {
    const next = new URL(location.href)
    next.searchParams.set("finish", id)
    if (words) next.searchParams.set("words", String(words))
    window.history.replaceState(null, "", next)
    setUrl(next)
  }
  const style = { "--text-scale": prefs.type / 100, "--picture-scale": prefs.art / 100, "--spacing": prefs.space / 100 } as CSSProperties
  return <div className="edition" data-design={design} data-motion={enabled ? "on" : "off"} style={style}>
    <Motion.Provider value={Boolean(enabled && url)}>
      <AskPlacement.Provider value={preview?.kind === "dial" ? placementFor(preview.id, search.get("ask")) : null}>
        <Surface.Provider value={finish ? { finish, report: setWords } : null}>
          {preview ? <div className="reading-window">{children}</div> : children}
        </Surface.Provider>
      </AskPlacement.Provider>
    </Motion.Provider>
    {url && preview && <OpeningKeys changeFinish={finish ? changeFinish : undefined} selected={preview} search={query} hidden={state === "hidden"} />}
    {url && state !== "hidden" && <div ref={dock} className="sample-tools" data-state={state}>
      {state === "small" ? <Button variant="secondary" size="sm" aria-label="Show design controls" onClick={() => show("normal")}><SlidersHorizontal aria-hidden size={18} /></Button> :
      <>
        {finish ? <Swatches current={finish} words={words} change={changeFinish} search={query} />
          : preview ? <Picker selected={preview} search={query} /> : <nav className="sample-choices" aria-label="Landing page designs">
          {designs.map(({ value, label }) => {
            const Icon = icons[value]
            const link = previewURL(url, value, prefs)
            link.searchParams.delete("controls")
            return <Link key={value} prefetch={false} href={link.pathname + link.search} aria-label={label} title={label}
              aria-current={value === design ? "page" : undefined}>
              <Icon aria-hidden weight={value === design ? "fill" : "regular"} size={17} /><span>{label}</span>
            </Link>
          })}
          {(design === "passage" || design === "garden") && <Link href={galleryPath + query}
            className="opening-jump" aria-label="Explore 10 openings" title="Explore ten openings"><TextT aria-hidden size={17} /><span>10 openings</span></Link>}
        </nav>}
        <Button size="sm" variant="ghost" aria-label="Adjust design" title="Adjust design" ref={trigger}
          aria-expanded={open} aria-controls={open ? "sample-settings" : undefined} onClick={() => setOpen(!open)}>
          <SlidersHorizontal aria-hidden size={17} />
        </Button>
        <Button size="sm" variant="ghost" title="Hide controls (Shift + H)" aria-label="Hide controls (Shift + H)" aria-keyshortcuts="Shift+H"
          onClick={() => { setOpen(false); show("small") }}><EyeSlash aria-hidden size={17} /></Button>
        {open && <section id="sample-settings" aria-label="Design settings">
          {preview?.kind === "dial" && <label className="ask-position">
            Ask your agent
            <select value={search.get("ask") ?? ""} onChange={e => apply(prefs, e.target.value)}>
              {placements.map(([value, title]) => <option key={value} value={value}>{title}</option>)}
            </select>
          </label>}
          {dimensions.map(({ key, label, min, max }) => <Slider key={key} min={min} max={max} label={preview && preview.kind !== "hero" && key === "type" ? "Text size" : label}
            format={percent} step={5} value={prefs[key]} onValueChange={v => apply({ ...prefs, [key]: v })} />)}
          <Switch checked={enabled} label={reduce ? "Reduced motion on this device" : "Motion"} disabled={reduce}
            onCheckedChange={motion => apply({ ...prefs, motion })} />
          <div className="sample-shortcut">
            <Button size="sm" variant="ghost" onClick={() => apply(defaults, "")}><ArrowCounterClockwise aria-hidden /> Reset</Button>
            <span>Show or hide <kbd>Shift + H</kbd></span>
          </div>
        </section>}
      </>}
    </div>}
  </div>
}
