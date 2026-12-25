import { cream, gold, pen, red, tone } from "@/app/landing/illustrations/prints/engine"

// Both sit in the top left corner of their sheet and are cropped to it.
export function sun() {
  const p = pen(70700)
  p.oval(150, 150, 104, 104, (x, y, r) => tone(red, 1.02 - Math.hypot(x - 116, y - 108) / 190, r))
  return p.finish("").plate
}
export function moon() {
  const p = pen(24000)
  p.oval(150, 150, 96, 96, (x, y, r) => Math.hypot(x - 192, y - 124) < 84 ? null : tone([...gold.slice(2), cream], 0.98 - Math.hypot(x - 84, y - 150) / 260, r))
  return p.finish("").plate
}
