"use client"

import { useLayoutEffect, useRef, type ReactNode } from "react"
import { useMotion } from "../Edition"
import { bindPortal } from "../illustrations/portal"
import { smooth, unit } from "../motion"

export function Reading({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const animate = useMotion()

  useLayoutEffect(() => {
    if (!animate || !root.current) return
    const area = root.current
    const viewport = area.closest<HTMLElement>(".reading-window")
    const scrollY = () => viewport?.scrollTop ?? window.scrollY
    const container = viewport ?? window
    const essay = area.querySelector<HTMLElement>(".passage-text, .opening")
    if (!essay) return
    const duet = area.querySelector<HTMLElement>(".duet-track")
    const portal = duet && bindPortal(duet, essay)
    const track = area.querySelector<HTMLElement>(".passage-reveal")
    const stage = area.querySelector<HTMLElement>(".passage-stage")
    const pond = stage?.querySelector<HTMLElement>(".pond")
    const copy = essay.querySelector(".zoom-words")
    const inkWords = () => Array.from((copy ?? essay).querySelectorAll<HTMLElement>("[data-ink]"))
    let words = inkWords()
    const blend = 4
    // The model stack is already in color. Cue each other picture as its word darkens.
    const cues = Array.from(essay.querySelectorAll<HTMLElement>(".passage-text [data-ink] .passage-link"), icon => {
      const index = words.indexOf(icon.closest<HTMLElement>(".with-mini")!)
      return { icon, at: index + blend - 1, timer: 0 }
    })
    let frame = 0
    let distance = 0
    let top = 0
    let extent = 1
    let small = 0
    let large = 0
    let lift = 0
    let previous = -1
    let entry = -1

    // Preserve the dial's chosen length. Only the words after the lead take
    // part in the four-word fade, and an outgoing animation never counts twice.
    const text = () => {
      words = inkWords()
      previous = -1
      paintText(scrollY())
    }
    function paintText(y: number) {
      const cursor = (distance <= 0 ? 1 : unit(y / distance)) * (words.length + blend)
      if (cursor === previous) return
      const from = Math.max(0, Math.floor(Math.min(cursor, previous)) - blend)
      const to = previous < 0 ? words.length : Math.min(words.length, Math.max(cursor, previous))
      for (let i = from; i < to; i++) {
        words[i].style.setProperty("--inked", smooth(cursor, i, i + blend).toFixed(3))
      }
      if (previous >= 0) {
        for (const cue of cues) {
          const reached = cursor > cue.at
          if (reached === (previous > cue.at)) continue
          clearTimeout(cue.timer)
          cue.icon.toggleAttribute("data-revealing", reached)
          if (reached) {
            cue.timer = window.setTimeout(() => cue.icon.removeAttribute("data-revealing"), 320)
          }
        }
      }
      previous = cursor
    }

    // The pond starts centred in a small opening. The rim and the artwork
    // move together until the artwork settles beneath the headline.
    const measure = () => {
      const height = viewport?.clientHeight ?? window.innerHeight
      top = (track?.getBoundingClientRect().top ?? essay.getBoundingClientRect().bottom) + scrollY()
      distance = portal ? portal.measure() : top - height * .62
      if (track && stage && pond) {
        extent = Math.max(1, track.offsetHeight - stage.offsetHeight)
        small = Math.min(stage.clientWidth * .58, height * .5)
        large = Math.hypot(stage.clientWidth, stage.offsetHeight) * 1.65
        lift = pond.offsetTop + pond.offsetHeight / 2 - stage.offsetHeight / 2
      }
      entry = -1
      schedule()
    }
    function paint() {
      frame = 0
      const y = scrollY()
      paintText(y)
      portal?.paint(y)
      if (!stage) return
      const t = unit((y - top) / extent)
      if (t === entry) return
      entry = t
      const diameter = small + (large - small) * unit(t * 1.2) ** 2
      const raised = 1 - smooth(t, .375, .818)
      stage.style.setProperty("--rim-scale", String(diameter / 400))
      stage.style.setProperty("--opening-radius", diameter * .32 + 1 + "px")
      stage.style.setProperty("--raise", -lift * raised + "px")
      stage.style.setProperty("--magnify", String(1 + .19 * raised))
      stage.style.setProperty("--headline", String(smooth(t, .56, .81)))
      stage.style.setProperty("--subtitle", String(smooth(t, .605, .853)))
      stage.style.setProperty("--caption", String(smooth(t, .78, .95)))
      stage.dataset.clear = String(t >= .974)
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(paint) }
    const observer = new ResizeObserver(measure)
    observer.observe(essay)
    if (portal) observer.observe(portal.content)
    if (track) observer.observe(track)
    if (viewport) observer.observe(viewport)
    if (pond) observer.observe(pond)
    const sentence = new MutationObserver(text)
    if (copy) sentence.observe(copy, { childList: true, subtree: true })
    measure()
    paintText(scrollY())
    portal?.paint(scrollY())
    const visibility = () => portal?.paint(scrollY())
    if (portal) document.addEventListener("visibilitychange", visibility)
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", measure)
    return () => {
      sentence.disconnect()
      observer.disconnect()
      portal?.dispose()
      document.removeEventListener("visibilitychange", visibility)
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", measure)
      cancelAnimationFrame(frame)
      for (const cue of cues) {
        clearTimeout(cue.timer)
        cue.icon.removeAttribute("data-revealing")
      }
      words.forEach(w => w.style.removeProperty("--inked"))
    }
  }, [animate])

  return <div ref={root} data-reading={animate ? "on" : "off"}>{children}</div>
}
