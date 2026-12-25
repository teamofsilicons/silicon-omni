import { matrix, tone as shade, type Ink, type Plate } from "../FocusMatrix"
import { bodyPath } from "../Silicon"
import { depth, leaves } from "../focusInk"

type Stroke = { d: string; stroke: string; strokeWidth: number; strokeOpacity: number; strokeDasharray?: string; transform?: string }

// Preserve the contrast and grain of the five original prints.
export const tone = (colors: string[], light: number, grain: number) => shade(colors, light, grain, 0.041, 0.966)

export const red = ["#670e36", "#a30e37", "#db2232", "#ff4823", "#ff792a", "#ffb040", "#ffe490", "#fff7d5"]
export const gold = ["#742340", "#ae3c1a", "#e56716", "#ff9822", "#ffbf37", "#ffe672", "#fff6b6", "#fffdda"]
export const rose = ["#511355", "#9b125c", "#d90e59", "#f62364", "#ff5672", "#ff937a", "#ffd4ae"]
export const teal = ["#052653", "#004a69", "#007172", "#06917d", "#1ab28a", "#66cd90", "#b3e894", "#edffb7"]
export const blue = ["#101444", "#142378", "#1b3db5", "#1266db", "#019ede", "#1acbdf", "#8cf1ee", "#e6ffef"]
export const iris = ["#18144d", "#352680", "#5540be", "#7753ed", "#aa7af5", "#dcadff", "#f9e1ff"]
export const ink = "#151537",
  cream = "#fff8d7"

// Every object has its own drawing coordinates. Transform its outline first
// and sample in local coordinates so all marks land on the same paper grid.
export type Pen = ReturnType<typeof pen>
export function pen(seed: number) {
  const page = matrix(seed)
  const details: Stroke[] = []
  const parts: { name: string; plate: Plate; details: Stroke[] }[] = []

  function part(name: string, draw: () => void, alive = false) {
    const start = details.length
    const plate = page.part(draw, alive)
    parts.push({ name, plate, details: details.splice(start) })
  }
  function place(tx = 0, ty = 0, angle = 0, scale = 1, flip = false) {
    const c = Math.cos((angle * Math.PI) / 180),
      s = Math.sin((angle * Math.PI) / 180)
    const sx = flip ? -scale : scale
    const project = (x: number, y: number): [number, number] => [
      tx + c * x * sx - s * y * scale,
      ty + s * x * sx + c * y * scale,
    ]
    function paint(d: string, color: Ink) {
      page.paint(
        d,
        typeof color === "string"
          ? color
          : (x, y, r) => color(((x - tx) * c + (y - ty) * s) / sx, ((y - ty) * c - (x - tx) * s) / scale, r),
        project,
      )
    }
    function oval(x: number, y: number, w: number, h: number, color: Ink) {
      const a = 0.5523 * w,
        b = 0.5523 * h
      paint(
        `M${x - w} ${y}C${x - w} ${y - b} ${x - a} ${y - h} ${x} ${y - h} ${x + a} ${y - h} ${x + w} ${y - b} ${x + w} ${y} ${x + w} ${y + b} ${x + a} ${y + h} ${x} ${y + h} ${x - a} ${y + h} ${x - w} ${y + b} ${x - w} ${y}Z`,
        color,
      )
    }
    function line(x: number, y: number, u: number, v: number, width: number, color: Ink) {
      const k = width / (2 * Math.hypot(u - x, v - y))
      const a = k * (v - y),
        b = k * (x - u)
      paint(`M${x - a} ${y - b}L${x + a} ${y + b} ${u + a} ${v + b} ${u - a} ${v - b}Z`, color)
    }
    return { paint, oval, line, pose: `matrix(${c * sx} ${s * sx} ${-s * scale} ${c * scale} ${tx} ${ty})` }
  }

  function silicon(cx: number, cy: number, size: number, angle: number, eyes = false) {
    const t = (angle * Math.PI) / 180
    const { paint, pose } = place(
      cx - size * (115 * Math.cos(t) - 125 * Math.sin(t)),
      cy - size * (115 * Math.sin(t) + 125 * Math.cos(t)),
      angle,
      size,
    )
    paint("M111 61L111 38 120 38 120 65Z", ink)
    for (const leaf of leaves) paint(leaf, (x, y, r) => tone(teal, Math.abs(x - 115) / 89 + (45 - y) / 86, r))
    paint("M110 43Q86 45 77 23Z", "#087f73")
    paint("M118 42Q145 42 154 18Z", "#075969")
    paint(depth, (x, y, r) => tone(blue, 0.33 - y / 625, r))
    paint(bodyPath, (x, y, r) => tone(blue, 0.76 - (x - 67) / 419 - (y - 91) / 221, 0.065 + r * 0.88))
    paint("M40 100H50V80H60V70H80V60H160V70H139V78H85V88H69V112H55V153H40Z", (x, y, r) =>
      tone(blue, 1.19 - x / 505 - y / 445, r),
    )
    paint(
      "M164 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H147V164H170V149H187V105H178V91H164Z",
      (x, y, r) => tone(blue, 0.46 - x / 709 - y / 1024, r),
    )
    paint("M54 137H75V146H54Z", "#99d6ff")
    paint("M153 137H174V146H153Z", "#a1bcff")
    // finish() draws one pair of eyes. Any other Silicon in the scene has them in the print.
    if (eyes) for (const x of [80, 130]) paint(`M${x} 108H${x + 21}V140H${x}Z`, "#081445")
    return pose
  }

  function finish(pose: string) {
    return {
      pose,
      plate: page.print(x => Math.min(0.97, Math.max(0.03, (700 - x) / 223)), { density: 0.092, dustChance: 0.122 }),
      left: page.silhouette(0, 120),
      right: page.silhouette(120, 240),
      details,
      parts,
    }
  }
  return { ...place(), place, silicon, finish, details, part }
}
// A second, fine pen is used for the strings, staves and the baton.
export function trace(p: Pen, d: string, color: string, width: number, opacity = 1, pose = "") {
  p.details.push({ d, stroke: color, strokeWidth: width, strokeOpacity: opacity, transform: pose || undefined })
}

export function note(p: Pen, cx: number, cy: number, angle: number, size: number, palette: string[], pair = false) {
  const { paint, oval } = p.place(cx, cy, angle, size)
  const shade = (x: number, y: number, r: number) => tone(palette, 0.25 + x / 139 - y / 159, r)
  paint("M6 0V-53H13V-2Z", palette[1])
  oval(-2, 0, 15, 10, shade)
  if (pair) {
    paint("M7-54L56-67V-13H48V-48L7-37Z", shade)
    oval(42, -11, 15, 10, shade)
  } else {
    paint("M7-58C16-45 42-48 28-15Q29-32 7-34Z", shade)
  }
}
