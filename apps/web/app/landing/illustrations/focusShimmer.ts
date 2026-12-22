// A few letters and figures drawn as strokes so the SVG is font-independent.
export const glyphs = [
  "m-1-1v-.5l1-.5v4m-1 0h2", "m-1-1.7 2 3.4m0-3.4-2 3.4",
  "m-1.2 2 2.4-4", "m-1.2-1.4 2.4 1.4-2.4 1.4", "m-1.3-.7h2.6m-2.6 1.4h2.6",
  "m-1-2v2h2m-.5-1v3", "m0-2q-1.2 0-1.2 2t1.2 2 1.2-2-1.2-2m-1 3 2-2",
  "m-.3-2-.6 4m2-4-.6 4m-2-2.7h3m-3 1.5h3", "m0-1h.1m-.1 2h.1",
  "m1-1.6q-2.2-1.1-2.2 1.6t2.2 1.6", "m-1 0h2m-1-1v2",
]

// Each mark has its own clock. A new character enters only when the old
// one has faded away. Positions stay registered to the printed 5-unit grid.
export function shimmerMarks(slots: number[]) {
  let seed = 682 + (slots[0] ?? 0)
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  return slots.map(slot => ({
    at: "M" + (slot % 240 * 3) + " " + (Math.floor(slot / 240) * 3),
    phase: random() * 32,
    rate: .24 + random() * .063,
  }))
}

const levels = 6

export function shimmerFrame(marks: ReturnType<typeof shimmerMarks>, seconds: number) {
  // Two levels of ink on the cell itself, then the finer glyph strokes.
  const paths = Array<string>(2 + levels).fill("")
  for (const mark of marks) {
    const cycle = seconds * mark.rate + mark.phase
    const phase = cycle % 1
    if (phase >= .34) continue
    const light = Math.round(levels * Math.sin(phase * Math.PI / .34) ** 2)
    if (!light) continue
    if (light >= 2) paths[light >= 5 ? 1 : 0] += mark.at + "h.01"
    paths[light + 1] += mark.at + glyphs[Math.floor(cycle) % glyphs.length]
  }
  return paths
}

function shimmerLayer(layer: SVGGElement) {
  const marks = shimmerMarks(layer.dataset.cells!.split(" ").map(Number))
  const paths = Array.from({ length: levels + 2 }, (_, i) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
    const cell = i < 2
    path.setAttribute("stroke-width", cell ? "2.7" : ".48")
    path.setAttribute("stroke-linecap", cell ? "square" : "round")
    path.setAttribute("opacity", String(cell ? .11 * (i + 1) : .13 * (i - 1)))
    if (!cell) path.setAttribute("transform", "translate(0 " + (-.09 * (i - 1)) + ")")
    layer.appendChild(path)
    return path
  })
  return (seconds: number) => {
    const frame = shimmerFrame(marks, seconds)
    paths.forEach((path, i) => path.setAttribute("d", frame[i]))
  }
}

export function bindFocusShimmer(svg: SVGSVGElement, signal: AbortSignal) {
  const layers = Array.from(svg.querySelectorAll<SVGGElement>("[data-cells]"))
  let pens: ReturnType<typeof shimmerLayer>[] | undefined
  let timer: number | undefined

  function paint() {
    const seconds = performance.now() / 1000
    pens?.forEach(draw => draw(seconds))
  }
  function stop() {
    window.clearInterval(timer)
    timer = undefined
  }
  signal.addEventListener("abort", () => {
    stop()
    layers.forEach(layer => layer.replaceChildren())
  }, { once: true })

  // The same cadence as Accounts. Keep this independent of pointer frames.
  return (live: boolean) => {
    if (!live) stop()
    else if (timer === undefined) {
      pens ??= layers.map(shimmerLayer)
      paint()
      timer = window.setInterval(paint, 80)
    }
  }
}
