import { blue, cream, gold, ink, iris, note, pen, red, rose, teal, tone, trace } from "./engine"
import { flame, azure, pearl, finch } from "./ensemble"

export function jazz() {
  const p = pen(19454)
  const { paint, line, oval } = p
  const brass = ["#611238", "#992125", "#db5016", "#fb8716", "#ffb32b", "#ffe566", "#fff6bd"]
  const sax = (x: number, y: number, r: number) =>
    tone(brass, 0.47 + 0.18 * Math.sin((x + 0.37 * y) / 13) + 0.14 * Math.cos(y / 34), r)
  // A curved brass saxophone, played by the red bird.
  finch(p, 233, 229, 1.19, false, flame, rose, false, -6)
  paint(
    "M350 86C385 86 411 104 403 150L338 349Q316 420 244 423C176 421 161 358 186 287L145 220L270 222C220 270 223 330 249 332Q286 354 313 300L383 145Q394 109 350 103Z",
    sax,
  )
  paint("M387 161L317 348Q267 443 207 376Q268 416 302 350Z", brass[1])
  paint("M394 153L333 357Q305 413 270 401Q309 381 318 348Z", brass[5])
  paint("M177 247Q217 258 226 315Q222 379 309 341Q242 400 207 340Z", (_x, y, r) => tone(flame, 0.46 + (y - 252) / 340, r))
  line(329, 88, 364, 94, 13, ink)
  const bell = p.place(202, 225, 13)
  bell.oval(0, 0, 77, 31, sax)
  bell.oval(0, -4, 65, 19, (_x, y, r) => tone(red, 0.26 - (y + 10) / 61, r))
  bell.oval(-3, 0, 47, 11, red[0])
  for (let i = 0; i < 5; i++) {
    const x = 364 - i * 13,
      y = 180 + 31 * i
    line(x - 14, y - 4, x + 14, y + 7, 7, red[1])
    oval(x - 10, y - 4, 11, 10, brass[0])
    oval(x - 12, y - 6, 7, 7, brass[5])
  }
  for (let i = 0; i < 3; i++) {
    oval(210 + i * 4, 277 + i * 26, 9, 9, ink)
    oval(208 + i * 4, 274 + i * 26, 6, 6, cream)
  }

  // Two drums, a cymbal and a blue jay holding the beat.
  line(982, 165, 1025, 404, 7, ink)
  line(1023, 364, 976, 413, 7, ink)
  line(1023, 364, 1061, 409, 7, ink)
  const cymbal = p.place(1000, 172, -10)
  cymbal.oval(0, 0, 94, 15, (x, y, r) => tone(gold, 0.43 + x / 567 - y / 48, r))
  cymbal.oval(0, -10, 32, 13, gold[4])
  cymbal.line(0, -11, 0, -35, 7, ink)
  cymbal.oval(0, -36, 8, 6, ink)
  finch(p, 866, 221, 1.01, true, azure, pearl, true, 4)
  line(783, 109, 834, 227, 7, red[2])
  line(784, 113, 737, 227, 6, gold[3])
  oval(738, 224, 9, 9, red[2])
  oval(834, 226, 8, 8, red[2])
  line(750, 271, 736, 407, 10, ink)
  line(735, 374, 709, 416, 7, ink)
  line(736, 376, 766, 419, 7, ink)
  paint("M691 226H847V302Q785 331 691 303Z", (x, _y, r) => tone(iris, 0.4 + 0.2 * Math.cos(x / 13), r))
  oval(770, 227, 80, 16, ink)
  oval(770, 225, 74, 12, pearl[4])
  for (const x of [705, 733, 765, 803]) line(x, 242, x + 8, 304, 8, blue[6])
  line(691, 301, 809, 312, 8, ink)
  line(834, 381, 811, 436, 10, ink)
  line(976, 374, 1001, 430, 10, ink)
  oval(913, 323, 126, 105, (x, y, r) => tone(azure, 0.39 - y / 1224 + 0.16 * Math.sin(x / 14), r))
  paint("M888 221L982 242L1014 379L905 435Z", (x, y, r) => tone(azure, 0.4 - (y - 250) / 278 + 0.09 * Math.sin(x * 0.34), r))
  for (const [x, y] of [
    [918, 229],
    [961, 259],
    [986, 300],
    [988, 351],
    [962, 396],
  ]) {
    line(x, y, x + 42, y - 10, 7, pearl[2])
  }
  oval(877, 328, 114, 111, ink)
  oval(877, 328, 107, 103, (x, y, r) => tone(blue, 0.3 + (369 - y) / 240 - (x - 897) / 466, r))
  oval(877, 328, 93, 90, pearl[4])
  oval(877, 328, 83, 80, (_x, y, r) => tone(azure, 0.15 + (395 - y) / 381, r))
  // Four overlapping circles recall the Omni mark on the bass drum.
  for (let i = 0; i < 4; i++) oval(840 + i * 25, 328, 19, 19, [blue[5], gold[5], flame[4], iris[4]][i])

  // A miniature chrome microphone in front of a Silicon in headphones.
  const pose = p.silicon(547, 285, 1.1, -6)
  trace(p, "M453 269C443 179 616 149 661 233", ink, 14)
  trace(p, "M451 261C445 181 622 146 656 235", iris[3], 5)
  for (const [x, y] of [
    [453, 288],
    [658, 267],
  ]) {
    oval(x, y, 25, 43, ink)
    oval(x - 4, y - 3, 20, 35, (_u, v, r) => tone(iris, 0.43 + (y - v) / 116, r))
    oval(x - 9, y - 4, 10, 23, iris[4])
  }
  line(621, 353, 621, 430, 8, ink)
  oval(622, 433, 48, 8, ink)
  const mic = p.place(621, 339, 10, 0.82)
  mic.oval(0, 0, 35, 49, ink)
  mic.oval(0, -5, 30, 42, (x, y, r) => tone(pearl, 0.56 - (x + y) / 123, r))
  for (let y = -25; y <= 12; y += 12) mic.line(-25, y, 25, y, 6, ink)
  mic.line(0, -39, 0, 30, 6, pearl[4])
  trace(p, "M-43 0Q-41 68 0 62Q42 66 43 0", ink, 7, 1, mic.pose)
  note(p, 443, 150, -13, 0.8, rose)
  note(p, 536, 104, 9, 1.1, iris, true)
  note(p, 688, 99, 12, 0.83, teal)
  note(p, 1061, 99, -10, 0.82, blue)
  return p.finish(pose)
}
