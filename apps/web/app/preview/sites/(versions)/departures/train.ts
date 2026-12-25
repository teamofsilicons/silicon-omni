import { blue, cream, gold, ink, iris, pen, red, teal, tone } from "@/app/landing/illustrations/prints/engine"
import { finch, flame } from "@/app/landing/illustrations/prints/ensemble"

// The afternoon express: two carriages and a cab, with Silicons at the windows.
export function train() {
  const p = pen(82711)
  const { paint, oval } = p
  paint("M3 428H1220V438H3Z", ink)
  for (const x of [70, 150, 420, 500, 760, 1010]) { oval(x, 408, 24, 24, ink); oval(x, 408, 11, 11, gold[4]) }
  const shell = "M3 168H905Q1050 172 1122 262Q1168 318 1176 356Q1178 392 1140 394H3Z"
  paint(shell, (x, y, r) => tone(blue, .98 - (y - 160) / 300 + x / 5200, .26 + r * .46))
  paint("M3 168H905Q985 170 1042 200H3Z", (x, _y, r) => tone(blue, .32 + x / 4000, .26 + r * .46))
  paint("M3 342H1173L1177 358H3Z", (_x, y, r) => tone(red, .7 - (y - 342) / 60, r))
  paint("M3 358H1177L1174 374H3Z", (_x, y, r) => tone(gold, .78 - (y - 358) / 60, r))
  const glass = (x: number, y: number, r: number) => tone(["#ffb040", "#ffd46b", "#ffe99a", "#fff7cf", "#fffbe6"], .92 - (y - 214) / 190 + (x % 60) / 900, r)
  const windows = [[28, 164], [184, 320], [420, 556], [576, 712]]
  for (const [a, b] of windows) { paint(`M${a - 8} 206H${b + 8}V322H${a - 8}Z`, ink); paint(`M${a} 214H${b}V314H${a}Z`, glass) }
  p.silicon(96, 286, .56, -3, true)
  p.silicon(490, 288, .58, 4, true)
  finch(p, 246, 318, .58, false, flame, gold)
  finch(p, 648, 316, .54, true, iris, [...teal])
  // The sill hides whatever sits below the windows.
  for (const [a, b] of windows) paint(`M${a - 8} 314H${b + 8}V330H${a - 8}Z`, ink)
  for (const [a, b] of [[340, 398], [738, 796]]) { paint(`M${a} 200H${b}V394H${a}Z`, ink); paint(`M${a + 7} 208H${b - 7}V300H${a + 7}Z`, glass); paint(`M${a + 7} 308H${b - 7}V390H${a + 7}Z`, (_x, y, r) => tone(blue, .6 - (y - 300) / 400, r)) }
  paint("M850 206H930Q1020 214 1074 290L1078 306H850Z", ink)
  paint("M860 214H930Q1012 222 1064 296H860Z", glass)
  p.silicon(942, 290, .6, 3, true)
  paint("M850 298H1078L1086 324H850Z", (x, _y, r) => tone(blue, .55 + (x - 850) / 900, r))
  oval(1140, 326, 13, 10, cream)
  return p.finish("")
}
