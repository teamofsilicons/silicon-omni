import { bodyPath } from "./Silicon"
import { bands, beam, depth, front, leaves, side, sproutPoint } from "./focusInk"
import { matrix, tone } from "./FocusMatrix"

const violet = ["#191559", "#32219e", "#5640da", "#8c55ed", "#be9efe", "#f8dfff"]
const ocean = ["#101850", "#132790", "#1646d9", "#106afb", "#009bee", "#20c9eb", "#95f4ef"]
const ice = ["#136acb", "#0ab8df", "#73dfee", "#aef3f0", "#ddfaf7", "#fffcea"]
const coral = ["#a5095b", "#ff1569", "#ff473a", "#ff8928", "#ffc53e", "#fff4af"]
const blue = ["#131648", "#19247c", "#253ab5", "#1c5bfd", "#3898f8"]
const fern = ["#062f55", "#00596a", "#008884", "#1fb985", "#7cce88", "#d5ee8c"]

export function spectrum() {
  const { paint, print } = matrix(375)
  for (const [i, band] of bands.entries()) {
    paint(band.shape, (x, y, r) => tone(band.colors, .5 - .26 * Math.cos(x / 68 - i * .66)
      + .12 * Math.sin(y / 7 + i) + (x > 450 ? .18 : 0), r))
    paint(band.cut, (x, y, r) => tone(band.colors, .13 + .14 * Math.sin(x / 50) + (x > 380 ? .18 : 0), r))
  }
  return print(x => x < 400 ? .96 : .78)
}

export function crystal() {
  const { paint, print } = matrix(917)
  // Back facet, reflected spectrum at the tip and a dark edge at the base.
  paint(side, (x, y, r) => tone(ocean, .86 - y / 580, r))
  paint("M515 65L589 32 603 54 529 84Z", (x, y, r) => tone(coral, (x - 504) / 100, r))
  paint("M536 56L559 45 761 386 724 410Z", (x, y, r) => tone(violet, 1 - y / 485, r))
  paint("M567 44L589 33 790 369 777 376Z", (x, y, r) => tone(ice, .87 - y / 840, r))
  paint("M589 32L791 369 786 371 583 35Z", (x, y, r) => tone(blue, .67 - y / 670, r))
  paint("M649 293L749 298 790 368 720 415Z", (x, y, r) => tone(blue, (410 - y) / 150, r))
  paint("M710 392L787 365 789 369 721 414Z", (x, y, r) => tone(blue, .14, r))

  // Light entering the front face, with two clear diagonal reflections.
  paint(front, (x, y, r) => tone(ice, .21 + (y + (x - 515) * 1.65) / 920, r * .86 + .07))
  paint("M306 417L515 65 518 82 322 415Z", (x, y, r) => tone(ocean, .21 + (y - 65) / 675, r))
  paint("M519 84L553 140 379 414 343 414Z", (x, y, r) => tone(ice, .96, r * .85 + .08))
  paint("M557 149L563 160 404 411 394 414Z", "#fffff9")
  paint("M608 225L721 414 430 413Z", (x, y, r) => tone(violet, .96 - (x - 490) / 388, r))
  paint("M610 230L672 334 484 400Z", (x, y, r) => tone(ice, (710 - x) / 198, r))
  paint("M306 416L407 369 697 371 722 415Z", (x, y, r) => tone(blue, (427 - y) / 68, r))
  paint("M307 416L413 377 639 412Z", (x, y, r) => tone(violet, (569 - x) / 191, r))
  paint("M455 412L676 383 706 412Z", (x, y, r) => tone(violet, (701 - x) / 390, r))
  paint("M340 409L402 389 393 405Z", (x, y, r) => tone(coral, (x - 330) / 94, r))
  paint("M513 69L515 65 723 415 708 408Z", (x, y, r) => tone(blue, .68 - y / 605, r))

  // A single split ray, warm at the source and cool at the Silicon.
  paint(beam, (x, y, r) => tone(coral, .24 + (x - 558) / 636 + (y - 255) / 45, r))
  paint("M558 267L851 273 851 289Z", (x, y, r) => tone(ocean, (288 - y) / 20, r))
  paint("M558 267L851 260 852 275Z", (x, y, r) => r < .24 ? "#ffe373" : "#fffae2")
  return print(x => .75 - (x - 300) / 600)
}

export function star() {
  const { paint, print } = matrix(683)
  paint("M491 197L540 232 555 159 569 236 620 206 594 251 666 266 589 280 623 334 570 302 555 368 540 299 487 333 518 280 458 267 520 250Z",
    (x, y, r) => tone(coral, 1.09 - Math.hypot(x - 558, y - 267) / 79, .09 + r * .83))
  paint("M517 223L547 248 555 203 565 249 597 230 576 260 623 265 574 273 594 305 565 284 555 330 547 283 520 302 539 273 499 267 541 259Z", "#fffef5")
  return print(() => .46, 0)
}

export function sprout() {
  // Rotate the contours into the shared grid, keeping the cells themselves upright.
  const { paint, print } = matrix(118, sproutPoint)
  paint("M111 61L112 40 118 40 118 65Z", "#141949")
  paint(leaves[0], (x, y, r) => tone(fern, (968 - x) / 83, r))
  paint("M110 43Q86 45 77 23Z", (x, y, r) => tone(fern, (968 - x) / 150, r))
  paint(leaves[1], (x, y, r) => tone(fern, (x - 932) / 99, r))
  paint("M118 42Q145 42 154 18Z", (x, y, r) => tone(fern, (x - 958) / 124, r))

  paint(depth, (x, y, r) => tone(blue, .36 - (y - 120) / 720, r))
  const tops = ["M80 60L97 51H177L160 60Z", "M160 70L177 61H197L180 70Z", "M180 80L197 71H207L190 80Z", "M190 100L207 91H217L200 100Z"]
  for (const facet of tops) paint(facet, (x, y, r) => tone(ocean, (1170 - x) / 227, r))

  paint(bodyPath, (x, y, r) => tone(ocean, .77 - (x - 840) / 554 - (y - 258) / 552, .065 + r * .89))
  paint("M40 100H50V80H60V70H80V60H160V70H139V78H85V88H69V112H55V156H40Z",
    (x, y, r) => tone(ice, .96 - (x - 822) / 312 - (y - 120) / 396, r))
  paint("M141 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H50V160H40V148H55V160H76V166H142V151H164V139H181V97H165V83H141Z",
    (x, y, r) => tone(ocean, .74 - (x - 820) / 547 - (y - 220) / 680, r))
  paint("M164 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H147V164H170V149H187V105H178V91H164Z",
    (x, y, r) => tone(blue, (1120 - x) / 364, r))
  paint("M89 90H119V94H89Z", "#c6fffa")
  paint("M54 137H75V146H54Z", (x, y, r) => tone(violet, .84, r))
  paint("M153 137H174V146H153Z", (x, y, r) => tone(violet, .78, r))
  return print(() => .04)
}
