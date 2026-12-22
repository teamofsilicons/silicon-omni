import { blue, cream, gold, ink, iris, note, pen, red, rose, teal, tone, trace } from "./engine"

export function songbirds() {
  const p = pen(32119)
  const plum = ["#441234", "#77102b", "#a40c29", "#df201a", "#f83a18", "#ff6921", "#ffab37", "#ffdb69"]
  const coral = ["#702343", "#ce3730", "#fd6124", "#ff8824", "#ffb639", "#ffd571", "#fff2ca"]
  const cobalt = ["#101336", "#1e1b62", "#25359d", "#1351d5", "#0579ee", "#07aedf", "#58dee5", "#bdfaf0"]
  const frost = ["#404378", "#7199c4", "#8fcddf", "#a9edf2", "#defffa", "#fff8d7"]
  // Five arching branches make the staff. The colour changes at the book's spine.
  for (let i = 0; i < 5; i++) {
    const base = 284 + i * 12
    const stream = p.place(0, base)
    const y = -50 + i * 5
    stream.paint(
      `M114 ${y}C217 -3 287 15 422 -4C556 -17 619 -8 778 13C920 40 989 -22 1086 ${y - 18}C989 -16 920 46 778 19C619 -2 556 -11 422 2C287 21 217 3 114 ${y + 6}Z`,
      (x, y, r) => tone(x < 493 ? red : x > 692 ? blue : iris, 0.29 + i * 0.09, r),
    )
  }
  // Warm cardinal. The long tail splits into three competing quills.
  const { paint, oval, line } = p
  paint("M317 228Q239 304 131 391Q182 408 288 291Q213 394 157 416Q207 421 310 311L207 442Q295 410 344 265Z", (x, y, r) =>
    tone(plum, 0.28 + 0.16 * Math.sin((y + x) * 0.13), r),
  )
  paint("M199 399L301 272L317 278Q253 365 199 399Z", red[4])
  line(363, 238, 367, 288, 10, ink)
  line(336, 250, 324, 290, 9, ink)
  line(305, 287, 344, 288, 7, ink)
  line(349, 285, 389, 285, 7, ink)
  paint(
    "M274 162Q261 104 317 84L290 53L337 67L320 29Q356 32 398 79Q447 91 434 161Q455 239 385 271C314 304 246 225 274 162Z",
    (x, y, r) => tone(plum, 0.44 + (x - 345) / 260 - (y - 187) / 340 + 0.08 * Math.sin(y / 25), r),
  )
  paint("M318 32Q383 48 413 91L354 83Z", red[3])
  paint("M371 139Q418 142 432 163C467 269 351 302 316 244Q367 217 371 139Z", (x, y, r) =>
    tone(coral, 0.54 + (y - 201) / 106 - (x - 386) / 317, r),
  )
  paint("M402 140Q438 151 423 192Q416 213 399 214L401 180L372 191L380 164L335 162Q369 138 402 140Z", (x, y, r) =>
    tone(plum, 0.31 + 0.18 * Math.sin(x / 25), r),
  )
  paint("M420 92Q385 77 364 115L348 128L376 129Q376 164 406 177L432 154L438 113Z", (x, y, r) =>
    tone([ink, "#2f1331", "#461032", "#811e29"], 0.14 + (y - 93) / 117, r),
  )
  oval(401, 114, 17, 18, coral[5])
  oval(402, 114, 13, 14, ink)
  oval(407, 109, 5.6, 5.7, "#ffffff")
  paint("M430 110Q457 109 476 138L429 135Z", (x, y, r) => tone(gold, 0.69 - (y - 110) / 58, r))
  paint("M430 135L472 138L432 158Z", plum[2])
  paint("M433 141L463 145L432 162Z", red[4])
  // Coverts, followed by individually edged primary feathers.
  paint("M371 168C344 112 262 119 233 198Q218 235 169 276L217 270L177 302Q246 295 293 245Q341 242 371 168Z", (x, y, r) =>
    tone(plum, 0.38 - (y - 175) / 170 + (x - 278) / 388, r),
  )
  paint("M345 161Q288 107 237 192L260 186L234 215L293 201L328 190Z", (x, y, r) =>
    tone(red, 0.5 + (x - 290) / 256 - (y - 155) / 168, r),
  )
  paint("M348 157Q312 196 253 190Q312 219 348 157Z", gold[5])
  paint("M348 180Q299 215 253 216Q302 229 348 180Z", plum[5])
  paint("M316 204Q241 236 198 275Q262 241 316 204Z", red[4])
  paint("M285 227Q258 269 205 284Q255 252 285 227Z", plum[4])
  paint("M308 150L332 160L298 165Z", red[5])

  // A jay, deliberately lower on the line, with barred feathers and a creamy bib.
  const j = p.place(1200, 0, 0, 1, true)
  j.paint("M314 230Q212 292 129 419Q161 419 216 364L142 443Q215 437 285 326L257 379Q322 309 338 256Z", (x, y, r) =>
    tone(cobalt, 0.36 + 0.16 * Math.sin((x - y) * 0.09), r),
  )
  for (const [x, y] of [
    [197, 364],
    [222, 335],
    [242, 309],
    [269, 288],
  ]) {
    j.line(x - 12, y - 19, x + 23, y + 15, 13, ink)
    j.line(x - 16, y - 13, x + 16, y + 20, 7, blue[6])
  }
  j.line(334, 266, 325, 304, 10, ink)
  j.line(365, 260, 369, 305, 10, ink)
  j.line(305, 303, 345, 304, 8, ink)
  j.line(350, 304, 389, 307, 8, ink)
  j.paint(
    "M282 140Q296 117 323 103Q294 86 261 89Q291 73 319 79L277 61C338 47 423 85 425 138C447 200 424 291 369 292C285 290 234 201 282 140Z",
    (x, y, r) => tone(cobalt, 0.56 + (x - 341) / 253 - (y - 157) / 242, r),
  )
  j.paint("M283 61Q365 46 406 103Q362 75 324 80Z", blue[4])
  j.paint("M426 147Q437 190 421 248Q391 309 332 281Q298 256 308 202L349 135Z", (x, y, r) =>
    tone(frost, 0.83 + (x - 392) / 143 - (y - 195) / 165, r),
  )
  j.paint("M303 122L343 133L353 178L395 205L425 197L422 220Q341 244 303 122Z", ink)
  j.paint("M327 116Q384 84 421 134L426 161L400 150L394 178L366 171L359 185Q348 156 327 116Z", (x, y, r) =>
    tone(frost, 0.79 + (x - 358) / 207 - (y - 151) / 120, r),
  )
  j.paint("M427 133L390 120L341 127L396 149L418 143Z", ink)
  j.oval(391, 130, 20, 19, cream)
  j.oval(392, 130, 12, 13, ink)
  j.oval(397, 124, 5.6, 6, "#ffffff")
  j.paint("M421 128Q448 131 475 151L420 149Z", ink)
  j.paint("M418 151L462 153L418 165Z", cobalt[2])
  j.paint("M329 165Q298 121 246 180Q191 242 151 253L189 252L150 288Q269 272 319 220Z", (x, y, r) =>
    tone(cobalt, 0.39 - (y - 198) / 179 + (x - 259) / 276, r),
  )
  j.paint("M327 178Q281 142 248 185L213 217Q301 213 327 178Z", (x, y, r) => tone(cobalt, 0.59 + 0.13 * Math.sin(x / 15), r))
  j.paint("M329 190Q258 225 213 220Q241 263 319 216Z", ink)
  j.paint("M318 204L289 223L257 235L227 232Q258 226 318 204Z", cream)
  j.paint("M287 236Q220 243 178 276Q245 260 287 236Z", blue[4])
  for (const [x, y] of [
    [223, 219],
    [248, 212],
    [271, 207],
    [295, 198],
  ])
    j.line(x, y, x + 13, y + 28, 9, cobalt[2])
  j.paint("M269 176Q299 165 323 180L303 182L277 192Z", blue[6])

  // The reader, a bound score and two phrases that meet overhead.
  const pose = p.silicon(590, 224, 0.89, 3)
  paint("M463 245L590 278L727 243L716 352Q645 361 591 384Q525 353 477 352Z", (x, y, r) =>
    tone(iris, 0.25 + (y - 344) / 470 + 0.17 * Math.sin(x / 85), r),
  )
  paint("M479 236Q547 229 594 278Q644 230 708 230L701 333Q630 338 592 368Q542 333 488 338Z", (x, y, r) =>
    tone(
      ["#a498aa", "#d0b6a2", "#ffce83", "#fee3a5", "#fff4ca", "#fffce9"],
      0.65 + Math.min(0.35, Math.abs(x - 595) / 176) - (y - 292) / 376,
      r * 0.88 + 0.066,
    ),
  )
  oval(463, 280, 14, 19, blue[3])
  oval(464, 274, 16, 11, blue[5])
  oval(724, 281, 14, 17, blue[2])
  oval(725, 273, 14, 10, blue[4])
  for (let s of [-1, 1]) {
    for (let i = 0; i < 5; i++) trace(p, `M${592 + 90 * s} ${263 + i * 10}q${-42 * s} 1 ${-71 * s} 23`, ink, 1.85, 0.84)
    trace(p, `M${592 + 73 * s} 301v-26l${-36 * s} 9v28`, ink, 3)
    for (const [x, y] of [
      [73, 302],
      [37, 314],
    ])
      trace(p, `M${586 + s * x} ${y}l5 -1`, ink, 7)
  }
  trace(p, "M594 282L592 365", gold[3], 3)
  paint("M593 361L609 352L618 421L606 409L599 425Z", rose[3])
  note(p, 491, 111, -11, 0.8, rose)
  note(p, 561, 70, 12, 0.75, iris, true)
  note(p, 665, 93, -14, 0.84, teal)
  note(p, 699, 156, 21, 0.49, blue)
  return p.finish(pose)
}
