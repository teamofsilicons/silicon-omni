import { blue, cream, gold, ink, iris, note, pen, red, rose, teal, tone, trace } from "./engine"

const brass = ["#6c1030", "#a5341f", "#d54d0d", "#f78013", "#ffac16", "#ffce32", "#ffeb8c", "#fffae2"]
const lapis = ["#101044", "#181e78", "#1e3cc7", "#2064ec", "#0095ec", "#1dc7ea", "#9cf1ed", "#ebffeb"]
const china = ["#31246c", "#3551ad", "#599dd4", "#85d7ec", "#c5f4ec", "#e9fff5", "#fffff0"]

export function rhapsody() {
  const p = pen(7167)
  const { paint, oval, line } = p
  // The bell opens into five independent voices. Each curves into the same current.
  for (const [i, palette] of [rose, red, gold, teal, blue].entries()) {
    const y = 53 + i * 22
    const t = 301 + i * 26
    const x = 1024 + [38, 6, 54, 20, -35][i]
    paint(
      `M411 ${120 + i * 9}C503 ${y - 43} 571 ${y - 29} 650 ${y + 100}C734 ${t + 31} 817 ${t + 55} ${x} ${t - 66}C934 ${t + 68} 747 ${t + 76} 642 ${y + 106}C558 ${y - 20} 501 ${y - 30} 411 ${126 + i * 9}Z`,
      (u, v, r) => {
        const light = 0.47 + 0.19 * Math.sin((u - v * 0.23) / 30 + i * 0.74)
        const edge = 715 + i * 32 + Math.sin(v * 0.066) * 38
        return tone(u < edge ? palette : lapis, light + (u > edge ? 0.13 : 0), r)
      },
    )
  }
  paint("M573 266C695 414 810 438 965 350Q879 469 745 438Q629 399 573 266Z", (x, y, r) =>
    tone(lapis, 0.35 + 0.2 * Math.sin((x + y) / 33), r),
  )
  paint("M706 355C802 433 945 310 1069 260Q963 284 954 296Q933 259 867 288C833 316 763 335 706 355Z", (x, y, r) =>
    tone(blue, 0.56 + (y - 298) / 269 + 0.1 * Math.sin(x / 13), r),
  )
  paint("M904 435Q978 417 1081 347Q1048 413 904 435Z", (x, y, r) => tone(teal, 0.61 - (y - 385) / 215, r))
  paint("M956 297C1014 250 1047 263 1085 309Q1023 277 956 297Z", blue[4])
  for (const [x, y, w] of [
    [814, 394, 90],
    [913, 344, 61],
    [768, 421, 53],
    [728, 377, 78],
    [958, 373, 43],
  ]) {
    line(x, y, x + w, y - 8, 4, cream)
  }

  // Wrapped brass tubing with a full turn around the three piston valves.
  function loop(x: number, y: number, radius: number, width: number, shade: number) {
    oval(x, y, radius, radius, (a, b, r) => {
      const rad = Math.hypot(a - x, b - y),
        k = (radius - rad) / width
      if (k > 1) return null
      const alpha = Math.atan2(y - b, a - x)
      return tone(brass, shade + 0.17 * Math.cos(alpha * 3.5) + 0.4 * Math.sin(k * 4.4), r * 0.91 + 0.046)
    })
  }
  loop(294, 291, 145, 34, 0.22)
  loop(294, 291, 99, 24, 0.15)

  // Lead pipe and curled mouthpiece.
  paint("M172 331C107 190 219 148 131 107L142 87C244 142 145 231 197 301Z", (x, y, r) =>
    tone(brass, 0.47 + 0.26 * Math.cos((x + y * 0.08) / 7), r),
  )
  line(111, 86, 144, 103, 18, brass[4])
  line(125, 67, 105, 106, 15, red[1])
  line(117, 64, 97, 101, 8, gold[4])
  paint("M150 300Q174 228 322 293Q351 305 390 286Q365 328 321 315Q202 256 150 300Z", (x, y, r) =>
    tone(brass, 0.49 + 0.27 * Math.sin((x + y) / 18), r),
  )
  // Flair of the bell with its rolled lip and shaded interior.
  paint(
    "M213 391C334 450 434 279 315 51C394 57 470 121 492 222C430 203 436 279 419 329C396 427 272 454 213 391Z",
    (x, y, r) => tone(brass, 0.38 - 0.32 * Math.cos((x - y * 0.125) / 25) + (y - 315) / 1813, r),
  )
  paint("M350 161Q416 307 357 377Q405 262 350 161Z", brass[6])
  paint("M402 165Q445 258 390 353Q419 264 402 165Z", brass[1])
  const horn = p.place(411, 133, -46)
  horn.oval(0, 0, 62, 122, (x, y, r) => tone(brass, 0.75 + 0.2 * Math.sin(y / 11), r))
  horn.oval(0, 0, 49, 109, (x, y, r) => tone(red, 0.17 + 0.56 * Math.hypot((x + 20) / 104, (y + 1) / 110), r))
  horn.paint("M-32-68Q-55-8-15 69Q-27-1-32-68Z", red[0])
  // The high parts of the staff lie over the near edge.
  for (const [i, palette] of [rose, red, gold, teal, blue].entries()) {
    const y = 53 + i * 22
    paint(
      `M410 ${120 + i * 9}C503 ${y - 43} 571 ${y - 29} 650 ${y + 100}L642 ${y + 106}C558 ${y - 20} 501 ${y - 30} 410 ${126 + i * 9}Z`,
      (x, y, r) => tone(palette, 0.47 + 0.19 * Math.sin((x - y * 0.23) / 30 + i * 0.74), r),
    )
  }
  const valve = p.place(267, 274, -17)
  valve.line(-84, 16, 85, 16, 12, brass[1])
  for (const x of [-41, 0, 41]) {
    valve.line(x, -84, x, 51, 11, ink)
    valve.line(x, -94, x, -48, 9, brass[4])
    valve.oval(x, -92, 17, 11, ink)
    valve.oval(x, -98, 15, 6, brass[6])
    valve.line(x, -55, x, 62, 31, (u, v, r) => tone(brass, 0.29 - 0.45 * Math.sin((u - x) / 7) - v / 300, r * 0.86 + 0.08))
    trace(p, `M${x - 6}-49v95`, cream, 3.4, 0.93, valve.pose)
    trace(p, `M${x - 10}-94h20`, ink, 6, 1, valve.pose)
    valve.line(x - 17, -54, x + 17, -54, 9, red[1])
    valve.line(x - 17, 59, x + 17, 59, 9, brass[1])
    valve.line(x - 15, 66, x + 15, 66, 6, gold[4])
  }
  trace(p, "M168 323Q187 396 274 416M354 236Q398 311 326 359", cream, 3, 0.94)
  // Brass becomes notes and the notes scatter across the water.
  const score = ["#12133b", "#14133c", "#1c1647", "#131340", "#27316a"]
  note(p, 503, 117, -9, 1.14, score, true)
  note(p, 610, 166, 17, 0.92, score)
  note(p, 629, 243, -14, 0.75, score)
  note(p, 537, 265, 21, 0.82, red)
  note(p, 706, 82, 15, 0.66, iris)
  note(p, 996, 143, 10, 0.78, blue, true)
  // Origami ferry. The two large facets meet directly below the passenger.
  paint("M672 226L809 245L1009 208L943 315L796 338Z", (x, y, r) => tone(iris, 0.37 + (x - 835) / 484, r))
  const pose = p.silicon(842, 186, 0.87, -7)
  paint("M669 220L840 279L880 347L758 333Z", (x, y, r) =>
    tone(china, 0.79 - (y - 225) / 210 + (x - 750) / 555, r * 0.86 + 0.07),
  )
  paint("M760 335L880 346L837 273Z", (x, y, r) => tone(blue, 0.42 + (x - 786) / 327, r))
  paint("M814 283L1016 189L923 326L760 335Z", (x, y, r) =>
    tone(
      ["#d26a28", "#ee9d4e", "#f6be62", "#ffdd9c", "#fff2c5", "#fffbdc"],
      0.71 - (y - 266) / 481 + (x - 853) / 451,
      r * 0.84 + 0.08,
    ),
  )
  paint("M812 283L864 215L925 326L760 336Z", (x, y, r) =>
    tone(china, 0.47 - (x - 860) / 364 - (y - 292) / 212, r * 0.86 + 0.07),
  )
  paint("M762 336L864 215L819 332Z", "#e1fff7")
  paint("M923 326L1018 190L924 306L809 329Z", lapis[2])
  paint("M1016 189L917 309L910 279Z", gold[4])
  trace(p, "M678 233L806 282M864 217L914 300", cream, 3)
  return p.finish(pose)
}
