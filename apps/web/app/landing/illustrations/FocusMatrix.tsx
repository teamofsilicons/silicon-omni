import { useId } from "react"
import { glyphs } from "./focusShimmer"

// Focus is a server component. Lay the marks out once on the same 240 × 96
// grid as the Accounts print. The hover and click layers leave the plate intact.
type Point = [number, number]
type Transform = (x: number, y: number) => Point
export type Ink = string | ((x: number, y: number, grain: number) => string | null)
export type Plate = {
  round: Map<string, string>
  square: Map<string, string>
  dust: Map<string, string>
  letters: string[]
  shimmer: number[][]
  /** A part that rests in place can keep changing its marks like the rest of the print. */
  alive?: boolean
}
const pitch = 5

function emptyPlate(): Plate {
  return { round: new Map(), square: new Map(), dust: new Map(), letters: ["", "", ""], shimmer: [[], []] }
}

// Intersect each row with a single closed outline. These are the absolute
// commands in focusInk and Silicon, shared with the SVG hover clips.
function rowsOf(outline: string, transform: Transform) {
  const tokens = outline.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?|[A-Za-z]/g)!
  const rows = new Map<number, number[]>()
  if (tokens[0] !== "M" || tokens.at(-1) !== "Z") throw new Error("Expected a closed Focus outline")
  let index = 1, command = "L"
  const next = () => Number(tokens[index++])
  let x = next(), y = next()
  const start = transform(x, y)
  let last = start
  function line(point: Point) {
    const [x0, y0] = last, [x1, y1] = point
    for (let row = Math.ceil(Math.min(y0, y1) / pitch); row * pitch < Math.max(y0, y1); row++) {
      if (!rows.has(row)) rows.set(row, [])
      rows.get(row)!.push((x0 + (x1 - x0) * (row * pitch - y0) / (y1 - y0)) / pitch)
    }
    last = point
  }

  while (index < tokens.length - 1) {
    if (/[A-Za-z]/.test(tokens[index])) command = tokens[index++]
    if (command === "C" || command === "Q") {
      const x0 = x, y0 = y, cx = next(), cy = next()
      const dx = command === "C" ? next() : cx, dy = command === "C" ? next() : cy
      x = next()
      y = next()
      for (let i = 1; i <= 20; i++) {
        const t = i / 20, u = 1 - t
        const at = (a: number, b: number, c: number, d: number) => command === "C"
          ? u ** 3 * a + 3 * u * t * (u * b + t * c) + t ** 3 * d
          : u * u * a + 2 * u * t * b + t * t * d
        line(transform(at(x0, cx, dx, x), at(y0, cy, dy, y)))
      }
    } else if (command === "L" || command === "H" || command === "V") {
      if (command !== "V") x = next()
      if (command !== "H") y = next()
      line(transform(x, y))
    } else {
      throw new Error("Unsupported Focus outline command " + command)
    }
  }
  line(start)
  return rows
}

export function tone(colors: string[], light: number, grain: number, shadow = .064, highlight = .95) {
  // The occasional jump to the opposite end of the palette gives the bright
  // squares in the shadows and the deep red pinpoints in the sunlight.
  const t = grain < shadow ? light * .2 : grain > highlight ? .72 + light * .28 : light + (grain - .5) * .29
  return colors[Math.round(Math.max(0, Math.min(t, 1)) * (colors.length - 1))]
}

export function matrix(seed: number, transform: Transform = (x, y) => [x, y]) {
  const cells = new Map<number, string>()
  const parts = new Map<number, Plate>()
  let active: Plate | undefined

  // Mark the cells that should move together. Print them in the same pass as
  // the rest of the artwork so the original grain and ink stay in register.
  function part(draw: () => void, alive = false) {
    const plate = { ...emptyPlate(), alive }
    active = plate
    draw()
    active = undefined
    return plate
  }

  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function paint(outline: string, ink: Ink, project = transform) {
    for (const [row, xs] of rowsOf(outline, project)) {
      xs.sort((a, b) => a - b)
      for (let i = 0; i < xs.length; i += 2) {
        for (let col = Math.ceil(xs[i]); col < xs[i + 1]; col++) {
          const color = typeof ink === "string" ? ink : ink(col * pitch, row * pitch, random())
          if (!color) continue
          const slot = row * 240 + col
          if (color === "cut") cells.delete(slot)
          else cells.set(slot, color)
          if (active && color !== "cut") parts.set(slot, active)
          else if (parts.size) parts.delete(slot)
        }
      }
    }
  }

  function print(roundness: (x: number) => number, { density = .073, dustChance = .145 } = {}): Plate {
    // A short stroke with a round or square cap produces one whole mark.
    // Pack all marks of the same color and shape into a single path.
    const base = emptyPlate()
    for (const [slot, color] of cells) {
      const plate = parts.get(slot) ?? base
      const col = slot % 240, row = Math.floor(slot / 240)
      const x = col * pitch, y = row * pitch
      const strokes = random() < roundness(x) ? plate.round : plate.square
      strokes.set(color, (strokes.get(color) ?? "") + "M" + col + " " + row + "h.01")
      const detail = random()
      if (detail < density + .115) {
        const rgb = parseInt(color.slice(1), 16)
        const light = .3 * (rgb >> 16) + .59 * (rgb >> 8 & 255) + .11 * (rgb & 255)
        const group = light < 146 ? 0 : 1
        if (detail < density && light < 232) plate.letters[group] += "M" + x + " " + y + glyphs[Math.floor(random() * glyphs.length)]
        else if (light < 215 && (plate === base || plate.alive)) plate.shimmer[group].push(slot)
      }
      if (random() < dustChance) {
        const dx = Math.round((random() - .5) * 25), dy = Math.round((random() - .5) * 25)
        if (!cells.has(slot + dx + dy * 240) && col + dx > 1 && col + dx < 239 && row + dy > 1 && row + dy < 95) {
          if (random() < .13) {
            base.letters[2] += "M" + (x + pitch * dx) + " " + (y + pitch * dy) + glyphs[Math.floor(random() * glyphs.length)]
          } else {
            base.dust.set(color, (base.dust.get(color) ?? "") + "M" + (col + dx) + " " + (row + dy) + "h.01")
          }
        }
      }
    }
    return base
  }
  // Merge adjacent cells into a single strip per run. This keeps the hover
  // color inside the printed shapes, including gaps and overlapping contours.
  function silhouette(from: number, to: number) {
    let path = ""
    for (let row = 0; row < 96; row++) {
      for (let col = from; col < to;) {
        const start = col
        while (col < to && cells.has(row * 240 + col) && !parts.has(row * 240 + col)) col++
        if (start === col) col++
        else path += "M" + start + " " + row + "H" + col + "v1H" + start + "Z"
      }
    }
    return path
  }
  return { paint, print, silhouette, part }
}

function strokes(paths: Map<string, string>) {
  return Array.from(paths, ([color, d]) => <path key={color} stroke={color} d={d}/>)
}

export function FocusMatrix({ plate, illustrated = false }: { plate: Plate; illustrated?: boolean }) {
  const id = useId()
  const dots = id + "dots", tiles = id + "tiles"
  const letters = illustrated ? ["#fffbe3", "#111638", "#545479"] : ["#fffbea", "#16193e", "#485078"]
  return <g fill="none">
    <g transform="scale(5)">
      <g className="focus-detail" strokeLinecap="square" strokeWidth={illustrated ? .46 : .44}
        strokeOpacity={illustrated ? .42 : .38}>{strokes(plate.dust)}</g>
      {/* Tint the paper around the dots with their own ink, including along the edges. */}
      <g className="focus-detail" strokeLinecap="round">
        {[dots, tiles].map((key, i) => (i ? plate.square : plate.round).size > 0 && <g key={key}>
          <use href={"#" + key} strokeWidth={illustrated ? 2.4 : 2.55} opacity={illustrated ? .05 : .045}/>
          <use href={"#" + key} strokeWidth={illustrated ? 1.5 : 1.6} opacity={illustrated ? .17 : .14}/>
        </g>)}
      </g>
      {plate.round.size > 0 && <g className="focus-round" strokeLinecap="round" strokeWidth="1.01">
        <g id={dots}>{strokes(plate.round)}</g>
      </g>}
      {plate.square.size > 0 && <g className="focus-square" strokeLinecap="square" strokeWidth={illustrated ? .96 : .965}>
        <g id={tiles}>{strokes(plate.square)}</g>
      </g>}
    </g>
    <g className="focus-detail" strokeWidth={illustrated ? .62 : .56} strokeLinecap="round" strokeLinejoin="round">
      {plate.letters.map((d, i) => d && <path key={i} stroke={letters[i]}
        opacity={i === 2 ? (illustrated ? .44 : .5) : .68} d={d}/>)}
    </g>
    {plate.shimmer.map((slots, i) => slots.length > 0 &&
      <g key={i} data-hover="" data-cells={slots.join(" ")} stroke={i ? "#162050" : "#fffaec"}
        strokeLinejoin="round" transform="scale(1.666667)"/>)}
  </g>
}
