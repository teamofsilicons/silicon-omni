import { blue, cream, gold, ink, pen, red, rose, teal, tone, trace } from "./engine"
import { flame } from "./ensemble"

// The company’s own ground: three Silicons in pots, under one roof.
export function greenhouse() {
  const p = pen(77141)
  const { line, oval, paint } = p
  const leaf = (x: number, y: number, r: number) => tone(teal, 0.42 + Math.sin(x / 23) * 0.12 - (y - 330) / 330, r)
  oval(964, 104, 47, 46, (x, y, r) => tone(gold, 0.72 - (x - 964) / 220 - (y - 104) / 260, r))
  for (const [x, y, w, h] of [[176, 372, 74, 76], [112, 402, 56, 48], [1010, 380, 82, 70], [1088, 408, 54, 42]]) oval(x, y, w, h, leaf)
  for (const [x, y] of [[150, 338], [206, 362], [112, 384], [986, 350], [1046, 376], [1094, 392]]) {
    oval(x, y, 9, 9, rose[4])
    oval(x, y, 4, 4, gold[5])
  }

  // Sparse panes leave most of the paper white behind the plants.
  paint("M262 212L600 40L938 212V446H262Z", (x, y, r) =>
    r < 0.2 + 0.1 * Math.sin((x + y) / 34) ? ["#c9e9f4", "#dff4f2", "#b9d9f6"][Math.floor(r * 60) % 3] : null)
  const beam = (x: number, y: number, r: number) => tone(blue, 0.18 + (x - 262) / 2600 - y / 3000, r)
  for (const [a, b, c, d, w] of [
    [250, 214, 600, 36, 13], [600, 36, 950, 214, 13], [250, 214, 950, 214, 10], [262, 210, 262, 448, 12], [938, 210, 938, 448, 12],
    [487, 98, 487, 214, 6], [713, 98, 713, 214, 6], [600, 40, 600, 214, 6], [375, 154, 375, 214, 6], [825, 154, 825, 214, 6],
  ]) line(a, b, c, d, w, beam)
  oval(600, 36, 14, 14, gold[4])

  // A vine follows the left rafter.
  trace(p, "M264 440Q250 330 272 250Q300 190 372 160T488 92", teal[3], 4.4)
  for (const [x, y, a] of [[262, 398, 20], [258, 340, -20], [272, 262, 28], [312, 192, -30], [368, 162, 18], [424, 126, -24], [476, 100, 14]]) {
    const c = p.place(x, y, a, 0.72)
    c.paint("M0 0Q-10-30-40-26Q-34 2 0 0Z", teal[4])
    c.paint("M0 0Q16-28 40-18Q30 8 0 0Z", teal[3])
  }

  function potted(x: number, y: number, size: number, angle: number, eyes = false) {
    const pose = p.silicon(x, y, size, angle, eyes)
    const pot = p.place(x, y + 74 * size, 0, size)
    pot.paint("M-68-22H68L48 82H-48Z", (u, v, r) => tone(flame, 0.68 - u / 250 - v / 330, r))
    pot.paint("M-78-30H78V-6H-78Z", (u, _v, r) => tone(flame, 0.8 - u / 300, r))
    pot.paint("M-70-6H68L66 2H-67Z", flame[1])
    return { pose, pot }
  }
  potted(416, 314, 0.66, -4, true)
  potted(784, 314, 0.66, 4, true)
  const { pose, pot } = potted(600, 302, 0.8, 0)
  pot.oval(0, 38, 17, 17, cream)
  pot.oval(0, 38, 9, 9, red[3])
  line(232, 450, 968, 450, 11, ink)
  return p.finish(pose)
}
