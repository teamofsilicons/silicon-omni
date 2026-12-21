// The SVG and the surrounding scroll stage share the same lifetime. Map
// the pointer into the Silicon’s local coordinates, including all SVG transforms.
export function bindDuet(art: HTMLElement, signal: AbortSignal) {
  const gaze = art.querySelector<SVGGElement>(".loom-gaze")!
  const brush = art.querySelector<SVGGElement>(".focus-brush")
  const glint = art.querySelector<SVGEllipseElement>(".focus-glint")
  let inside = false
  let pulse: Animation | undefined
  let release = 0

  function rest() {
    clearTimeout(release)
    inside = false
    gaze.removeAttribute("transform")
    brush?.removeAttribute("data-active")
  }

  function reset() {
    rest()
    pulse?.cancel()
    pulse = undefined
    brush?.style.removeProperty("--tip")
    brush?.removeAttribute("data-tracing")
  }

  function light(x: number, y: number) {
    if (!brush || !glint) return
    // Start exactly under the pointer, even on re-entry from the other side.
    brush.toggleAttribute("data-tracing", brush.hasAttribute("data-active"))
    brush.style.setProperty("--tip", `translate(${x}px, ${y}px)`)
    brush.toggleAttribute("data-active", true)
    // Crossing the focal point sends a single glint along the outgoing beam.
    const near = Math.hypot(x - glint.cx.baseVal.value, y - glint.cy.baseVal.value) < 78
    if (near && !inside && pulse?.playState !== "running") {
      pulse = glint.animate([
        { transform: "translateX(0)", opacity: 0 },
        { transform: "translateX(56px)", opacity: 1, offset: .2 },
        { transform: "translateX(266px)", opacity: .95, offset: .82 },
        { transform: "translateX(299px)", opacity: 0 },
      ], 540)
    }
    inside = near
  }

  function follow(event: PointerEvent) {
    if (!event.isPrimary || !art.hasAttribute("data-live")) return
    clearTimeout(release)
    const matrix = (gaze.parentNode as SVGGElement).getScreenCTM()
    if (!matrix) return
    const cursor = new DOMPoint(event.clientX, event.clientY)
    // The print has its own viewBox, independent of the floating Silicon.
    const scene = brush?.ownerSVGElement?.getScreenCTM()
    if (scene) {
      const { x, y } = cursor.matrixTransform(scene.inverse())
      light(x, y)
    }
    const point = cursor.matrixTransform(matrix.inverse())
    const dx = point.x - 115, dy = point.y - 125
    const distance = Math.hypot(dx, dy, 64)
    gaze.setAttribute("transform", "translate(" + 6 * dx / distance + " " + 4 * dy / distance + ")")
  }
  art.addEventListener("pointermove", follow, { signal })
  art.addEventListener("pointerdown", follow, { signal })
  art.addEventListener("pointerleave", event => {
    if (!event.isPrimary) return
    if (brush?.hasAttribute("data-active") && event.pointerType === "touch") release = window.setTimeout(rest, 240)
    else rest()
  }, { signal })
  art.addEventListener("pointercancel", reset, { signal })
  signal.addEventListener("abort", reset, { once: true })

  return (progress: number) => {
    const live = progress === 1
    if (!live && art.hasAttribute("data-live")) reset()
    art.toggleAttribute("data-live", live)
    if (progress < 0) art.style.removeProperty("--bloom")
    else art.style.setProperty("--bloom", String(progress))
  }
}
