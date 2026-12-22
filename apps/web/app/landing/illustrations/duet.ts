import { bindFocusBloom } from "./focusBloom"
import { bindFocusShimmer } from "./focusShimmer"

// A quick sweep can cross the focal point between two animation frames.
export function crossesFocus(previous: { x: number; y: number } | undefined, point: { x: number; y: number }) {
  const x = point.x - 558, y = point.y - 267
  const dx = (previous?.x ?? point.x) - point.x, dy = (previous?.y ?? point.y) - point.y
  const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x + dx * t, y + dy * t) < 66 && (!previous || Math.hypot(previous.x - 558, previous.y - 267) >= 66)
}

export function bindDuet(art: HTMLElement, signal: AbortSignal) {
  const gaze = art.querySelector<SVGGElement>(".loom-gaze")!
  const focus = art.querySelector<SVGSVGElement>('svg[data-scene="focus"]')
  const layer = focus?.querySelector<SVGGElement>(".focus-unveil")
  const bloom = layer && bindFocusBloom(art, layer, signal)
  const shimmer = focus && bindFocusShimmer(focus, signal)
  const rings = art.querySelectorAll<SVGCircleElement>(".focus-brush circle")
  const glint = art.querySelector<SVGPathElement>(".focus-glint")
  let previous: DOMPoint | undefined
  let pulse: Animation | undefined
  let frame = 0, release = 0
  let clientX = 0, clientY = 0

  function rest() {
    clearTimeout(release)
    cancelAnimationFrame(frame)
    frame = 0
    previous = undefined
    gaze.removeAttribute("transform")
    art.removeAttribute("data-pointing")
  }

  function reset() {
    rest()
    pulse?.cancel()
    pulse = undefined
  }

  function paint() {
    frame = 0
    // Read both transforms before writing. The SVG may be scaled or letterboxed
    // and the Silicon's eyes move with the character, independently of the glass.
    const face = (gaze.parentNode as SVGGElement).getScreenCTM()
    const scene = focus?.getScreenCTM()
    if (!face) return
    const cursor = new DOMPoint(clientX, clientY)
    const point = cursor.matrixTransform(face.inverse())
    const dx = point.x - 115, dy = point.y - 125
    const distance = Math.hypot(dx, dy, 64)
    gaze.setAttribute("transform", "translate(" + 6 * dx / distance + " " + 4 * dy / distance + ")")
    if (!scene || !glint) return

    const tip = cursor.matrixTransform(scene.inverse())
    for (const circle of rings) {
      circle.cx.baseVal.value = tip.x
      circle.cy.baseVal.value = tip.y
    }
    art.toggleAttribute("data-pointing", true)
    if (crossesFocus(previous, tip) && pulse?.playState !== "running") {
      pulse = glint.animate([
        { transform: "translateX(0)", opacity: 0 },
        { transform: "translateX(68px)", opacity: 1, offset: .22 },
        { transform: "translateX(246px)", opacity: 1, offset: .84 },
        { transform: "translateX(278px)", opacity: 0 },
      ], 380)
    }
    previous = tip
  }

  // Keep just the newest sample. Never queue animations for old cursor positions.
  function follow(event: PointerEvent) {
    if (!event.isPrimary || !art.hasAttribute("data-live")) return
    clearTimeout(release)
    clientX = event.clientX
    clientY = event.clientY
    if (!frame) frame = requestAnimationFrame(paint)
  }

  art.addEventListener("pointermove", follow, { signal })
  art.addEventListener("pointerdown", follow, { signal })
  art.addEventListener("pointerleave", event => {
    if (!event.isPrimary) return
    if (focus && event.pointerType === "touch") release = window.setTimeout(rest, 180)
    else rest()
  }, { signal })
  art.addEventListener("pointercancel", reset, { signal })
  window.addEventListener("blur", reset, { signal })
  signal.addEventListener("abort", reset, { once: true })

  let last = -1
  return (progress: number) => {
    if (progress === last) return
    last = progress
    const live = progress === 1
    if (!live && art.hasAttribute("data-live")) reset()
    art.toggleAttribute("data-live", live)
    shimmer?.(live)
    if (bloom) bloom(progress)
    else if (progress < 0) art.style.removeProperty("--bloom")
    else art.style.setProperty("--bloom", String(progress))
  }
}
