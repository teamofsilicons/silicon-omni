// Reuse the compact Mx yh.01 marks from FocusMatrix. Read the plate once on
// the first tap, avoiding a second set of coordinates in the server response.
const width = 240, height = 96
const inks = ["#ffedac", "#9cfaff", "#c52645", "#3042db"]
const svgNS = "http://www.w3.org/2000/svg"

export function indexMarks(grid: Uint8Array, d: string, stroke: string, square: boolean) {
  const rgb = parseInt(stroke.slice(1), 16)
  const light = .3 * (rgb >> 16) + .59 * (rgb >> 8 & 255) + .11 * (rgb & 255)
  const ink = 1 + Number(square) + (light > 146 ? 2 : 0)
  for (const mark of d.matchAll(/M(\d+) (\d+)h\.01/g)) grid[Number(mark[2]) * width + Number(mark[1])] = ink
}

function readPlate(svg: SVGSVGElement) {
  const grid = new Uint8Array(width * height)
  for (const path of svg.querySelectorAll(".focus-round path, .focus-square path")) {
    indexMarks(grid, path.getAttribute("d")!, path.getAttribute("stroke")!, !!path.closest(".focus-square"))
  }
  return grid
}

// Pack the wave into twelve concentric bands. A little unevenness in their
// timing keeps the marks distinct, especially in the solid parts of the print.
export function rippleBands(grid: Uint8Array, cx: number, cy: number) {
  const bands = Array.from({ length: 12 }, () => inks.map(() => ""))
  let hit = false
  for (let y = Math.max(0, cy - 24); y <= Math.min(height - 1, cy + 24); y++) {
    for (let x = Math.max(0, cx - 24); x <= Math.min(width - 1, cx + 24); x++) {
      const ink = grid[y * width + x]
      if (!ink) continue
      const distance = Math.hypot(x - cx, y - cy)
      if (distance <= 3) hit = true
      const grain = (x * 31 + y * 73 + x * y * 7) % 101
      const band = Math.floor((distance + grain / 52) / 2)
      if (band < bands.length && grain < 96 - band * 4) bands[band][ink - 1] += "M" + x + " " + y + "h.01"
    }
  }
  return hit ? bands : []
}

export function bindPixelRipple(art: HTMLElement, svg: SVGSVGElement, signal: AbortSignal) {
  const layer = svg.querySelector<SVGGElement>(".pixel-ripple")!
  let grid: Uint8Array | undefined
  let frame = 0

  function clear() {
    if (!frame) return
    cancelAnimationFrame(frame)
    frame = 0
    layer.replaceChildren()
  }

  function siliconCenter() {
    const box = svg.querySelector(".loom-eyes")!.getBoundingClientRect()
    return new DOMPoint(box.left + box.width / 2, box.top + box.height / 2)
  }

  function play(event?: MouseEvent) {
    if (!art.hasAttribute("data-live")) return
    const screen = layer.getScreenCTM()
    if (!screen) return
    const origin = event?.detail ? new DOMPoint(event.clientX, event.clientY) : siliconCenter()
    const point = origin.matrixTransform(screen.inverse())
    grid ??= readPlate(svg)
    const bands = rippleBands(grid, Math.round(point.x), Math.round(point.y))
    if (!bands.length) return
    clear()
    const groups = bands.map(paths => {
      const group = document.createElementNS(svgNS, "g")
      paths.forEach((d, i) => {
        if (!d) return
        const path = document.createElementNS(svgNS, "path")
        path.setAttribute("stroke", inks[i])
        path.setAttribute("stroke-linecap", i % 2 ? "square" : "round")
        path.setAttribute("d", d)
        group.append(path)
      })
      layer.append(group)
      return group
    })
    const start = performance.now()
    function paint(now: number) {
      const elapsed = now - start
      if (elapsed >= 490) return clear()
      groups.forEach((group, i) => {
        const t = (elapsed - i * 24) / 220
        const opacity = t <= 0 || t >= 1 ? 0 : Math.min(t * 5, (1 - t) * 1.25) * (.93 - i * .045)
        group.setAttribute("opacity", String(opacity))
      })
      frame = requestAnimationFrame(paint)
    }
    paint(start)
  }

  art.addEventListener("click", play, { signal })
  art.addEventListener("keydown", event => {
    if (!art.hasAttribute("data-live") || (event.key !== "Enter" && event.key !== " ")) return
    event.preventDefault()
    if (!event.repeat) play()
  }, { signal })

  function activate(live: boolean) {
    if (live) {
      art.setAttribute("role", "button")
      art.setAttribute("aria-label", svg.getAttribute("aria-label") + " Play a pixel ripple.")
      art.tabIndex = 0
    } else {
      art.removeAttribute("role")
      art.removeAttribute("aria-label")
      art.removeAttribute("tabindex")
      clear()
    }
  }
  signal.addEventListener("abort", () => activate(false), { once: true })
  return activate
}
