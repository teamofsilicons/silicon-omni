"use client"

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Slider } from "@teamofsilicons/silicon-ui/slider"
import { Switch } from "@teamofsilicons/silicon-ui/switch"
import { ArrowCounterClockwise, BookOpen, EyeSlash, Flower, GlobeHemisphereWest, Images, SlidersHorizontal, TextT, Waveform } from "@phosphor-icons/react"
import { Edition, useReducedMotion } from "./Edition"
import { defaults, designs, dimensions, previewURL, readSettings, type Design, type Settings } from "./designs"
import { placementFor, placements } from "./dials"
import { AskPlacement } from "./dials/AskAction"
import { Surface, Swatches } from "./finishes/Swatches"
import { getFinish, type Finish } from "./finishes"
import { galleryPath } from "./openings"
import type { Selection } from "./heroes"
import { OpeningKeys, Picker } from "./openings/Picker"
import { SceneKeys, ScenePicker } from "./illustrations/ScenePicker"
import type { SceneId } from "./illustrations/scenes"

const icons = { passage: BookOpen, postcards: Images, atlas: GlobeHemisphereWest, score: Waveform, garden: Flower }
const percent = (v: number) => v + "%"

type Props = { design: Design; preview?: Selection; scene?: SceneId; children: ReactNode }

export function PreviewEdition({ design, preview, scene, children }: Props) {
  const initial = scene ? { ...defaults, art: 120 } : defaults
  const [words, setWords] = useState<number>()
  const [prefs, setPrefs] = useState<Settings>(initial)
  const [url, setUrl] = useState<URL>()
  const reduce = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [state, show] = useState<"normal" | "small" | "hidden">("normal")
  const dock = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    function load() {
      const url = new URL(location.href)
      setUrl(url)
      const prefs = readSettings(url.searchParams)
      if (scene && !url.searchParams.has("art")) prefs.art = 120
      setPrefs(prefs)
      if (url.searchParams.get("controls") === "off") show("hidden")
    }
    load()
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
    window.addEventListener("popstate", load)
    window.addEventListener("keydown", key)
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", dismiss)
    return () => {
      window.removeEventListener("popstate", load)
      window.removeEventListener("keydown", key)
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("focusin", dismiss)
    }
  }, [scene])

  function apply(next: Settings, place?: string) {
    setPrefs(next)
    const changed = previewURL(new URL(location.href), design, next)
    changed.pathname = location.pathname
    if (scene) changed.searchParams.set("art", String(next.art))
    if (place) changed.searchParams.set("ask", place)
    else if (place === "") changed.searchParams.delete("ask")
    if (state !== "hidden") changed.searchParams.delete("controls")
    window.history.replaceState(null, "", changed)
    setUrl(changed)
  }
  const enabled = prefs.motion && reduce === false && Boolean(url)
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
  return <Edition design={design} settings={{ ...prefs, motion: enabled }} preview={!scene}>
    <AskPlacement.Provider value={scene ? "header" : preview?.kind === "dial" ? placementFor(preview.id, search.get("ask")) : null}>
      <Surface.Provider value={finish ? { finish, report: setWords } : null}>
        {preview ? <div className="reading-window">{children}</div> : children}
      </Surface.Provider>
    </AskPlacement.Provider>
    {url && preview && <OpeningKeys changeFinish={finish ? changeFinish : undefined} selected={preview} search={query} hidden={state === "hidden"} />}
    {url && scene && <SceneKeys scene={scene} search={query} hidden={state === "hidden"} />}
    {url && state !== "hidden" && <div ref={dock} className="sample-tools" data-state={state}>
      {state === "small" ? <Button variant="secondary" size="sm" aria-label="Show design controls" onClick={() => show("normal")}><SlidersHorizontal aria-hidden size={18} /></Button> :
      <>
        {scene ? <ScenePicker scene={scene} search={query} motion={enabled} />
          : finish ? <Swatches current={finish} words={words} change={changeFinish} search={query} />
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
            <Button size="sm" variant="ghost" onClick={() => apply(initial, "")}><ArrowCounterClockwise aria-hidden /> Reset</Button>
            <span>Show or hide <kbd>Shift + H</kbd></span>
          </div>
        </section>}
      </>}
    </div>}
  </Edition>
}
