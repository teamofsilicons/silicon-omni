"use client"

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react"
import { ArrowCounterClockwise, EyeSlash, SlidersHorizontal } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Slider } from "@teamofsilicons/silicon-ui/slider"
import { Switch } from "@teamofsilicons/silicon-ui/switch"
import { defaults, designs, dimensions, isDesign, previewURL, readSettings, type Design, type Settings } from "./designs"
import { Handoff } from "./Handoff"
import { Introduction } from "./Introduction"

const percent = (n: number) => n + "%"

export function DesignReview({ initialDesign, children, picker, request }: {
  initialDesign: Design
  children: ReactNode
  picker: ReactNode
  request: string
}) {
  const [design, setDesign] = useState(initialDesign)
  const [settings, setSettings] = useState<Settings>(defaults)
  const [open, setOpen] = useState(false)
  const [bar, setBar] = useState<"visible" | "minimized" | "hidden">("visible")
  const [ready, setReady] = useState(false)
  const dock = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const restore = () => {
      const route = location.pathname.split("/")[2]
      setDesign(isDesign(route) ? route : initialDesign)
      setSettings(readSettings(new URLSearchParams(location.search)))
    }
    restore()
    setReady(true)
    function keydown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.repeat || event.isComposing) return
      if (event.key === "Escape" && trigger.current?.getAttribute("aria-expanded") === "true") {
        setOpen(false)
        trigger.current.focus()
      }
      if (!event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || event.key.toLowerCase() !== "h") return
      if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input:not([type=radio]):not([type=checkbox]),textarea,select,[role=textbox]"))) return
      event.preventDefault()
      setOpen(false)
      setBar(value => value === "visible" ? "hidden" : "visible")
    }
    function dismiss(event: Event) {
      if (event.target instanceof Node && !dock.current?.contains(event.target)) setOpen(false)
    }
    window.addEventListener("popstate", restore)
    window.addEventListener("keydown", keydown)
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", dismiss)
    return () => {
      window.removeEventListener("popstate", restore)
      window.removeEventListener("keydown", keydown)
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("focusin", dismiss)
    }
  }, [initialDesign])

  // Preserve the selected plugin and scroll position when comparing designs.
  function apply(nextDesign: Design, next: Settings) {
    setDesign(nextDesign)
    setSettings(next)
    window.history.replaceState(null, "", previewURL(new URL(location.href), nextDesign, next))
  }

  const style = {
    "--space-scale": settings.space / 100,
    "--type-scale": settings.type / 100,
    "--art-scale": settings.art / 100,
  } as CSSProperties

  return <>
    <div className={design === "glow" ? "omni-site overview night" : "omni-site overview"} data-design={design} data-motion={settings.motion ? "on" : "off"} style={style}>
      <Introduction design={design} motion={ready && settings.motion} handoff={<Handoff ready={ready} />} picker={picker} request={request} />
      {children}
    </div>
    {ready && bar !== "hidden" && <div className="review" ref={dock}>
      {bar === "visible" ? <>
        <div className="review-bar" role="group" aria-label="Design controls">
          <div className="review-choices" role="group" aria-label="Landing page design">
            {designs.map(({ value, label }) => <Button key={value} size="sm"
              variant={design === value ? "primary" : "ghost"} aria-pressed={design === value}
              onClick={() => apply(value, settings)}>{label}</Button>)}
          </div>
          <Button ref={trigger} size="sm" variant="ghost" aria-label="Adjust design" title="Adjust design"
            aria-expanded={open} aria-controls={open ? "design-settings" : undefined} onClick={() => setOpen(!open)}>
            <SlidersHorizontal aria-hidden size={18} />
          </Button>
          <Button size="sm" variant="ghost" aria-label="Hide design controls — Shift + H" title="Hide controls (Shift + H)"
            aria-keyshortcuts="Shift+H" onClick={() => { setOpen(false); setBar("minimized") }}>
            <EyeSlash aria-hidden size={17} /><kbd aria-hidden>Shift + H</kbd>
          </Button>
        </div>
        {open && <section className="review-settings" id="design-settings" aria-label="Design settings">
          {dimensions.map(({ key, label, min, max }) => <Slider key={key} label={label}
            min={min} max={max} step={5} value={settings[key]} format={percent}
            onValueChange={value => apply(design, { ...settings, [key]: value })} />)}
          <Switch label="Motion" checked={settings.motion} onCheckedChange={motion => apply(design, { ...settings, motion })} />
          <div>
            <Button size="sm" variant="ghost" onClick={() => apply(design, defaults)}>
              <ArrowCounterClockwise aria-hidden /> Reset
            </Button>
            <span>Hide or show <kbd>Shift + H</kbd></span>
          </div>
        </section>}
      </> : <Button className="restore" size="sm" aria-label="Show design controls" aria-keyshortcuts="Shift+H"
        title="Show controls (Shift + H)" onClick={() => setBar("visible")}><SlidersHorizontal aria-hidden size={17} /></Button>}
    </div>}
  </>
}
