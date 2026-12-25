import { cream, gold, ink, iris, pen, red, rose, teal, trace } from "./engine"
import { azure, finch, flame, pearl } from "./ensemble"

const outline = [
  "M-56-67C-38-90-45-135-2-152C45-172 77-140 70-91Q80-30 21-20Q-20-13-45-26",
  "M-56-67Q-78-28-130 2L-114 6L-123 19Q-78 12-45-26", "M68-122L102-107L67-92",
]

// Six equal places on one wire, so the columns of links line up with the birds.
export function perch() {
  const p = pen(61217)
  const { line } = p
  const wire = (x: number) => 262 + 26 * Math.sin((x / 1200) * Math.PI)
  trace(p, "M-20 262Q600 314 1220 262", ink, 5.2)
  trace(p, "M-20 304Q600 356 1220 304", ink, 3, 0.5)
  for (const x of [200, 1000]) line(x, wire(x) - 4, x, wire(x) + 44, 9, ink)
  const birds = [
    [flame, gold, false, 0.74, false], [azure, pearl, true, 0.7, true], [gold, rose, false, 0.66, false],
    [teal, gold, true, 0.75, true], [iris, pearl, false, 0.68, false],
  ] as const
  birds.forEach(([colors, bib, crest, size, left], i) => {
    const x = 100 + 200 * i + (left ? -10 : 10)
    p.part("bird-" + i, () => finch(p, x, wire(x) + 1, size, left, [...colors], [...bib], crest, i % 2 ? 2 : -2))
  })
  // An open place, sketched in stitches until someone brings their own.
  const x = 1090
  const { pose } = p.place(x, wire(x) + 1, 2, 0.74, true)
  p.part("sketch", () => {
    for (const d of outline) {
      trace(p, d, "#3460f0", 6.4, 1, pose)
      p.details.at(-1)!.strokeDasharray = ".1 12"
    }
  })
  p.part("bird-5", () => finch(p, x, wire(x) + 1, 0.74, true, ["#101444", "#1b3db5", "#3460f0", "#7389f8", "#d981c3", "#ff8e85", "#ffb880", cream], red, true, 2))
  return p.finish("")
}
