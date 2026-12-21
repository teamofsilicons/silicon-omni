// The SVG and the surrounding scroll stage share the same lifetime. Only
// the eyes follow the pointer. The threads stay attached to both ends.
export function bindDuet(art: HTMLElement, signal: AbortSignal) {
  const gaze = art.querySelector<SVGGElement>(".loom-gaze")!
  const rest = () => gaze.removeAttribute("transform")
  function follow(event: PointerEvent) {
    if (!art.hasAttribute("data-live")) return
    const box = art.getBoundingClientRect()
    const dx = (event.clientX - box.left) / box.width - .74
    const dy = (event.clientY - box.top) / box.height - .54
    const distance = Math.hypot(dx, dy, .13)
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
