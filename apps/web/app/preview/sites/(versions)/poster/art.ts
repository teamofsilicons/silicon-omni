import { blue, cream, gold, ink, iris, pen, red, rose, teal, tone } from "@/app/landing/illustrations/prints/engine"
import { finch } from "@/app/landing/illustrations/prints/ensemble"

// Drawn small and shown very large, so the marks themselves become the picture.
export function lantern() {
  const p = pen(1904)
  p.oval(200, 220, 132, 108, (x, y, r) => tone([...gold], 1.02 - Math.hypot(x - 160, y - 180) / 235 + 0.05 * Math.sin((y - 220) / 6), r))
  p.paint("M148 104H252V128H148Z", ink)
  p.paint("M158 112H242V120H158Z", gold[4])
  p.paint("M152 314H248V336H152Z", ink)
  p.line(200, 0, 200, 106, 8, ink)
  for (const x of [172, 200, 228]) p.line(x, 336, x, x === 200 ? 424 : 398, 8, gold[1])
  return p.finish("").plate
}

export function feather() {
  const p = pen(8811)
  const vane = p.place(200, 236, 34, 1)
  vane.paint("M-6 212C-104 110-96-86 14-216C92-104 96 92 10 212Z", (x, y, r) =>
    tone(blue, 0.56 + (x < 0 ? 0.24 : -0.2) - y / 760 + 0.1 * Math.sin((y + Math.abs(x) * 1.15) / 8), r))
  // Two gaps where the barbs have parted.
  vane.paint("M-92 24L-24 66L-22 52L-88 2Z", (_x, _y, r) => r < 2 ? "#76d4f0" : null)
  vane.paint("M88-30L26 22L26 36L90-8Z", (_x, _y, r) => r < 2 ? "#76d4f0" : null)
  vane.line(4, -196, 0, 262, 9, cream)
  return p.finish("").plate
}

export function key() {
  const p = pen(3307)
  const shade = (x: number, y: number, r: number) => tone([...gold.slice(1)], 0.78 - x / 1500 - (y - 240) / 330, r)
  // The bow is a ring, so its hole keeps the color of the page.
  p.oval(170, 240, 128, 128, (x, y, r) => Math.hypot(x - 170, y - 240) < 62 ? null : shade(x, y, r))
  p.paint("M286 212H980V268H286Z", shade)
  p.paint("M764 262H812V366H764Z", shade)
  p.paint("M856 262H904V338H856Z", shade)
  p.paint("M932 262H980V366H932Z", shade)
  return p.finish("").plate
}

export function bird() {
  const p = pen(5150)
  finch(p, 240, 420, 2.1, true, ["#101444", "#1b3db5", "#3460f0", "#5540be", "#d90e59", "#ff5672", "#ff937a", cream], [...red], true, 0)
  return p.finish("").plate
}

export function knob() {
  const p = pen(6402)
  p.oval(240, 240, 176, 176, (x, y, r) => tone(iris, 0.62 - (x + y - 480) / 620, r))
  p.oval(240, 240, 132, 132, (x, y, r) => tone(rose, 0.7 - (x + y - 480) / 560, r))
  p.line(262, 218, 338, 142, 26, cream)
  for (let i = 0; i < 9; i++) {
    const a = (135 + i * 33.75) * Math.PI / 180
    p.oval(240 + 216 * Math.cos(a), 240 + 216 * Math.sin(a), 11, 11, i < 7 ? gold[4] : teal[3])
  }
  return p.finish("").plate
}
