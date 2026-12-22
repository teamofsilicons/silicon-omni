import { bindFocusBloom } from "./focusBloom"
import { bindFocusShimmer } from "./focusShimmer"
import { bindStrings } from "./stringsMotion"

export function bindDuet(art: HTMLElement, signal: AbortSignal) {
  const focus = art.querySelector<SVGSVGElement>('svg[data-matrix]')
  const layer = focus?.querySelector<SVGGElement>(".focus-unveil")
  const bloom = layer && bindFocusBloom(art, layer, signal)
  const shimmer = focus && bindFocusShimmer(focus, signal)
  const strings = focus?.dataset.scene === "strings" ? bindStrings(art, focus, signal) : undefined
  const rings = art.querySelectorAll<SVGCircleElement>(".focus-brush circle")
  let frame = 0, release = 0
  let clientX = 0, clientY = 0

  function rest() {
    clearTimeout(release)
    cancelAnimationFrame(frame)
    frame = 0
    art.removeAttribute("data-pointing")
  }

  function paint() {
    frame = 0
    const scene = focus?.getScreenCTM()
    if (!scene) return
    const tip = new DOMPoint(clientX, clientY).matrixTransform(scene.inverse())
    for (const circle of rings) {
      circle.cx.baseVal.value = tip.x
      circle.cy.baseVal.value = tip.y
    }
    art.toggleAttribute("data-pointing", true)
  }

  // Keep just the newest sample. Never queue animations for old cursor positions.
  function follow(event: PointerEvent) {
    if (!event.isPrimary || !art.hasAttribute("data-live")) return
    clearTimeout(release)
    clientX = event.clientX
    clientY = event.clientY
    if (!frame) frame = requestAnimationFrame(paint)
  }

  if (focus) {
    art.addEventListener("pointermove", follow, { signal })
    if (!strings) art.addEventListener("pointerdown", follow, { signal })
    art.addEventListener("pointerleave", event => {
      if (!event.isPrimary) return
      if (event.pointerType === "touch") release = window.setTimeout(rest, 180)
      else rest()
    }, { signal })
    art.addEventListener("pointercancel", rest, { signal })
    window.addEventListener("blur", rest, { signal })
    signal.addEventListener("abort", rest, { once: true })
  }

  let last = -1
  return (progress: number) => {
    if (progress === last) return
    const live = progress === 1
    if (live !== (last === 1)) strings?.(live)
    last = progress
    if (!live && art.hasAttribute("data-live")) rest()
    art.toggleAttribute("data-live", live)
    shimmer?.(live)
    if (bloom) bloom(progress)
    else if (progress < 0) art.style.removeProperty("--bloom")
    else art.style.setProperty("--bloom", String(progress))
  }
}
