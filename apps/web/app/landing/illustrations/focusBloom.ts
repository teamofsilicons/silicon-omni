import { smooth, unit } from "../motion"

// The Accounts print uses an outward wave with a small delay per mark.
// Put cells with the same onset into a single white stroke, so reversing
// the scroll changes only a few opacities. The artwork stays vector throughout.
const step = .04 * 1.58

export function bloomRows() {
  const paths: string[] = []
  let seed = 917
  for (let row = 0; row < 96; row++) {
    let last = -1, start = 0
    for (let col = 0; col <= 240; col++) {
      const grain = (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
      // The ribbon tips and the back of the Silicon are different distances
      // from the spark. Reach both at the same point in the scroll.
      const dx = col * 5 - 558
      const radius = Math.hypot(dx * (dx < 0 ? .78 : .72), row * 5 - 267) / 530
      const phase = Math.round((radius + .16 * grain) / step)
      if (phase === last && col < 240) continue
      if (last >= 0) paths[last] = (paths[last] ?? "") + "M" + start + " " + row + "h" + (col - start)
      start = col
      last = phase
    }
  }
  return paths
}

export function bloomFrame(progress: number) {
  // In Accounts the ribbons uncover frames .04 through .80. The final
  // .21 of that interval brings up the lettering and the ink between cells.
  const time = .04 + .76 * progress
  const detail = smooth(time, .59, .8)
  function cover(phase: number) {
    const light = 1 - unit(1 - (time * 1.58 - phase * step) / .27) ** 3
    return (1 - light * light) * (1 - detail)
  }
  const center = 1 - smooth(progress, .2, .72)
  return { detail, cover, center }
}

export function bindFocusBloom(art: HTMLElement, layer: SVGGElement, signal: AbortSignal) {
  let bands: SVGPathElement[] | undefined
  signal.addEventListener("abort", () => layer.replaceChildren(), { once: true })

  return (progress: number) => {
    const active = progress > 0 && progress < 1
    // There is a narrow slit down the middle of the closed mark.
    art.style.opacity = progress === 0 ? "0" : ""
    layer.style.display = active ? "" : "none"
    if (!active) {
      art.style.removeProperty("--focus-center")
      art.style.removeProperty("--focus-detail")
      return
    }

    const { detail, cover, center } = bloomFrame(progress)
    art.style.setProperty("--focus-center", String(center))
    art.style.setProperty("--focus-detail", String(detail))

    // Defer even the vector paths until the ribbons part. A direct link
    // to the finished hero never needs them.
    if (!bands) {
      bands = bloomRows().map(d => {
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
        path.setAttribute("d", d)
        layer.appendChild(path)
        return path
      })
    }
    bands.forEach((path, i) => {
      const opacity = String(cover(i))
      if (path.style.opacity !== opacity) path.style.opacity = opacity
    })
  }
}
