import type { Illustration } from "./index"
import { createInk, smooth } from "./ink"

const clamp = (n: number) => Math.min(1, Math.max(0, n))

// The homepage scrolls with the document. Only previews have a separate scroll area.
export function bindPrint(track: HTMLElement, id: Illustration, paired: boolean, play: boolean) {
  const viewport = track.closest<HTMLElement>(".reading-window")
  const scroller = viewport ?? window
  const scrollY = () => viewport?.scrollTop ?? window.scrollY
  const hero = track.closest<HTMLElement>("#hero")!
  const page = track.closest<HTMLElement>(".edition")!
  const header = page.querySelector<HTMLElement>(".edition-top")!
  const stage = track.querySelector<HTMLElement>(".print-stage")!
  const art = stage.querySelector<HTMLElement>(".print-picture")!
  const image = art.querySelector("img")!
  const canvas = art.querySelector("canvas")!
  const controller = new AbortController()
  const { signal } = controller
  let ink: ReturnType<typeof createInk> | undefined
  let start = 0, distance = 1, lift = 0, initial = 1, full = 1
  let frame = 0, timeout = 0, last = -1, replay = false, epoch = 0
  let visible = false
  // Keep a direct homepage link on the finished scene through hydration and font loading.
  let anchored = !viewport && location.hash === "#hero"
  const pointer = { x: -1, y: -1, live: false, touch: 0 }

  function measure() {
    const height = stage.offsetHeight
    start = scrollY() + track.getBoundingClientRect().top - header.getBoundingClientRect().bottom
    distance = Math.max(1, track.offsetHeight - height)
    if (anchored) scroller.scrollTo(0, start + distance)
    lift = art.offsetTop + art.offsetHeight / 2 - height / 2
    initial = Math.min(stage.clientWidth * .59, height * .55)
    full = Math.max(stage.clientWidth, height) * 2.06
    ink?.resize()
    last = -1
    schedule()
  }

  function open(progress: number) {
    const side = initial + (full - initial) * Math.min(1, progress * 1.22) ** 2
    const raise = 1 - smooth(progress, .33, .79)
    const style = stage.style
    style.setProperty("--rim", String(side / 400))
    style.setProperty("--half", side * .32 + 1 + "px")
    style.setProperty("--corner", side * .09 + "px")
    style.setProperty("--rise", -lift * raise + "px")
    style.setProperty("--zoom", String(1 + .19 * raise))
    style.setProperty("--first", String(smooth(progress, .49, .72)))
    style.setProperty("--second", String(smooth(progress, .55, .78)))
    style.setProperty("--caption", String(smooth(progress, .68, .87)))
    style.setProperty("--cover", String(1 - smooth(progress, .78, .88)))
    track.toggleAttribute("data-opening", progress < .88)
  }

  function draw(now: number) {
    frame = 0
    if (signal.aborted || document.hidden) return
    if (replay) {
      if (!epoch) epoch = now
      const t = clamp((now - epoch) / 2650)
      const progress = .60 * t + .40 * t * t * (3 - 2 * t)
      scroller.scrollTo(0, start + progress * distance)
      if (t === 1) replay = false
    }
    const progress = paired ? clamp((scrollY() - start) / distance) : 1
    if (last !== progress) open(progress)
    if (ink && (visible || replay)) {
      ink.paint(now, progress, pointer)
      art.toggleAttribute("data-painted", true)
    }
    last = progress
    if (replay) schedule()
    else if (visible && ink && progress > .69) {
      // At rest only the small changes in the print need to be refreshed.
      timeout = window.setTimeout(schedule, pointer.live || pointer.touch > now ? 14 : 32)
    }
  }

  function schedule() {
    clearTimeout(timeout)
    if (!frame && !document.hidden) frame = requestAnimationFrame(draw)
  }
  function cancel() { replay = false; play = false }
  function restart() {
    if (!paired) return
    measure()
    epoch = 0
    replay = true
    schedule()
  }
  function move(e: PointerEvent) {
    if (last < .72) return
    const rect = canvas.getBoundingClientRect()
    pointer.x = (e.clientX - rect.left) / rect.width
    pointer.y = (e.clientY - rect.top) / rect.height
    pointer.live = e.pointerType !== "touch"
    if (e.type === "pointerdown") pointer.touch = performance.now() + 550
    schedule()
  }
  const resize = new ResizeObserver(measure)
  for (const el of [viewport, header, stage, art, page.querySelector(".passage-text, .opening")]) {
    if (el) resize.observe(el)
  }
  const seen = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    schedule()
  }, { root: viewport })
  seen.observe(stage)
  scroller.addEventListener("scroll", () => {
    anchored = !viewport && Math.abs(scrollY() - start - distance) < 2
    schedule()
  }, { signal, passive: true })
  window.addEventListener("resize", measure, { signal })
  document.addEventListener("visibilitychange", schedule, { signal })
  hero.addEventListener("print-replay", restart, { signal })
  for (const input of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    window.addEventListener(input, cancel, { passive: true, signal })
  }
  canvas.addEventListener("pointermove", move, { signal })
  canvas.addEventListener("pointerdown", move, { signal })
  canvas.addEventListener("pointerleave", () => { pointer.live = false }, { signal })
  canvas.addEventListener("pointercancel", () => { pointer.live = false; pointer.touch = 0 }, { signal })

  measure()
  open(paired ? clamp((scrollY() - start) / distance) : 1)
  void image.decode().then(() => {
    if (!signal.aborted) ink = createInk(canvas, image, id)
  }).catch(() => {
    // The HTML image remains a complete, accessible fallback.
  }).finally(() => {
    if (signal.aborted) return
    if (play && ink) restart()
    else schedule()
  })

  return () => {
    controller.abort()
    resize.disconnect()
    seen.disconnect()
    clearTimeout(timeout)
    cancelAnimationFrame(frame)
    track.removeAttribute("data-opening")
    art.removeAttribute("data-painted")
  }
}
