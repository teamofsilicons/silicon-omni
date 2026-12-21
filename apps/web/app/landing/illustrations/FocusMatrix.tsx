// Focus is a server component. Lay the marks out once on the same 240 × 96
// grid as the Accounts print. Only the color exchange and eyes track the pointer.
type Point = [number, number]
type Transform = (x: number, y: number) => Point
type Ink = string | ((x: number, y: number, grain: number) => string)
type Plate = {
  round: Map<string, string>
  square: Map<string, string>
  dust: Map<string, string>
  letters: string[]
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

// A few letters and figures drawn as strokes so the SVG is font-independent.
const glyphs = [
  "m-1-1v-.5l1-.5v4m-1 0h2", "m-1-1.7 2 3.4m0-3.4-2 3.4",
  "m-1.2 2 2.4-4", "m-1.2-1.4 2.4 1.4-2.4 1.4", "m-1.3-.7h2.6m-2.6 1.4h2.6",
  "m-1-2v2h2m-.5-1v3", "m0-2q-1.2 0-1.2 2t1.2 2 1.2-2-1.2-2m-1 3 2-2",
  "m-.3-2-.6 4m2-4-.6 4m-2-2.7h3m-3 1.5h3", "m0-1h.1m-.1 2h.1",
  "m1-1.6q-2.2-1.1-2.2 1.6t2.2 1.6", "m-1 0h2m-1-1v2",
]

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
          cells.set(row * 240 + col, typeof ink === "string" ? ink : ink(col * pitch, row * pitch, random()))
        }
      }
    }
  }

  function print(roundness: (x: number) => number, density = .105): Plate {
    // A short stroke with a round or square cap produces one whole mark.
    // Pack all marks of the same color and shape into a single path.
    const round = new Map<string, string>(), square = new Map<string, string>()
    const letters = ["", "", "", "", ""]
    const dust = new Map<string, string>()
    for (const [slot, color] of cells) {
      const col = slot % 240, row = Math.floor(slot / 240)
      const x = col * pitch, y = row * pitch
      const strokes = random() < roundness(x) ? round : square
      strokes.set(color, (strokes.get(color) ?? "") + "M" + col + " " + row + "h.01")
      if (random() < density) {
        const rgb = parseInt(color.slice(1), 16)
        const dark = .3 * (rgb >> 16) + .59 * (rgb >> 8 & 255) + .11 * (rgb & 255) < 146
        const group = (dark ? 0 : 1) + (random() < .35 ? 2 : 0)
        letters[group] += "M" + x + " " + y + glyphs[Math.floor(random() * glyphs.length)]
      }
      if (random() < .19) {
        const dx = Math.round((random() - .5) * 25), dy = Math.round((random() - .5) * 25)
        if (!cells.has(slot + dx + dy * 240) && col + dx > 1 && col + dx < 239 && row + dy > 1 && row + dy < 95) {
          if (random() < .13) {
            letters[4] += "M" + (x + pitch * dx) + " " + (y + pitch * dy) + glyphs[Math.floor(random() * glyphs.length)]
          } else {
            dust.set(color, (dust.get(color) ?? "") + "M" + (col + dx) + " " + (row + dy) + "h.01")
          }
        }
      }
    }
    return { round, square, dust, letters }
  }
  return { paint, print }
}

function strokes(paths: Map<string, string>) {
  return Array.from(paths, ([color, d]) => <path key={color} stroke={color} d={d}/>)
}

export function FocusMatrix({ plate }: { plate: Plate }) {
  return <g fill="none">
    <g transform="scale(5)">
      <g className="focus-detail" strokeLinecap="square" strokeWidth=".44" strokeOpacity=".45">{strokes(plate.dust)}</g>
      <g className="focus-round" strokeLinecap="round" strokeWidth="1.01">{strokes(plate.round)}</g>
      <g className="focus-square" strokeLinecap="square" strokeWidth=".965">{strokes(plate.square)}</g>
    </g>
    <g className="focus-detail" strokeWidth=".56" strokeLinecap="round" strokeLinejoin="round">
      {plate.letters.map((d, i) => d && <path key={i} className={i === 2 || i === 3 ? "focus-type" : undefined}
        stroke={i === 4 ? "#485078" : i % 2 ? "#16193e" : "#fffbea"} opacity={i >= 2 ? ".5" : ".76"} d={d}/>)}
    </g>
  </g>
}
