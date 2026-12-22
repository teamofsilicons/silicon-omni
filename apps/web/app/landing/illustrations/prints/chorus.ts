import { blue, cream, gold, iris, note, pen, red, rose, teal, tone, type Pen } from "./engine"
import { flame, azure, pearl, finch, conductor } from "./ensemble"

function leaf(p: Pen, x: number, y: number, angle: number, scale: number, colors: string[]) {
  const f = p.place(x, y, angle, scale)
  f.paint("M0 0Q18-51 101-29Q69 24 0 0Z", (u, v, r) => tone(colors, 0.57 + u / 420 - (v + 23) / 106, r))
  f.paint("M0 0Q53-15 101-29Q62 18 0 0Z", (u, _v, r) => tone(colors, 0.19 + u / 345, r))
  f.paint("M17-4Q52-11 81-22Q47-5 17-4Z", colors[6])
}

function blossom(p: Pen, x: number, y: number, size: number) {
  for (let i = 0; i < 5; i++) {
    const f = p.place(x, y, i * 72 + 16, size)
    f.oval(0, -19, 15, 21, (u, v, r) => tone(rose, 0.69 + v / 106 + u / 123, r))
  }
  p.oval(x, y, 12 * size, 12 * size, gold[4])
  p.oval(x - 3, y - 4, 6 * size, 6 * size, cream)
}

export function chorus() {
  const p = pen(578)
  const { paint, oval } = p
  const wood = ["#281039", "#682144", "#8d2b36", "#c03926", "#ef7232"]
  // The branch rises in two arcs, leaving an open pocket for the conductor.
  paint("M100 188C266 256 291 167 445 322Q524 412 639 371C549 461 437 350 388 301C312 229 165 270 100 188Z", (x, _y, r) =>
    tone(wood, 0.19 + (377 - x) / 685, r),
  )
  paint("M1094 184Q1012 245 910 238C734 259 766 410 549 397Q679 372 743 299C851 198 1001 234 1094 184Z", (_x, y, r) =>
    tone(teal, 0.13 + (y - 200) / 729, r),
  )
  paint("M170 227Q129 265 124 310Q102 275 170 227Z", wood[1])
  paint("M992 229Q1021 291 1083 287Q1035 316 992 229Z", teal[1])
  paint("M268 233Q249 283 289 328Q229 305 268 233Z", wood[1])
  paint("M926 227Q960 282 885 332Q932 268 926 227Z", teal[1])
  for (const [x, y, a, k] of [
    [149, 232, 173, 0.6],
    [129, 265, 102, 0.88],
    [132, 286, 30, 0.83],
    [184, 233, 51, 0.95],
    [221, 237, 9, 0.85],
    [276, 308, 125, 0.84],
    [276, 309, 20, 0.82],
    [370, 279, 186, 0.77],
    [376, 290, 122, 1.09],
    [389, 309, 74, 1.04],
    [436, 360, 184, 1.23],
    [468, 386, 162, 0.88],
  ])
    leaf(p, x, y, a, k, teal)
  for (const [x, y, a, k] of [
    [981, 225, 77, 0.74],
    [1035, 275, 7, 0.64],
    [1028, 272, 87, 0.85],
    [960, 234, 118, 0.92],
    [927, 258, 174, 0.92],
    [902, 304, 42, 0.87],
    [891, 314, 112, 0.82],
    [820, 273, 44, 0.77],
    [815, 283, 97, 0.89],
    [757, 333, 28, 1.05],
    [736, 365, 81, 0.84],
    [684, 392, 22, 0.89],
  ])
    leaf(p, x, y, a, k, teal)
  blossom(p, 216, 280, 0.94)
  blossom(p, 321, 355, 0.73)
  blossom(p, 939, 329, 0.91)
  blossom(p, 994, 268, 0.57)
  blossom(p, 799, 392, 0.7)
  // Each voice has its own plumage and posture.
  finch(p, 204, 227, 0.88, false, flame, gold, true, -6)
  finch(p, 370, 274, 0.79, false, gold, red, false, -8)
  finch(p, 803, 271, 0.67, true, teal, pearl, false, -5)
  finch(p, 989, 226, 1.02, true, azure, iris, true, 9)
  note(p, 329, 113, -22, 0.68, rose, true)
  note(p, 476, 119, 9, 0.86, red)
  note(p, 579, 91, -4, 0.94, teal, true)
  note(p, 729, 108, 13, 0.94, iris)
  note(p, 841, 109, -11, 0.67, blue)
  // A bloom opens around the Silicon's feet.
  for (const a of [-62, -31, 24, 57]) {
    p.place(590, 418, a, 0.97).paint("M0 0Q-75-50 0-156Q64-65 0 0Z", (_x, y, r) => tone(rose, 0.32 - y / 399, r))
  }
  const pose = conductor(p, 586, 270, 1.02, -4, false, 103)
  paint("M434 325Q519 362 595 350Q690 369 742 325Q702 418 588 437Q490 426 434 325Z", (x, y, r) =>
    tone(rose, 0.29 + (402 - y) / 281 + 0.12 * Math.sin(x / 23), r),
  )
  paint("M466 377Q552 330 600 407Q531 448 466 377Z", (_x, y, r) => tone(red, 0.71 - (y - 366) / 104, r))
  paint("M583 412Q649 326 715 365Q634 443 583 412Z", (x, _y, r) => tone(rose, 0.48 + (x - 581) / 476, r))
  paint("M540 369Q600 316 655 372Q631 423 596 436Q562 422 540 369Z", (x, y, r) =>
    tone(rose, 0.61 - (y - 364) / 119 + (577 - x) / 365, r),
  )
  oval(573, 369, 8, 6, red[5])
  return p.finish(pose)
}
