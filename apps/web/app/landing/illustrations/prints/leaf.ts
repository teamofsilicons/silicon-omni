import { blue, cream, gold, ink, iris, pen, red, rose, teal, tone, trace } from "./engine"

const jade = ["#072646", "#00476a", "#006971", "#00907d", "#1abe8a", "#76d787", "#bded94", "#f0ffc1"]
const petal = ["#781248", "#b5084d", "#e00557", "#ff2261", "#fa5c62", "#ff9794", "#ffc6a8", "#fff2c9"]
const stream = ["#0b1451", "#133595", "#125dda", "#0489df", "#00b7d9", "#49d9d6", "#a2f6de", "#e6ffd8"]
export function leaf() {
  const p = pen(8734)
  const { paint, oval, line } = p
  // Three bends. White gaps let the current stay legible between the banks.
  paint("M125 229C276 340 355 130 400 248C410 203 367 312 189 281Q134 268 125 229Z", (x, y, r) =>
    tone(teal, 0.55 + 0.15 * Math.cos((x + y) / 36), r),
  )
  paint(
    "M179 309C305 318 399 239 458 244Q389 271 383 319C370 362 775 351 844 316Q1031 234 1075 344C946 255 850 374 779 379C688 404 301 401 309 340Q321 319 334 310Q254 345 179 309Z",
    (x, y, r) => tone(x < 400 + 0.58 * (y - 299) ? gold : stream, 0.62 - (y - 319) / 218 + 0.15 * Math.sin((x + y) / 36), r),
  )
  paint("M131 362C183 391 240 311 347 347C232 344 194 420 131 362Z", (x, y, r) => tone(red, 0.57 + (x - 239) / 255, r))
  paint("M208 413C241 372 289 347 364 389C432 425 550 370 744 376Q538 393 487 429C391 474 317 354 208 413Z", (x, y, r) =>
    tone(x < 415 ? rose : iris, 0.45 + 0.19 * Math.sin((x - y) / 25), r),
  )
  paint("M255 428Q288 371 376 428Q289 392 255 428Z", gold[4])
  paint("M488 445C624 351 734 461 865 342C807 430 703 442 643 437Q562 420 488 445Z", (x, y, r) =>
    tone(blue, 0.31 + 0.24 * Math.cos((x + y) / 38), r),
  )
  paint(
    "M673 388C790 361 947 217 1071 303Q1012 198 910 231C802 256 791 335 655 328Q779 324 927 262C823 288 751 370 673 388Z",
    (x, y, r) => tone(stream, 0.56 + (y - 283) / 199 + 0.13 * Math.cos(x / 43), r),
  )
  paint("M745 445C934 382 866 239 1076 313C879 279 964 420 745 445Z", (x, y, r) =>
    tone(blue, 0.34 + 0.21 * Math.sin(x / 42), r),
  )
  paint("M911 405C987 313 997 342 1052 363Q999 354 911 405Z", (x, y, r) => tone(teal, 0.47 + (y - 301) / 420, r))
  for (const [x, y, w] of [
    [372, 370, 126],
    [483, 389, 125],
    [506, 354, 101],
    [598, 368, 95],
    [666, 406, 53],
    [268, 315, 69],
    [894, 227, 80],
    [939, 312, 76],
    [955, 243, 57],
    [970, 286, 35],
  ])
    line(x, y, x + w, y, 5, cream)
  // A half-submerged lily pad.
  oval(256, 245, 137, 36, (x, y, r) => tone(jade, 0.46 - (y - 241) / 142 + 0.12 * Math.sin(x / 32), r))
  paint("M119 241Q167 177 386 231L300 242L384 255Q240 302 119 241Z", (x, y, r) =>
    tone(jade, 0.57 + (x - 306) / 532 - 0.15 * Math.sin(x / 38), r),
  )
  paint("M143 250L279 243L194 265L294 249L264 279L318 247L350 270L333 247Z", teal[2])
  // Open flower with three ranks of lantern-shaped petals.
  for (const [a, s] of [
    [-24, 0.89],
    [24, 0.91],
    [0, 1.08],
    [-54, 0.91],
    [56, 0.96],
    [-75, 0.84],
    [79, 0.81],
    [-33, 0.72],
    [35, 0.72],
    [3, 0.57],
  ]) {
    const { paint } = p.place(273, 224, a, s * 0.89)
    paint("M0 1C-74-31-58-105 0-178C60-111 68-41 0 1Z", (x, y, r) =>
      tone(petal, 0.19 - y / 321 + x / 304 - 0.07 * Math.sin(x / 7), r),
    )
    paint("M-8-9C-53-56-31-120 0-178Q-20-88-8-9Z", (x, y, r) => tone(petal, 0.44 - y / 317, r))
    paint("M7-13Q44-95 0-178Q21-105 7-13Z", (x, y, r) => tone(rose, 0.2 - y / 380, r))
  }
  for (const [x, y] of [
    [267, 195],
    [278, 186],
    [296, 194],
    [310, 179],
    [324, 200],
  ]) {
    line(x, y, 293, 233, 5, gold[3])
    oval(x, y, 6, 8, gold[5])
  }
  paint("M158 170Q201 221 279 207Q349 215 384 170C336 266 190 253 158 170Z", (x, y, r) =>
    tone(petal, 0.43 + (216 - y) / 140 + 0.1 * Math.sin(x / 31), r),
  )
  paint("M251 227Q290 202 322 205Q301 238 251 227Z", red[4])
  // A blue river skimmer. Transparent wing windows are left unprinted.
  const d = p.place(856, 125, -18, 0.82)
  for (const side of [1, -1]) {
    const wing = p.place(866, 124, side === 1 ? -18 : 162, 0.82, side === -1)
    wing.paint("M-16-5C-42-35-29-97 4-103Q49-101 13-2Z", (x, y, r) => tone(blue, 0.28 - y / 240 + x / 165, r))
    wing.paint("M0-8C-19-35-15-86 2-88Q25-79 0-8Z", (x, y, r) => tone(blue, 0.75 - y / 540, r))
    wing.paint("M-1-1C39-17 74-110 139-88Q200-53 0 7Z", (x, y, r) => tone(blue, 0.44 + x / 459 + 0.16 * Math.cos(x / 23), r))
    wing.paint("M18-6Q133-115 137-64Q136-32 18-6Z", (x, y, r) => tone(blue, 0.79 + 0.14 * Math.cos(x / 16), r))
    trace(p, "M7-4Q78-39 144-68M79-42L89-77M79-42L103-35M1-8L3-92", blue[2], 2, 0.67, wing.pose)
  }
  d.paint("M-50-3C-4-21 100-10 193 0Q87 11-49 8Z", (x, y, r) => tone(iris, 0.36 + 0.21 * Math.cos(x * 0.26), r))
  d.oval(-6, 0, 34, 16, ink)
  d.oval(-9, -4, 24, 9, blue[5])
  d.oval(-48, 0, 20, 20, ink)
  d.oval(-53, -8, 8, 9, jade[4])
  d.oval(-49, 6, 8, 9, blue[4])
  // The curled autumn leaf lifts above the water at the prow.
  paint("M397 272Q499 240 679 258Q769 258 814 198Q818 282 720 330Q548 380 397 272Z", (x, y, r) =>
    tone(jade, 0.35 + (x - 639) / 890 + (y - 271) / 233, r),
  )
  const pose = p.silicon(586, 220, 1.13, -6)
  paint(
    "M401 274Q440 266 477 276L477 289L498 278Q586 306 691 270L686 285L712 265Q769 262 815 191Q802 263 759 291L761 304L718 312L721 320L624 345L623 336L599 349Q467 365 401 274Z",
    (x, y, r) => tone(jade, 0.74 - (y - 268) / 130 + 0.09 * Math.cos((x - y * 0.8) / 32), r),
  )
  paint("M404 277Q560 400 790 242C645 383 476 378 404 277Z", (x, y, r) => tone(jade, 0.19 + (x - 575) / 879, r))
  paint("M401 273C474 308 691 353 815 190C726 354 484 335 401 273Z", (x, y, r) => tone(jade, 0.93 + (x - 628) / 889, r))
  for (const [x, y] of [
    [484, 307],
    [540, 319],
    [593, 319],
    [644, 310],
    [699, 291],
    [733, 272],
  ]) {
    trace(p, `M${x} ${y}l35 20`, jade[5], 2.8, 0.74)
  }
  paint("M426 284Q367 278 434 226Q403 261 430 275Z", jade[2])
  return p.finish(pose)
}
