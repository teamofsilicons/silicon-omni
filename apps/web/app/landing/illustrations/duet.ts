// The SVG and the surrounding scroll stage share the same lifetime. Map
// the pointer into the Silicon’s local coordinates, including all SVG transforms.
export function bindDuet(art: HTMLElement, signal: AbortSignal) {
  const gaze = art.querySelector<SVGGElement>(".loom-gaze")!
  const rest = () => gaze.removeAttribute("transform")
  function follow(event: PointerEvent) {
    if (!art.hasAttribute("data-live")) return
    const matrix = (gaze.parentNode as SVGGElement).getScreenCTM()
    if (!matrix) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const dx = point.x - 115, dy = point.y - 125
    const distance = Math.hypot(dx, dy, 64)
    gaze.setAttribute("transform", "translate(" + 6 * dx / distance + " " + 4 * dy / distance + ")")
  }
  art.addEventListener("pointermove", follow, { signal })
  art.addEventListener("pointerdown", follow, { signal })
  art.addEventListener("pointerleave", rest, { signal })
  art.addEventListener("pointercancel", rest, { signal })

  return (progress: number) => {
    const live = progress === 1
    art.toggleAttribute("data-live", live)
    if (!live) rest()
    if (progress < 0) art.style.removeProperty("--bloom")
    else art.style.setProperty("--bloom", String(progress))
  }
}
