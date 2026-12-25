import { carry, lift, type Place, type Scene } from "./motion"

// Prints an ordinary SVG drawing as colored marks on the same 5-unit grid as
// the Accounts birds. Each top-level <g data-mark> in the file is one layer.
//   data-mark   dot, square, triangle, bar or diamond
//   data-name   what the pointer is over. Several layers can share a name
//   data-lend   named layers whose marks surface here around the pointer
//   data-when, data-until   show or hide the layer while a named one is pointed at
//   data-plain  keep every mark solid, for eyes and other small features
//   data-blink  show the layer for a moment every few seconds
//   data-part   layers that move together, apart from the rest of the drawing
//     data-to="dx dy lift" data-by="name"   the part pours there while name is pointed at
//     data-string="x1 y1 x2 y2"             the part floats, tied from x1 y1 to the part named basket
const cols = 240, rows = 96, cell = 5
const reach = 108
const glyphs = "1:XC%/S#0i@=|408>"

export const marks = {
  dot: "M-2.55 0a2.55 2.55 0 1 0 5.1 0a2.55 2.55 0 1 0-5.1 0Z",
  square: "M-2.42-2.42h4.84v4.84h-4.84Z",
  triangle: "M0-3.1L3.1 2.5H-3.1Z",
  bar: "M-1.45-2.8h2.9v5.6h-2.9Z",
  diamond: "M0-3.3L3.3 0L0 3.3L-3.3 0Z",
}
type Mark = keyof typeof marks
type RGB = [number, number, number]
type Layer = {
  mark: Mark; name: string; lend: string[]; when: string[]; until: string[]; plain: boolean; blink: boolean
  part: string; to: number[]; by: string; string: number[]; pixels: Uint8ClampedArray; show: number
}
type Lent = { mark: Mark; ink: string }
export type Cell = {
  x: number; y: number; grain: number; chance: number; glyph: string; lending: boolean; pick: number; heat: number
  phase: number; rate: number; finish: number
  faces: { layer: Layer; rgb: RGB; alpha: number }[]
}
type Dust = { x: number; y: number; size: number; alpha: number; ink: string; round: boolean; glyph: string }
export type Part = {
  name: string; to: number[]; by: string; string: number[]; ink: string
  cells: Cell[]; still: Cell[]; moving: Cell[]; borrowing: Cell[]; at: Map<number, Cell>; dust: Dust[]
  sheet: HTMLCanvasElement; box: [number, number, number, number]
  x: number; y: number; place?: (c: Cell) => Place
}

const names = (group: Element, key: string) => (group.getAttribute(key) ?? "").split(/\s+/).filter(Boolean)
const numbers = (group: Element, key: string) => names(group, key).map(Number)
const css = (rgb: number[]) => "rgb(" + rgb.map(Math.round).join(" ") + ")"

async function loadLayers(src: string, signal: AbortSignal): Promise<Layer[]> {
  const response = await fetch(src, { signal })
  if (!response.ok) throw new Error("Missing artwork " + src)
  const root = new DOMParser().parseFromString(await response.text(), "image/svg+xml").documentElement
  return Promise.all(Array.from(root.children).filter(child => child.hasAttribute("data-mark")).map(async group => {
    const sheet = root.cloneNode(false) as Element
    sheet.setAttribute("width", String(cols))
    sheet.setAttribute("height", String(rows))
    for (const defs of root.querySelectorAll(":scope > defs")) sheet.append(defs.cloneNode(true))
    sheet.append(group.cloneNode(true))
    const image = new Image()
    image.src = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(sheet))
    await image.decode()
    const pen = Object.assign(document.createElement("canvas"), { width: cols, height: rows }).getContext("2d")!
    pen.drawImage(image, 0, 0, cols, rows)
    const when = names(group, "data-when")
    return {
      mark: group.getAttribute("data-mark") as Mark, name: group.getAttribute("data-name") ?? "",
      lend: names(group, "data-lend"), when, until: names(group, "data-until"),
      plain: group.hasAttribute("data-plain"), blink: group.hasAttribute("data-blink"),
      part: group.getAttribute("data-part") ?? "", to: numbers(group, "data-to"), by: group.getAttribute("data-by") ?? "",
      string: numbers(group, "data-string"), pixels: pen.getImageData(0, 0, cols, rows).data,
      show: when.length || group.hasAttribute("data-blink") ? 0 : 1,
    }
  }))
}

// A few cells jump deeper or lighter. Curving the color keeps deep cream golden instead of gray.
function shade(rgb: RGB, grain: number): RGB {
  if (grain < .035) return rgb.map(v => 255 * (v / 255) ** 1.5) as RGB
  if (grain > .97) return rgb.map(v => v + (255 - v) * .36) as RGB
  return rgb.map(v => Math.min(255, v * (1 + (grain - .5) * .14))) as RGB
}

const changes = ({ faces }: Cell) => faces.some(({ layer }) => layer.when.length || layer.until.length || layer.blink)

const light = (rgb: RGB) => rgb[0] * .3 + rgb[1] * .59 + rgb[2] * .11

function compose(layers: Layer[], index: number): Part {
  let seed = 682 + index * 7919
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  // Letters gather in loose patches, as they do in the Accounts print.
  const field = Array.from({ length: 27 * 13 }, random)
  const patch = (col: number, row: number) => {
    const u = col / 9.3, v = row / 7.9, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j
    const at = (x: number, y: number) => field[x + y * 27]
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b
  }
  const at = new Map<number, Cell>()
  for (let slot = 0; slot < cols * rows; slot++) {
    const faces: Cell["faces"] = []
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i], pixel = slot * 4, alpha = layer.pixels[pixel + 3] / 255
      if (alpha < .3) continue
      faces.push({ layer, rgb: [layer.pixels[pixel], layer.pixels[pixel + 1], layer.pixels[pixel + 2]], alpha: Math.min(1, alpha * 1.25) })
      if (!layer.when.length && !layer.until.length && !layer.blink) break
    }
    const roll = Array.from({ length: 8 }, random)
    if (!faces.length) continue
    const col = slot % cols, row = Math.floor(slot / cols)
    const letters = .035 + .3 * Math.max(0, patch(col, row) - .42)
    // 0 solid, 1 letter on a tint, 2 letter on solid ink, 3 the other shape, 4 faded
    const pale = light(faces[0].rgb) > 200
    const finish = roll[2] < letters * (pale ? .3 : .6) ? 1 : pale && roll[2] < letters ? 0 : roll[2] < letters ? 2 : roll[2] > .972 ? 3 : roll[2] > .94 ? 4 : 0
    at.set(slot, {
      x: col * cell + cell / 2, y: row * cell + cell / 2, faces, heat: 0, finish,
      grain: roll[0], chance: .02 + roll[1] * .96, glyph: glyphs[Math.floor(roll[3] * glyphs.length)],
      lending: roll[4] < .26, pick: roll[5], phase: roll[6] * 32, rate: .24 + roll[7] * .063,
    })
  }
  const dust: Dust[] = []
  for (const [slot, { x, y, faces: [{ rgb, layer }] }] of at) {
    if (layer.when.length || layer.blink || layer.plain || random() > .075) continue
    const angle = random() * Math.PI * 2, far = 1.5 + 15 * random() ** 2.2
    const dx = Math.round(Math.cos(angle) * far), dy = Math.round(Math.sin(angle) * far)
    const col = slot % cols + dx, row = Math.floor(slot / cols) + dy
    if (col < 1 || col > cols - 2 || row < 1 || row > rows - 2 || at.has(slot + dx + dy * cols)) continue
    const fade = 1 - far / 22
    dust.push({
      x: x + dx * cell + (random() - .5) * 3, y: y + dy * cell + (random() - .5) * 3, size: .8 + random() * 2.4 * fade,
      alpha: (.25 + random() * .6) * fade, ink: css(rgb), round: layer.mark === "dot",
      glyph: random() < .2 ? glyphs[Math.floor(random() * glyphs.length)] : "",
    })
  }
  const cells = [...at.values()], xs = cells.map(c => c.x), ys = cells.map(c => c.y)
  const strong = layers.find(layer => layer.string.length) && cells.map(c => c.faces[0].rgb)
    .sort((a, b) => Math.max(...b) - Math.min(...b) - Math.max(...a) + Math.min(...a))[0]
  const { part: name, to, by, string } = layers.find(({ to, string }) => to.length || string.length) ?? layers[0]
  return {
    name, to, by, string, ink: strong ? css(strong) : "", at, cells, dust,
    still: cells.filter(c => !changes(c)), moving: cells.filter(changes),
    borrowing: cells.filter(c => c.lending && c.faces.some(({ layer }) => layer.lend.length)),
    sheet: document.createElement("canvas"), x: 0, y: 0,
    box: [Math.min(...xs) - 90, Math.min(...ys) - 90, Math.max(...xs) + 90, Math.max(...ys) + 90],
  }
}

// Borrow the strongest colors of the layers a mark comes from.
function lenders(layers: Layer[]) {
  const inks = new Map<string, Lent[]>()
  for (const { name, mark, plain, pixels } of layers) {
    if (!name || plain) continue
    const found: { ink: string; punch: number }[] = []
    for (let at = 0; at < pixels.length; at += 12) {
      if (pixels[at + 3] < 200) continue
      const rgb = [pixels[at], pixels[at + 1], pixels[at + 2]]
      found.push({ ink: css(rgb), punch: Math.max(...rgb) - Math.min(...rgb) })
    }
    found.sort((a, b) => b.punch - a.punch)
    const strong = found.slice(0, Math.ceil(found.length * .35)).map(({ ink }) => ({ mark, ink }))
    inks.set(name, [...inks.get(name) ?? [], ...strong])
  }
  return inks
}

export function bindMosaic(canvas: HTMLCanvasElement, src: string, live: boolean, calm = false) {
  const controller = new AbortController()
  const { signal } = controller
  const ctx = canvas.getContext("2d")!
  const paths = Object.fromEntries(Object.entries(marks).map(([key, d]) => [key, new Path2D(d)])) as Record<Mark, Path2D>
  let layers: Layer[] = [], parts: Part[] = []
  let inks = new Map<string, Lent[]>()
  let moves: ((scene: Scene) => boolean)[] = [], strings: ((pen: CanvasRenderingContext2D) => void) | undefined
  let frame = 0, timer = 0, last = 0, scale = 1
  let over = false, visible = true, x = 0, y = 0, active = ""

  const top = (c: Cell) => c.faces.find(({ layer }) => layer.show > c.chance)

  function stamp(pen: CanvasRenderingContext2D, mark: Mark, cx: number, cy: number) {
    pen.translate(cx, cy)
    pen.fill(paths[mark])
    pen.translate(-cx, -cy)
  }
  function tile(pen: CanvasRenderingContext2D, c: Cell, alpha: number) {
    pen.globalAlpha = alpha
    pen.fillRect(c.x - cell / 2, c.y - cell / 2, cell, cell)
  }
  function print(pen: CanvasRenderingContext2D, c: Cell) {
    const face = top(c)
    if (!face) return
    const { mark, plain } = face.layer, { alpha } = face
    const rgb = plain ? face.rgb : shade(face.rgb, c.grain), ink = css(rgb)
    const finish = plain || alpha < .9 ? 0 : c.finish
    pen.fillStyle = ink
    if (finish === 1 || finish === 2) {
      if (finish === 1) tile(pen, c, .3)
      else {
        pen.globalAlpha = 1
        stamp(pen, "square", c.x, c.y)
        pen.fillStyle = light(rgb) > 135 ? "#162050" : "#fffaec"
      }
      pen.globalAlpha = finish === 1 ? 1 : .92
      pen.fillText(c.glyph, c.x, c.y + .3)
    } else {
      // Marks that leave gaps sit on a tint of their own ink.
      if (finish || (mark !== "square" && mark !== "dot")) tile(pen, c, (finish ? .34 : .45) * alpha)
      pen.globalAlpha = finish === 4 ? .5 : alpha
      stamp(pen, finish === 3 ? mark === "dot" ? "square" : "dot" : mark, c.x, c.y)
    }
    pen.globalAlpha = 1
  }
  // A mark in flight keeps its color and shape. Everything else about it can change.
  function fly(pen: CanvasRenderingContext2D, c: Cell, { x, y, size, turn, alpha }: Place) {
    const face = top(c)
    if (!face || alpha <= 0) return
    pen.save()
    pen.translate(c.x + x, c.y + y)
    pen.rotate(turn)
    pen.scale(size, size)
    pen.globalAlpha = alpha
    pen.fillStyle = css(shade(face.rgb, c.grain))
    pen.fill(paths[face.layer.mark])
    pen.restore()
  }
  function setup(pen: CanvasRenderingContext2D, dx = 0, dy = 0) {
    pen.setTransform(scale, 0, 0, scale, dx * scale, dy * scale)
    pen.font = "500 5.9px ui-monospace, Menlo, monospace"
    pen.textAlign = "center"
    pen.textBaseline = "middle"
  }

  function printSheets() {
    const width = Math.min(3600, Math.round(canvas.clientWidth * devicePixelRatio))
    if (!parts.length || !width) return
    canvas.width = width
    canvas.height = Math.round(width * .4)
    scale = width / 1200
    for (const { sheet, box: [left, up, right, down], dust, still } of parts) {
      sheet.width = Math.ceil((right - left) * scale)
      sheet.height = Math.ceil((down - up) * scale)
      const pen = sheet.getContext("2d")!
      setup(pen, -left, -up)
      for (const { x, y, size, alpha, ink, round, glyph } of dust) {
        pen.globalAlpha = alpha
        pen.fillStyle = ink
        if (glyph) pen.fillText(glyph, x, y)
        else if (round) { pen.beginPath(); pen.arc(x, y, size / 2, 0, 7); pen.fill() }
        else pen.fillRect(x, y, size, size)
      }
      pen.globalAlpha = 1
      for (const c of still) print(pen, c)
      // Let the ink bleed a little into the paper.
      pen.setTransform(1, 0, 0, 1, 0, 0)
      pen.globalCompositeOperation = "destination-over"
      pen.globalAlpha = .36
      pen.filter = "blur(" + 4.5 * scale + "px)"
      pen.drawImage(sheet, 0, 0)
    }
    queue()
  }

  function draw(now: number) {
    frame = 0
    if (!parts.length || signal.aborted) return
    const delta = Math.min(65, now - last), t = now / 1000
    last = now
    let changing = false
    for (const layer of layers) {
      const target = layer.blink ? Number(live && t % 5.3 < .15)
        : layer.when.length ? Number(layer.when.includes(active)) : layer.until.length ? Number(!layer.until.includes(active)) : 1
      if (layer.show === target) continue
      layer.show += (target - layer.show) * (1 - Math.exp(-delta / (layer.blink ? 24 : 130)))
      if (Math.abs(target - layer.show) < .015) layer.show = target
      else changing = true
    }
    for (const move of moves) changing = move({ t, delta, active, live, calm }) || changing
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    setup(ctx)
    strings?.(ctx)
    for (const part of parts) {
      setup(ctx, part.x, part.y)
      if (part.place) {
        for (const c of part.cells) fly(ctx, c, part.place(c))
        continue
      }
      ctx.drawImage(part.sheet, part.box[0], part.box[1], part.sheet.width / scale, part.sheet.height / scale)
      for (const c of part.moving) {
        // The sheet has no ink bleeding under these marks, so close the hairlines between them.
        const face = top(c)
        if (!face) continue
        ctx.fillStyle = css(face.rgb)
        tile(ctx, c, .5 * face.alpha)
        print(ctx, c)
      }
      if (live) for (const c of part.still) {
        if (c.chance > .13) continue
        const cycle = t * c.rate + c.phase, phase = cycle % 1
        if (phase >= .34 || c.faces[0].layer.plain || light(c.faces[0].rgb) > 200) continue
        const { rgb } = c.faces[0], idle = Math.sin(phase * Math.PI / .34) ** 2
        ctx.fillStyle = css(rgb)
        tile(ctx, c, idle * .6)
        ctx.globalAlpha = idle * .8
        ctx.fillStyle = light(rgb) > 145 ? "#162050" : "#fffaec"
        ctx.fillText(glyphs[Math.floor(cycle) % glyphs.length], c.x, c.y + .3 - idle * .9)
      }
      for (const c of part.borrowing) {
        const away = (c.x + part.x - x) ** 2 + (c.y + part.y - y) ** 2
        const target = over ? Math.max(0, 1 - away / reach ** 2) ** 2 : 0
        c.heat += (target - c.heat) * (1 - Math.exp(-delta / (target > c.heat ? 63 : 292)))
        if (Math.abs(target - c.heat) > .006) changing = true
        if (c.heat < .006) continue
        const pool = top(c)?.layer.lend.flatMap(name => inks.get(name) ?? [])
        if (!pool?.length) continue
        const { mark, ink } = pool[Math.floor(c.pick * pool.length)]
        ctx.fillStyle = "white"
        tile(ctx, c, Math.min(1, c.heat * 1.4))
        ctx.fillStyle = ink
        stamp(ctx, mark, c.x, c.y)
      }
      ctx.globalAlpha = 1
    }
    clearTimeout(timer)
    if (changing || (live && strings)) queue()
    else if (live) timer = window.setTimeout(queue, 80)
  }
  function queue() { if (!frame && visible && !signal.aborted) frame = requestAnimationFrame(draw) }

  // Small gaps in a drawing should not count as leaving it.
  const reached = (part: Part, dx: number, dy: number) => {
    const slot = Math.floor((x - dx) / cell) + Math.floor((y - dy) / cell) * cols
    return [0, 2, -2, 2 * cols, -2 * cols].map(step => part.at.get(slot + step)).find(c => c && top(c))
  }
  function under() {
    for (const part of [...parts].reverse()) {
      // The place a part pours into counts as whatever calls it there, empty or not.
      if (part.to.length) {
        if (reached(part, part.to[0], part.to[1])) return part.by
        if (part.place || part.x || part.y) continue
      }
      const c = reached(part, part.x, part.y), layer = c && top(c)!.layer
      if (layer) return layer.when.includes(active) ? active : layer.name
    }
    return ""
  }
  function move(e: PointerEvent) {
    x = e.offsetX * 1200 / canvas.clientWidth
    y = e.offsetY * 480 / canvas.clientHeight
    over = true
    active = under()
    queue()
  }
  function leave(e: PointerEvent) {
    // Lifting a finger also counts as leaving. Keep what a tap did until the next one.
    if (e.type === "pointerleave" && e.pointerType === "touch") return
    over = false
    active = ""
    queue()
  }
  canvas.addEventListener("pointermove", move, { signal })
  canvas.addEventListener("pointerdown", move, { signal })
  canvas.addEventListener("pointerleave", leave, { signal })
  canvas.addEventListener("pointercancel", leave, { signal })

  const size = new ResizeObserver(printSheets)
  const seen = new IntersectionObserver(entries => {
    visible = entries.at(-1)!.isIntersecting
    if (!visible) return
    queue()
    if (layers.length || canvas.dataset.loading) return
    canvas.dataset.loading = ""
    loadLayers(src, signal).then(found => {
      if (signal.aborted) return
      layers = found
      parts = [...new Set(layers.map(({ part }) => part))].map((name, i) => compose(layers.filter(({ part }) => part === name), i))
      inks = lenders(layers)
      moves = parts.filter(({ to }) => to.length).map(carry)
      if (parts.some(({ string }) => string.length)) {
        const rig = lift(parts)
        moves.push(rig.update)
        strings = rig.strings
      }
      size.observe(canvas)
      canvas.dataset.ready = ""
    }).catch(error => { if (!signal.aborted) console.error(error) })
  }, { rootMargin: "400px" })
  seen.observe(canvas)

  return () => {
    controller.abort()
    delete canvas.dataset.loading
    seen.disconnect()
    size.disconnect()
    cancelAnimationFrame(frame)
    clearTimeout(timer)
  }
}
