import { blue, cream, gold, ink, iris, pen, red, rose, teal, tone, trace, type Pen } from "./engine"

const pine = ["#0c1643", "#12346c", "#005275", "#027685", "#18969a", "#3fbea0", "#94d792"]
const sunset = ["#74173a", "#ad2532", "#de342c", "#fc6324", "#ff9f3a", "#ffc840", "#ffe689", "#fff6d1"]
const snow = ["#5a74be", "#71aada", "#99d8f0", "#d4f0ef", "#fff9d8"]
const haze = ["#98518a", "#ca7d90", "#ff9385", "#ffbb76", "#ffe596", "#fff7d4"]
const sea = ["#121d69", "#133e98", "#1371c6", "#069fe2", "#16c5da", "#59dee1", "#abeeef", "#edfff6"]

function fir(p: Pen, x: number, y: number, h: number, pal: string[], light: number, side: number) {
  const { paint, line } = p.place(x, y, 0, h / 100)
  line(0, 2, 0, -90, 4.8, pal[0])
  paint(
    "M0-101L10-71L6-72L16-50L10-52L21-31L13-33L27-9L5-14L0-10L-26-8L-13-32L-22-29L-12-50L-16-49L-6-71L-10-70Z",
    (x, y, r) => tone(pal, light + (side * x) / 77 - y / 472 + Math.cos(y * 0.3) * 0.07, r * 0.9 + 0.055),
  )
}

export function confluence() {
  const p = pen(2712)
  const { oval, paint } = p
  // A low, interrupted sun and the last geese above the pass.
  oval(552, 103, 73, 73, (x, y, r) => {
    if ((y > 101 && y < 115 && x < 535) || (y > 79 && y < 90 && x > 575) || (y > 143 && y < 156 && x > 525)) return null
    return tone(sunset, 0.68 - (y - 53) / 300 + (x - 546) / 896, r * 0.86 + 0.07)
  })
  paint("M415 109Q448 98 474 105H543Q504 111 437 113Z", cream)
  for (const [x, y, s] of [
    [705, 64, 0.85],
    [666, 89, 0.56],
    [757, 46, 0.53],
  ]) {
    p.place(x, y, 0, s).paint("M-36-10Q-13-12 0 1Q13-17 36-16Q9-5 0 13Q-7-1-36-10Z", ink)
  }
  // Three receding silhouettes at the head of the two valleys.
  paint("M284 206L423 139L485 178L513 171L589 197L672 157L693 164L746 134L918 221Z", (x, y, r) =>
    tone(x < 556 ? haze : snow, 0.87 - (y - 120) / 176, r),
  )
  paint("M349 217L487 182L548 194L578 189L637 209L742 157L812 233Z", (x, y, r) =>
    tone(x < 557 ? rose : iris, 0.83 - (y - 168) / 164, r),
  )
  paint("M144 213L230 136L261 150L335 61L383 114L391 110L428 153L446 149L528 213Z", (x, y, r) =>
    tone(red, 0.78 - (y - 91) / 230 + 0.07 * Math.sin((x + y) / 16), r),
  )
  paint("M334 63L324 144L300 168L304 215L173 219L235 169L253 176Z", (x, y, r) =>
    tone(sunset, 0.44 - (y - 96) / 402 + 0.12 * Math.sin((x + y * 0.45) / 14), r),
  )
  paint("M335 63L387 129L350 111L354 138L331 117L302 143L306 122L274 147Z", (x, y, r) =>
    tone(haze, 0.93 - (y - 77) / 211, r * 0.86 + 0.07),
  )
  paint("M333 79L365 119L342 102L326 96L323 110Z", cream)
  paint("M368 119L435 173L463 198L380 170Z", (x, y, r) => tone(gold, 0.62 - (y - 122) / 126, r))
  paint("M679 204L776 129L783 135L856 52L940 148L956 131L1057 236L746 246Z", (x, y, r) =>
    tone(blue, 0.74 - (y - 104) / 240 + 0.1 * Math.sin((x + y * 0.5) / 13), r),
  )
  paint("M852 54L869 135L892 153L882 165L940 220L985 206L908 110Z", (x, y, r) =>
    tone(blue, 0.33 - (y - 108) / 540 + 0.08 * Math.sin((x - y) / 11), r),
  )
  paint("M854 54L917 125L886 112L891 134L851 106L833 139L820 125L782 156Z", (x, y, r) =>
    tone(snow, 0.86 - (y - 85) / 145, r * 0.84 + 0.08),
  )
  paint("M839 119L823 183L799 187L742 206L787 162Z", (x, y, r) => tone(blue, 0.45 + (y - 164) / 216, r))
  paint("M848 67L865 88L845 85L820 109Z", cream)
  // One channel opens to either side of a dark island, joining in the foreground.
  paint("M185 210Q336 184 516 223Q637 245 713 202L1008 223L917 309L356 338Z", (x, y, r) =>
    tone(x < 542 ? red : blue, 0.32 + (y - 200) / 309 + 0.15 * Math.sin(x / 67), r),
  )
  paint(
    "M320 198C537 176 494 254 608 236C725 219 694 176 870 190Q687 195 755 227Q801 255 751 276C712 300 934 298 917 357Q839 353 720 405L895 411L743 426L811 443L436 443L491 424L291 407Q388 392 399 378C466 353 271 339 328 311C378 286 531 286 452 256Q402 233 459 215Q413 193 320 198Z",
    (x, y, r) => {
      const glint = 0.13 * Math.sin(x / 32 + y * 1.19) + 0.09 * Math.sin(x / 17 - y * 3)
      if (x < 593 - (y - 245) * 0.58) return tone(sunset, 0.78 - (y - 220) / 485 + glint, r)
      return tone(sea, 0.72 - (y - 193) / 557 + glint, r)
    },
  )
  paint("M415 212Q550 181 607 215Q648 210 761 178L716 205Q638 239 590 239L523 228Z", (x, y, r) =>
    tone(iris, 0.34 + (584 - x) / 592, r),
  )
  paint("M388 193Q494 187 506 225L560 247Q500 238 495 222Q477 207 388 193Z", cream)
  paint("M670 238Q740 222 720 211Q769 222 670 238Z", snow[4])
  // Reflected sky keeps the little passenger legible against both currents.
  paint(
    "M336 194C483 184 489 200 558 229Q599 246 657 219C725 181 801 201 893 191Q768 215 756 209Q714 219 693 241C633 290 818 279 819 297L776 309L448 320L481 294Q566 263 471 222Q425 200 336 194Z",
    (x, y, r) => tone(x < 563 ? haze : snow, 0.97 - 0.12 * Math.sin(y * 0.38), 0.073 + r * 0.85),
  )
  paint("M328 196Q488 173 576 232Q563 241 510 220Q446 195 328 196Z", "cut")
  paint("M657 222Q711 177 835 194Q724 201 666 244Q631 268 753 260Q651 279 637 246Z", "cut")
  paint("M341 190C522 176 515 230 545 252C577 293 415 275 389 320Q364 300 465 277C587 253 452 193 341 190Z", cream)
  paint("M421 177Q559 207 599 176Q652 190 747 169Q672 237 588 224Q526 220 421 177Z", "cut")
  paint("M346 201C449 184 545 253 469 268L407 283Q542 272 486 225Q428 197 346 201Z", (x, y, r) =>
    tone(gold, 0.52 + (y - 214) / 479, r),
  )
  paint("M856 194C727 189 698 204 672 230C641 261 721 272 767 271Q698 265 704 241Q713 210 856 194Z", (x, y, r) =>
    tone(blue, 0.67 - (y - 213) / 488, r),
  )
  // Taper the banks to leave white paper below the trees.
  paint(
    "M126 233Q257 156 419 234L462 258L387 251L469 277Q302 297 356 317C372 340 438 342 453 369L165 364L236 343L121 320L205 305L142 285L187 277Z",
    (x, y, r) => tone(red, 0.51 - (y - 254) / 275 + 0.13 * Math.cos((x - 295) / 72), r),
  )
  paint(
    "M959 182L1067 267L988 254L1084 297L1013 310L1067 331L966 341L1016 365L851 362Q903 341 833 319Q755 299 734 285Q816 269 771 240Z",
    (x, y, r) => tone(teal, 0.5 - (y - 238) / 267 + 0.12 * Math.cos((x - 827) / 68), r),
  )
  // The high meadows and firs.
  for (const [x, y, h] of [
    [195, 281, 63],
    [225, 273, 108],
    [262, 271, 70],
    [295, 268, 110],
    [318, 269, 61],
    [341, 266, 72],
    [370, 266, 44],
    [392, 258, 37],
    [409, 265, 34],
  ])
    fir(p, x, y, h, red, 0.25, 1)
  for (const [x, y, h] of [
    [792, 254, 58],
    [820, 254, 40],
    [840, 251, 71],
    [868, 251, 108],
    [901, 245, 73],
    [928, 243, 109],
    [956, 245, 58],
    [975, 257, 82],
  ])
    fir(p, x, y, h, pine, 0.25, -1)
  paint("M185 287L262 266L385 254Q334 272 286 292L376 295L306 318L428 360L200 341Z", (x, y, r) =>
    tone(sunset, 0.51 - (y - 262) / 195 + 0.21 * Math.cos((x + y) / 43), r),
  )
  paint("M757 283Q829 254 991 240L958 285L912 319L795 301L875 278Z", (x, y, r) =>
    tone(teal, 0.71 - (y - 273) / 126 + 0.16 * Math.sin(x / 34), r),
  )
  for (const [x, y, h] of [
    [159, 341, 94],
    [210, 353, 199],
    [264, 355, 144],
    [318, 363, 92],
    [367, 367, 54],
  ])
    fir(p, x, y, h, ["#30133a", "#600f3e", "#9e1434", "#e94b28", "#ff972e"], 0.11, 1)
  for (const [x, y, h] of [
    [837, 324, 43],
    [876, 341, 75],
    [920, 358, 135],
    [966, 347, 195],
    [1015, 345, 104],
    [1053, 344, 58],
  ])
    fir(p, x, y, h, pine, 0.1, -1)
  paint("M114 357Q238 318 393 372L442 375L339 385L218 377L259 360Z", (x, y, r) => tone(rose, 0.23 + (x - 241) / 555, r))
  paint("M804 338Q981 326 1085 359L963 357L991 368L855 375L928 355Z", (x, y, r) => tone(blue, 0.22 + (943 - x) / 413, r))
  // Reflections that break into short horizontal strokes.
  for (const [x, y, w] of [
    [385, 296, 66],
    [412, 311, 84],
    [469, 292, 109],
    [734, 278, 49],
    [703, 267, 79],
    [723, 335, 129],
    [765, 351, 37],
    [482, 384, 82],
    [343, 404, 92],
    [388, 418, 127],
    [529, 432, 138],
    [570, 412, 220],
    [699, 399, 114],
    [664, 381, 174],
    [583, 260, 78],
  ]) {
    p.line(x, y, x + w, y, 5, cream)
  }
  // A lacquered canoe with one passenger.
  const pose = p.silicon(594, 285, 0.748, -5)
  p.paint("M423 304Q570 360 769 300L709 365Q595 382 494 361Z", (x, y, r) =>
    tone(red, 0.26 + 0.13 * Math.sin(x / 25) - (y - 331) / 128, r),
  )
  p.paint("M423 304Q569 347 769 300L742 327Q600 363 447 326Z", (x, y, r) => tone(gold, 0.51 + (338 - y) / 106, r))
  p.paint("M497 355Q604 378 708 356L696 371Q590 386 515 366Z", ink)
  p.line(567, 313, 669, 382, 10, ink)
  p.paint("M628 361L641 346L698 382L675 401Z", gold[3])
  trace(p, "M423 303Q590 354 769 300", cream, 3)
  trace(p, "M499 398H650M542 386H612M674 416H771", cream, 4)
  return p.finish(pose)
}
