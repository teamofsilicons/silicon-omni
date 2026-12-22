import { useId } from "react"
import { glyphs } from "./focusShimmer"

// Focus is a server component. Lay the marks out once on the same 240 × 96
// grid as the Accounts print. Only the color exchange and eyes track the pointer.
type Point = [number, number]
type Transform = (x: number, y: number) => Point
type Ink = string | ((x: number, y: number, grain: number) => string | null)
type Plate = {
  round: Map<string, string>
  square: Map<string, string>
  dust: Map<string, string>
  letters: string[]
  shimmer: number[][]
}
const pitch = 5

// Intersect each row with a single closed outline. These are the absolute
// commands in focusInk and Silicon, shared with the SVG hover clips.
function rowsOf(outline: string, transform: Transform) {
  const tokens = outline.match(/[A-Za-z]|-?\d+(?:\.\d+)?/g)!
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

export function tone(colors: string[], light: number, grain: number) {
  // The occasional jump to the opposite end of the palette gives the bright
  // squares in the shadows and the deep red pinpoints in the sunlight.
  const t = grain < .064 ? light * .2 : grain > .95 ? .72 + light * .28 : light + (grain - .5) * .29
  return colors[Math.round(Math.max(0, Math.min(t, 1)) * (colors.length - 1))]
}

export function matrix(seed: number, transform: Transform = (x, y) => [x, y]) {
  const cells = new Map<number, string>()
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function paint(outline: string, ink: Ink) {
    for (const [row, xs] of rowsOf(outline, transform)) {
      xs.sort((a, b) => a - b)
      for (let i = 0; i < xs.length; i += 2) {
        for (let col = Math.ceil(xs[i]); col < xs[i + 1]; col++) {
          const color = typeof ink === "string" ? ink : ink(col * pitch, row * pitch, random())
          if (color) cells.set(row * 240 + col, color)
        }
      }
    }
  }

  function print(roundness: (x: number) => number): Plate {
    const density = .073
    // A short stroke with a round or square cap produces one whole mark.
    // Pack all marks of the same color and shape into a single path.
    const round = new Map<string, string>(), square = new Map<string, string>()
    const letters = ["", "", ""]
    const shimmer: number[][] = [[], []]
    const dust = new Map<string, string>()
    for (const [slot, color] of cells) {
      const col = slot % 240, row = Math.floor(slot / 240)
      const x = col * pitch, y = row * pitch
      const strokes = random() < roundness(x) ? round : square
      strokes.set(color, (strokes.get(color) ?? "") + "M" + col + " " + row + "h.01")
      const detail = random()
      if (detail < density + .115) {
        const rgb = parseInt(color.slice(1), 16)
        const light = .3 * (rgb >> 16) + .59 * (rgb >> 8 & 255) + .11 * (rgb & 255)
        const group = light < 146 ? 0 : 1
        if (detail < density && light < 232) letters[group] += "M" + x + " " + y + glyphs[Math.floor(random() * glyphs.length)]
        else if (light < 215) shimmer[group].push(slot)
      }
      if (random() < .145) {
        const dx = Math.round((random() - .5) * 25), dy = Math.round((random() - .5) * 25)
        if (!cells.has(slot + dx + dy * 240) && col + dx > 1 && col + dx < 239 && row + dy > 1 && row + dy < 95) {
          if (random() < .13) {
            letters[2] += "M" + (x + pitch * dx) + " " + (y + pitch * dy) + glyphs[Math.floor(random() * glyphs.length)]
          } else {
            dust.set(color, (dust.get(color) ?? "") + "M" + (col + dx) + " " + (row + dy) + "h.01")
          }
        }
      }
    }
    return { round, square, dust, letters, shimmer }
  }
  return { paint, print }
}

function strokes(paths: Map<string, string>) {
  return Array.from(paths, ([color, d]) => <path key={color} stroke={color} d={d}/>)
}

export function FocusMatrix({ plate }: { plate: Plate }) {
  const id = useId()
  const dots = id + "dots", tiles = id + "tiles"
  return <g fill="none">
    <g transform="scale(5)">
      <g className="focus-detail" strokeLinecap="square" strokeWidth=".44" strokeOpacity=".38">{strokes(plate.dust)}</g>
      {/* Tint the paper around the dots with their own ink, including along the edges. */}
      <g className="focus-detail" strokeLinecap="round">
        {[dots, tiles].map(key => <g key={key}>
          <use href={"#" + key} strokeWidth="2.55" opacity=".045"/>
          <use href={"#" + key} strokeWidth="1.6" opacity=".14"/>
        </g>)}
      </g>
      <g className="focus-round" strokeLinecap="round" strokeWidth="1.01">
        <g id={dots}>{strokes(plate.round)}</g>
      </g>
      <g className="focus-square" strokeLinecap="square" strokeWidth=".965">
        <g id={tiles}>{strokes(plate.square)}</g>
      </g>
    </g>
    <g className="focus-detail" strokeWidth=".56" strokeLinecap="round" strokeLinejoin="round">
      {plate.letters.map((d, i) => d && <path key={i} stroke={["#fffbea", "#16193e", "#485078"][i]}
        opacity={i === 2 ? ".5" : ".68"} d={d}/>)}
    </g>
    {plate.shimmer.map((slots, i) => slots.length > 0 &&
      <g key={i} data-hover="" data-cells={slots.join(" ")} stroke={i ? "#162050" : "#fffaec"}
        strokeLinejoin="round" transform="scale(1.666667)"/>)}
  </g>
}
