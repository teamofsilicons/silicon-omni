import { blue, cream, gold, ink, red, rose, tone, trace, type Pen } from "./engine"

export const flame = ["#541035", "#8f1231", "#bc182a", "#ea301a", "#ff611e", "#ff9734", "#ffd254", "#fff3b6"]
export const azure = ["#101346", "#142574", "#203bb5", "#0c63db", "#049ce4", "#1bcadb", "#85efec", "#e9fff0"]
export const pearl = ["#385998", "#6096c6", "#94cde0", "#d1f3ec", "#fff9d9", "#fffdec"]

// Feet sit at the origin. Keep the individual feathers on the shared 5-unit grid.
export function finch(
  p: Pen,
  x: number,
  y: number,
  size: number,
  left: boolean,
  colors: string[],
  bib: string[],
  crest = false,
  tilt = 0,
) {
  const f = p.place(x, y, tilt, size, left)
  const { paint, line, oval } = f
  const shade = (x: number, y: number, r: number) => tone(colors, 0.42 + x / 342 - y / 1250, r)
  line(-18, -36, -12, -2, 6, ink)
  line(11, -33, 18, 0, 6, ink)
  line(-19, -2, 0, -2, 6, ink)
  line(11, 0, 29, 0, 6, ink)
  paint("M-25-76Q-61-31-130 2L-114 6L-123 19Q-64 7-18-41Z", shade)
  paint("M-51-40L-118 5L-81-9Z", colors[5])
  paint("M-56-67C-38-90-45-135-2-152C45-172 77-140 70-91Q80-30 21-20Q-41-12-70-46Z", shade)
  if (crest) paint("M-10-139L-40-159L-11-158L-26-187Q24-170 51-146Z", shade)
  paint("M-15-133Q18-169 60-134Q34-147 17-134L19-125Z", colors[5])
  paint("M66-106Q86-47 38-25Q-14-6-42-34Q-1-49 2-87Z", (x, y, r) => tone(bib, 0.72 - y / 355 - x / 365, r))
  paint("M66-113Q77-84 49-67L45-73L30-62L0-91L-19-101Z", (x, y, r) => tone(bib, 0.41 + (39 - x) / 242 + (y + 83) / 174, r))
  paint("M-18-112Q19-131 66-124L71-100L27-94Z", colors[0])
  oval(38, -114, 17, 17, cream)
  oval(39, -114, 12, 13, ink)
  oval(43, -118, 4.5, 5, "#ffffff")
  paint("M68-122L102-107L67-106Z", gold[4])
  paint("M67-104L95-103L67-92Z", gold[1])
  paint("M-1-97C-37-127-59-75-105-46L-83-46L-94-33Q-39-32-6-58Q9-79-1-97Z", (x, y, r) =>
    tone(colors, 0.34 - (y + 73) / 123 + x / 499, r),
  )
  paint("M-2-95Q-26-115-55-76L-32-83L-41-68Q-9-72-2-95Z", colors[4])
  paint("M-5-79Q-19-51-72-50L-21-68Z", bib[5])
  paint("M-27-58L-84-34L-62-36Z", colors[3])
}

export function conductor(p: Pen, x: number, y: number, size: number, angle: number, left = false, lift = 124) {
  const body = p.place(x, y, angle, size, left)
  const { oval, line, paint } = body
  line(57, 6, 105, -18, 19, blue[2])
  line(-57, 8, -99, -5, 18, blue[2])
  const pose = p.silicon(x, y, size, angle)
  paint("M-4 41L-24 30L-23 54L-4 45L18 55L19 31Z", red[2])
  oval(-3, 42, 6, 7, gold[4])
  trace(p, `M99-23L134 -${lift}`, ink, 4.1, 1, body.pose)
  line(99, -18, 107, -45, 8, gold[3])
  oval(101, -20, 16, 14, blue[2])
  oval(103, -24, 12, 10, blue[5])
  oval(-99, -6, 15, 13, blue[2])
  oval(-101, -10, 12, 10, blue[5])
  oval(134, -lift, 5, 5, gold[4])
  return pose
}

export function podium(p: Pen, x: number, y: number, s: number) {
  const { oval, paint } = p.place(x, y, 0, s)
  paint("M-109-5H109V17Q0 55-109 17Z", (x, y, r) => tone(rose, 0.35 - y / 104 + 0.16 * Math.sin(x / 21), r))
  oval(0, -5, 110, 21, (x, _y, r) => tone(red, 0.49 - x / 433, r))
  oval(0, -5, 91, 11, ink)
}
