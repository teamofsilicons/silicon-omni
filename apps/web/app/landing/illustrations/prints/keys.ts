import { blue, cream, gold, ink, iris, note, pen, red, rose, teal, tone } from "./engine"
import { flame, azure, pearl, finch } from "./ensemble"

export function keys() {
  const p = pen(68253)
  const { paint, line, oval } = p
  const shadows = ["#25357c", "#5f8bc2", "#9bcbd9", "#b3eaef", "#c6f6f0", "#ebfffa", cream]
  const whites = ["#ab6b68", "#ce8073", "#fdaf6f", "#ffd69e", "#ffedc3", "#fff6de", cream]
  const count = 24
  function key(n: number, h: number): [number, number] {
    const t = n / count
    const x = 600 + (t - 0.5) * (943 - h * 68)
    const y = 210 + (91 + h * 10) * Math.sin(Math.PI * t) ** 2 + 96 * h - 24 * Math.pow(t, 7)
    return [x, y]
  }
  function point(n: number, h: number) {
    return key(n, h)
      .map(x => x.toFixed(2))
      .join(" ")
  }
  const left = key(4.2, -0.04),
    right = key(19.5, -0.045)
  finch(p, ...left, 1.16, false, flame, gold, false, -3)
  finch(p, ...right, 1.05, true, azure, pearl, true, 4)
  const pose = p.silicon(594, 240, 1.19, 0)
  // The curved key bed. Paint the thickness before the beveled tops.
  for (let i = 0; i < count; i++) {
    const a = point(i, 0),
      b = point(i + 1, 0),
      c = point(i + 1, 1),
      d = point(i, 1)
    const side = i < count / 2 ? flame : azure
    paint(`M${a}L${b}L${c}L${point(i + 1, 1.37)}L${point(i, 1.37)}L${d}Z`, (x, _y, r) =>
      tone(side, 0.31 + 0.16 * Math.sin(x * 0.04), r),
    )
    paint(`M${d}L${c}L${point(i + 1, 1.17)}L${point(i, 1.17)}Z`, (x, _y, r) =>
      tone(i < count / 2 ? red : blue, 0.55 + 0.16 * Math.sin(x * 0.04), r),
    )
    paint(`M${a}L${b}L${c}L${d}Z`, (_x, y, r) =>
      tone(i < count / 2 ? whites : shadows, 0.69 + (y - key(i, 0)[1]) / 286, r * 0.88 + 0.07),
    )
    line(...key(i, 0), ...key(i + 1, 0), 9, side[2])
    line(...key(i, 0), ...key(i, 1.16), 5.8, side[0])
  }
  line(...key(count, 0), ...key(count, 1.16), 6, ink)
  for (let i = 1; i < count; i++) {
    if ([0, 3].includes(i % 7)) continue
    const hue = i < 12 ? ["#34112a", "#591035", "#911336"] : ["#0d143d", "#171f60", "#213691"]
    paint(
      `M${point(i - 0.29, -0.05)}L${point(i + 0.3, -0.05)}L${point(i + 0.32, 0.58)}L${point(i - 0.3, 0.58)}Z`,
      (_x, y, r) => tone(hue, 0.36 - (y - key(i, 0)[1]) / 168, r * 0.85 + 0.08),
    )
    line(...key(i, 0.0), ...key(i, 0.55), 20, ink)
    line(...key(i - 0.24, 0.54), ...key(i + 0.25, 0.54), 6, hue[2])
  }
  // The two blue hands press the paired chords.
  for (const s of [1, -1]) {
    line(598 + s * 84, 281, 598 + s * 109, 313, 28, blue[2])
    oval(598 + s * 109, 308, 26, 21, blue[2])
    oval(598 + s * 109, 301, 23, 15, (_x, y, r) => tone(blue, 0.56 - (y - 301) / 53, r))
    oval(598 + s * 113, 295, 9, 5, blue[6])
  }
  note(p, 432, 160, -12, 0.75, red, true)
  note(p, 529, 75, -10, 0.7, rose)
  note(p, 661, 84, 12, 1, teal, true)
  note(p, 745, 184, -17, 0.79, iris)
  note(p, 155, 127, 24, 0.57, gold)
  note(p, 1047, 93, -6, 0.6, blue)
  return p.finish(pose)
}
