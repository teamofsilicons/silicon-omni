import { smooth, unit } from "../motion"

const glyphs = "1:XC%/S#0i@=|0408>"
const width = 1200, height = 480, cell = 5
const glyphSize = 40
const pixel = 5.35
const bloomEnd = .8
const eyes = [[504, 215.5], [731, 197]]

// Sample the existing print once. Weight the ink more than the paper between
// its original dots so fine threads and the two long tails stay visible.
function pigment(data: Uint8ClampedArray, x: number, y: number) {
  let r = 0, g = 0, b = 0, weight = 0, coverage = 0
  for (let row = y; row < y + cell; row++) {
    for (let col = x; col < x + cell; col++) {
      const i = 4 * (row * width + col)
      const depth = (255 - Math.min(data[i], data[i + 1], data[i + 2])) / 255
      const w = depth * depth
      r += data[i] * w
      g += data[i + 1] * w
      b += data[i + 2] * w
      weight += w
      coverage += depth
    }
  }
  if (weight < .18) return
  // Restore a little of the contrast lost to the white gaps between cells.
  const tone = (channel: number) => Math.round(Math.max(0, Math.min(255, (channel / weight - 128) * 1.15 + 122)))
  return { r: tone(r), g: tone(g), b: tone(b), coverage: coverage / cell ** 2 }
}

function sample(image: HTMLImageElement) {
  const alphabet = document.createElement("canvas")
  alphabet.width = width
  alphabet.height = height
  const pen = alphabet.getContext("2d")
  if (!pen) return
  pen.drawImage(image, 0, 0, width, height)
  const { data } = pen.getImageData(0, 0, width, height)
  const marks = [], letters = [], exchange = []
  // Seed the scatter so the marks stay in place between visits.
  let seed = 682
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  for (let i = 0; i < width * height / cell ** 2; i++) {
    const x = (i * cell % width) + cell / 2, y = Math.floor(i * cell / width) * cell + cell / 2
    const color = pigment(data, x - cell / 2, y - cell / 2)
    if (!color) continue
    const { r, g, b, coverage } = color
    const phase = random() * 32, rate = .24 + random() * .063
    const grain = random(), shade = random()
    // Red dots on the left, blue squares on the right. Mix both in the braid.
    const round = y > 240 && x > 478 && x < 700 ? r > b : x < 610
    const size = cell * (.32 + .66 * smooth(coverage, 0, .31))
    const delay = Math.hypot((x - 612) * .92, y - 258) / 530 + .16 * random()
    const ink = `rgb(${r} ${g} ${b})`
    marks.push({ x, y, round, size, ink, delay, alpha: i * 4 + 3 })
    if (coverage < .19 || eyes.some(([cx, cy]) => Math.hypot(cx - x, cy - y) < 9)) continue
    if (grain <= .13) {
      const swap = round ? (shade > .73 ? "#45d6ff" : "#1549ef") : (shade > .73 ? "#ffba26" : "#ff5021")
      exchange.push({ x, y, blue: round, ink: swap, heat: 0 })
    }
    if (random() < .16) letters.push({
      x, y, phase, rate, ink,
      row: r * .3 + g * .59 + b * .11 > 145 ? 0 : glyphSize,
    })
  }
  // Rasterize the alphabet once so the first live frame never has to shape text.
  alphabet.width = glyphs.length * glyphSize
  alphabet.height = 2 * glyphSize
  pen.scale(glyphSize / 10, glyphSize / 10)
  pen.textAlign = "center"
  pen.textBaseline = "middle"
  pen.font = "500 8.5px " + getComputedStyle(image).getPropertyValue("--mono")
  for (let i = 0; i < glyphs.length; i++) {
    pen.fillStyle = "#162050"
    pen.fillText(glyphs[i], 10 * i + 5, 5)
    pen.fillStyle = "#fffaec"
    pen.fillText(glyphs[i], 10 * i + 5, 15)
  }
  return { marks, letters, exchange, alphabet }
}

export function bindDuet(art: HTMLElement, signal: AbortSignal) {
  const image = art.querySelector("img")!
  const [paper, bloom, canvas, lettering] = art.querySelectorAll("canvas")
  const print = paper.getContext("2d")
  const veil = bloom.getContext("2d")
  bloom.width = width / cell
  bloom.height = height / cell
  const mask = veil?.createImageData(bloom.width, bloom.height)
  mask?.data.fill(255)
  const ctx = canvas.getContext("2d")
  const letters = lettering.getContext("2d")
  let points: ReturnType<typeof sample>
  let preparing = false
  let progress = -1
  let over = false, x = 0, y = 0
  let frame = 0, timer = 0, last = 0, holdUntil = 0

  // Scroll changes only one alpha per mark. The full resolution ink stays
  // still under the grid and needs to be drawn only on load or resize.
  function reveal() {
    if (!veil || !mask || !points || progress < 0) return
    bloom.style.opacity = String(1 - smooth(progress, .59, bloomEnd))
    if (progress >= bloomEnd) return
    const edge = (progress - .04) * 1.58
    for (const p of points.marks) {
      const opacity = 1 - (1 - unit((edge - p.delay) / .27)) ** 3
      mask.data[p.alpha] = 255 * (1 - opacity ** 2)
    }
    veil.putImageData(mask, 0, 0)
  }

  function queue() {
    if (!frame && progress >= bloomEnd) frame = requestAnimationFrame(exchange)
  }

  function exchange(now: number) {
    frame = 0
    if (!ctx || !points || progress < bloomEnd) return
    const active = over || now < holdUntil
    const delta = Math.min(65, now - last)
    last = now
    ctx.clearRect(0, 0, width, height)
    const attack = 1 - Math.exp(-delta / 63), decay = 1 - Math.exp(-delta / 292)
    let changing = false
    for (const p of points.exchange) {
      const distanceSq = (p.x - x) ** 2 + (p.y - y) ** 2
      const target = active ? Math.max(0, 1 - distanceSq / 84 ** 2) ** 2 : 0
      p.heat += (target - p.heat) * (target > p.heat ? attack : decay)
      if (Math.abs(target - p.heat) > .006) changing = true
      if (p.heat < .006) continue
      ctx.globalAlpha = Math.min(1, p.heat * 1.32)
      ctx.fillStyle = p.ink
      if (p.blue) ctx.fillRect(p.x - pixel / 2, p.y - pixel / 2, pixel, pixel)
      else {
        ctx.beginPath()
        ctx.arc(p.x, p.y, pixel / 2, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    if (changing || now < holdUntil) queue()
  }

  // A moving pointer should never redraw the lettering at the display's refresh rate.
  function shimmer() {
    if (!letters || !points || progress < bloomEnd) return
    const t = performance.now() / 1000
    letters.clearRect(0, 0, width, height)
    for (const p of points.letters) {
      const cycle = t * p.rate + p.phase
      const phase = cycle % 1
      if (phase >= .34) continue
      const idle = Math.sin(phase * Math.PI / .34) ** 2
      const alpha = idle * .84
      if (alpha < .01) continue
      letters.globalAlpha = alpha * .75
      letters.fillStyle = p.ink
      letters.fillRect(p.x - cell / 2, p.y - cell / 2, cell, cell)
      letters.globalAlpha = alpha
      const col = Math.floor(cycle) % glyphs.length * glyphSize
      letters.drawImage(points.alphabet, col, p.row, glyphSize, glyphSize, p.x - 5, p.y - 5 - idle * .9, 10, 10)
    }
    timer = window.setTimeout(shimmer, 80)
  }

  function move(e: PointerEvent) {
    if (progress < bloomEnd) return
    queue()
    x = e.offsetX * width / canvas.clientWidth
    y = e.offsetY * height / canvas.clientHeight
    over = true
    if (e.type === "pointerdown" && e.pointerType === "touch") holdUntil = performance.now() + 240
  }

  function leave(e: PointerEvent) {
    over = false
    if (e.type === "pointercancel") holdUntil = 0
    queue()
  }

  // Size the print at rest so the scroll transform never reallocates canvases.
  function fitInk() {
    if (!points || !print) return
    const pixels = Math.min(3 * width, Math.round(art.clientWidth * window.devicePixelRatio))
    if (!pixels || (paper.width === pixels && art.hasAttribute("data-ready"))) return
    for (const layer of [print, ctx, letters]) {
      if (!layer) continue
      layer.canvas.width = pixels
      layer.canvas.height = Math.round(pixels * height / width)
      layer.scale(pixels / width, layer.canvas.height / height)
    }
    for (const p of points.marks) {
      print.fillStyle = p.ink
      if (p.round) {
        print.beginPath()
        print.arc(p.x, p.y, p.size / 2, 0, Math.PI * 2)
        print.fill()
      } else {
        print.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size)
      }
    }
    // Preserve the small highlights in the original eyes at full resolution.
    print.save()
    print.beginPath()
    for (const [cx, cy] of eyes) {
      print.moveTo(cx + 6.5, cy)
      print.arc(cx, cy, 6.5, 0, Math.PI * 2)
    }
    print.clip()
    print.drawImage(image, 0, 0, width, height)
    print.restore()
    reveal()
    art.setAttribute("data-ready", "")
  }

  function prepare() {
    if (preparing || progress < 0 || !image.complete || !image.naturalWidth) return
    preparing = true
    image.decode().then(() => {
      if (signal.aborted || !print || !veil || !ctx || !letters) return
      points = sample(image)
      fitInk()
      window.addEventListener("resize", fitInk, { signal })
      if (points && progress >= bloomEnd) {
        shimmer()
        if (over) queue()
      }
    }).catch(() => {
      // A resize can interrupt decode. The replacement source will fire load.
      preparing = false
    })
  }

  image.addEventListener("load", prepare, { signal })
  signal.addEventListener("abort", () => art.removeAttribute("data-ready"), { once: true })
  canvas.addEventListener("pointermove", move, { signal })
  canvas.addEventListener("pointerdown", move, { signal })
  canvas.addEventListener("pointerleave", leave, { signal })
  canvas.addEventListener("pointercancel", leave, { signal })

  return (entry: number) => {
    if (entry === progress) return
    const wasLive = progress >= bloomEnd
    progress = entry
    prepare()
    reveal()
    if (entry >= bloomEnd) {
      clearTimeout(timer)
      if (points) timer = window.setTimeout(shimmer, 80)
      return
    }
    if (wasLive) {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      frame = 0
      over = false
      holdUntil = 0
      if (points) for (const p of points.exchange) p.heat = 0
      ctx?.clearRect(0, 0, width, height)
      letters?.clearRect(0, 0, width, height)
    }
  }
}
