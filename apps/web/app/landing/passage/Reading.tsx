"use client"

import { useEffect, useRef, type ReactNode } from "react"
import { useMotion } from "../Edition"

const unit = (x: number) => Math.min(1, Math.max(0, x))
function smooth(x: number, start: number, end: number) {
  const t = unit((x - start) / (end - start))
  return t * t * (3 - 2 * t)
}

// Fade a white veil one cell at a time from the pearl towards each tail.
// Its pixels follow the print's grid. Reversing the scroll retraces the same cells.
function bloom(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  const { width, height } = canvas
  const mask = ctx.createImageData(width, height)
  mask.data.fill(255)
  const cells = Float32Array.from({ length: width * height }, (_, i) => {
    const x = i % width + .5 - width / 2
    const y = Math.floor(i / width) + .5 - height / 2
    const grain = Math.sin(i * 377.3) * 43758.5453
    return Math.hypot(x, y) / width + (grain - Math.floor(grain) - .5) * .09
  })
  return (t: number) => {
    if (t >= .8) {
      ctx.clearRect(0, 0, width, height)
      return
    }
    const radius = .015 + .6 * smooth(t, .085, .8)
    for (let i = 0; i < cells.length; i++) {
      mask.data[4 * i + 3] = 255 * smooth(cells[i], radius - .04, radius + .04)
    }
    ctx.putImageData(mask, 0, 0)
  }
}

export function Reading({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const animate = useMotion()

  useEffect(() => {
    if (!animate || !root.current) return
    const area = root.current
    const viewport = area.closest<HTMLElement>(".reading-window")
    const scrollY = () => viewport?.scrollTop ?? window.scrollY
    const container = viewport ?? window
    const essay = area.querySelector<HTMLElement>(".passage-text, .opening")
    if (!essay) return
    const track = area.querySelector<HTMLElement>(".passage-reveal")
    const stage = area.querySelector<HTMLElement>(".passage-stage")
    const pond = stage?.querySelector<HTMLElement>(".pond")
    const veil = pond?.querySelector<HTMLCanvasElement>(".pond-bloom")
    const reveal = veil && bloom(veil)
    const words = essay.querySelectorAll<HTMLElement>("[data-ink]")
    let frame = 0
    let distance = 0
    let top = 0
    let extent = 1
    let small = 0
    let large = 0
    let lift = 0
    let previous = -1
    let entry = -1

    // Leave the lead in full colour and blend the next four words as the reader scrolls.
    function paintText(y: number) {
      const blend = 4
      const cursor = (distance <= 0 ? 1 : unit(y / distance)) * (words.length + blend)
      if (cursor === previous) return
      const from = Math.max(0, Math.floor(Math.min(cursor, previous)) - blend)
      const to = previous < 0 ? words.length : Math.min(words.length, Math.max(cursor, previous))
      for (let i = from; i < to; i++) {
        words[i].style.setProperty("--inked", smooth(cursor, i, i + blend).toFixed(3))
      }
      previous = cursor
    }

    // The pond starts centred in a small opening. The rim and the artwork
    // move together until the artwork settles beneath the headline.
    const measure = () => {
      const height = viewport?.clientHeight ?? window.innerHeight
      top = (track?.getBoundingClientRect().top ?? essay.getBoundingClientRect().bottom) + scrollY()
      distance = top - height * .62
      if (track && stage && pond) {
        extent = Math.max(1, track.offsetHeight - stage.offsetHeight)
        small = Math.min(stage.clientWidth * .58, height * .5)
        large = Math.max(stage.clientWidth, height) * 2.05
        lift = pond.offsetTop + pond.offsetHeight / 2 - stage.offsetHeight / 2
      }
      entry = -1
      schedule()
    }
    function paint() {
      frame = 0
      const y = scrollY()
      paintText(y)
      if (!stage) return
      const t = unit((y - top) / extent)
      if (t === entry) return
      if (t < .8 || entry < .8) reveal?.(t)
      entry = t
      const diameter = small + (large - small) * unit(t * 1.2) ** 2
      const raised = 1 - smooth(t, .375, .818)
      stage.style.setProperty("--rim-scale", String(diameter / 1000))
      stage.style.setProperty("--opening-radius", diameter * .32 + 1 + "px")
      stage.style.setProperty("--raise", -lift * raised + "px")
      stage.style.setProperty("--magnify", String(1 + .19 * raised))
      stage.style.setProperty("--pearl", String(1 + 1.32 * (1 - smooth(t, .11, .42))))
      stage.style.setProperty("--headline", String(smooth(t, .561, .813)))
      stage.style.setProperty("--subtitle", String(smooth(t, .605, .853)))
      stage.style.setProperty("--caption", String(smooth(t, .78, .95)))
      stage.style.setProperty("--cover", String(1 - smooth(t, .834, .974)))
      stage.dataset.clear = String(t >= .974)
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(paint) }
    const observer = new ResizeObserver(measure)
    observer.observe(essay)
    if (track) observer.observe(track)
    if (viewport) observer.observe(viewport)
    if (pond) observer.observe(pond)
    measure()
    container.addEventListener("scroll", schedule, { passive: true })
    window.addEventListener("resize", measure)
    return () => {
      observer.disconnect()
      container.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", measure)
      cancelAnimationFrame(frame)
      words.forEach(w => w.style.removeProperty("--inked"))
    }
  }, [animate])

  return <div ref={root} data-reading={animate ? "on" : "off"}>{children}</div>
}
