import type { Illustration } from "./index"

type Point = [number, number]
type Air = { origin: Point; drift: number; mask: string }
type Scene = {
  air?: Air
  // A seam through untouched paper allows separate bodies to drift on the same current.
  seam?: string
  weight?: number
  threads?: string[]
  glints?: Point[]
  ripple?: Point
  scales?: boolean
  flying?: boolean
}

export const scenes: Partial<Record<Illustration, Scene>> = {
  "flying-fish": {
    ripple: [700, 172], flying: true, scales: true,
    threads: ["M219 218Q480 200 771 165L852 145"],
    glints: [[876, 141]],
  },
  "silk-panther": {
    threads: [
      "M36 72C103 12 112 111 182 69Q276 5 351 98",
      "M32 100C86 45 128 137 178 88Q234 24 323 68",
      "M39 123C97 72 121 165 180 99Q242 28 329 74",
    ],
    glints: [[845, 94]],
  },
  "leafy-dragon": { scales: true, ripple: [118, 206], glints: [[832, 139]] },
  glasswing: { flying: true, ripple: [636, 156], glints: [[734, 118]] },
  "mosaic-turtle": {
    ripple: [523, 166],
    glints: [[523, 166], [500, 88], [398, 103], [318, 164], [355, 229], [446, 236], [590, 227], [641, 163]],
  },
  "sugar-glider": { scales: true, flying: true, glints: [[750, 117]] },
  "silk-betta": { scales: true, ripple: [610, 170], glints: [[847, 163]] },
  quetzal: {
    flying: true, glints: [[869, 112]],
    threads: [
      "M123 102C116 62 20 103 76 142S183 108 299 170S474 278 641 207",
      "M88 300C49 347 5 272 76 247C225 160 275 259 409 269S562 228 638 211",
      "M169 337C143 355 117 290 216 294S277 364 458 274",
    ],
  },
  nautilus: {
    ripple: [257, 195], glints: [[440, 176]],
    threads: ["M257 195C241 170 221 219 270 225C327 230 315 127 246 121C114 115 125 321 290 318C332 317 360 300 381 261"],
  },
  "star-whale": {
    threads: [
      "M314 220L351 194L428 180L451 166L477 188L494 154L550 169L591 164L610 141L635 112L669 111L695 131L718 94L758 78L781 60L818 44",
      "M346 379L389 369L419 344L471 318L496 292L532 271L568 264L602 230L631 210",
    ],
    glints: [[314, 220], [351, 194], [428, 180], [477, 188], [511, 199], [550, 169], [610, 141], [669, 111], [718, 94], [781, 60], [818, 44]],
  },
  "pilot-fish": {
    air: { origin: [394, 140], drift: 51, mask: "M375 0H474V137H388Z" },
    seam: "M0 0H474L480 140L526 181V230L460 400H0Z",
    glints: [[393, 173], [565, 188]],
  },
  "silk-swifts": {
    threads: ["M449 195Q481 220 505 218Q496 246 452 263Q390 288 436 332L551 358",
      "M578 180Q568 204 539 208L514 218Q503 251 461 268Q390 298 436 332L551 382"],
    flying: true,
  },
  wingbeat: {
    seam: "M0 0H470L482 95L543 142L564 163L570 246L537 400H0Z",
    glints: [[492, 147], [583, 167]], scales: true,
  },
  "jelly-bells": {
    air: { origin: [238, 216], drift: -22, mask: "M214 145H269V221H241V213H214Z" },
    threads: ["M305 252C354 198 315 156 424 97", "M306 254Q439 211 481 205Q549 193 568 146",
      "M306 253Q429 187 540 215Q590 210 621 172L739 138"],
    weight: 3,
  },
  "flying-loom": {
    threads: ["M242 227C284 196 301 174 353 213S438 264 561 188",
      "M317 258C339 180 398 258 480 229L643 169",
      "M277 246Q347 197 378 235T492 231L633 155"],
    flying: true,
  },
  cuttlefish: { scales: true, glints: [[599, 136]] },
  "lens-diver": {
    air: { origin: [325, 94], drift: 22, mask: "M286 0H373V96H328L306 78H286Z" },
    seam: "M0 0H474L461 152L456 161L458 199L413 269V400H0Z",
    glints: [[477, 147], [526, 51], [482, 258], [715, 141]],
  },
  bower: {
    flying: true,
    threads: ["M394 185Q494 280 588 199Q673 163 681 40",
      "M398 186Q508 332 602 239Q731 294 775 239"],
  },
  "flying-dragon": { scales: true, flying: true, glints: [[761, 118]] },
  encounter: {
    air: { origin: [616, 105], drift: 64, mask: "M600 0H707V81H653L618 101H600Z" },
    seam: "M0 0H525V400H0Z", glints: [[503, 169], [398, 133]], scales: true,
  },
  "mechanical-diver": {
    air: { origin: [128, 103], drift: 41, mask: "M101 0H190V86L139 105H101Z" },
    threads: [
      "M702 62C634 56 670 148 562 148L503 148C311 224 374 28 222 69",
      "M699 131C653 124 626 190 565 154L503 148C311 224 374 28 222 69",
      "M670 201C636 185 594 236 561 158L503 148C311 224 374 28 222 69",
    ],
    glints: [[144, 144], [543, 142]],
  },
  weaver: {
    threads: ["M190 105C249 126 258 196 375 184", "M158 208C250 154 263 251 377 191",
      "M220 254C274 216 296 286 381 194"],
  },
  chameleon: { scales: true, glints: [[717, 75]] },
  "firefly-lantern": { glints: [[172, 271], [499, 267], [824, 273]], flying: true },
  "mechanical-heart": { glints: [[583, 188], [731, 214], [845, 237]] },
  "hermit-crab": { glints: [[413, 181]] },
  microscope: { glints: [[561, 256]] },
  "grafted-tree": { flying: true },
}

// Sample true arc length once so light moves at a constant speed around each bend.
export function trace(path: string) {
  const line = document.createElementNS("http://www.w3.org/2000/svg", "path")
  line.setAttribute("d", path)
  const length = line.getTotalLength()
  return Array.from({ length: Math.ceil(length / 3) }, (_, i) => line.getPointAtLength(i * 3))
}

type Pen = CanvasRenderingContext2D
const tau = Math.PI * 2

export function airTrail(ctx: Pen, air: Air, t: number) {
  const [x, y] = air.origin
  for (let i = 0; i < 8; i++) {
    const life = (t * (.23 + (i % 3) * .02) + .126 * i) % 1
    const r = (3.3 + (i * 17 % 9)) * (.54 + life)
    const cx = x + Math.sin(t * 1.6 + i * 3) * (4 + life * 10) + air.drift * life
    const cy = y - (y + 5) * life ** 1.12
    const alpha = Math.min(1, life * 12, (1 - life) * 8)
    // Small motes ring each bubble. The top left stays clear for the reflection.
    for (let a = 0; a < 14; a++) {
      const angle = tau * a / 14
      ctx.fillStyle = a < 6 ? "#278deb" : "#42c9ed"
      ctx.globalAlpha = (a === 9 ? .08 : .76) * alpha
      ctx.beginPath()
      ctx.arc(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, Math.min(1.9, .23 * r), 0, tau)
      ctx.fill()
    }
    ctx.globalAlpha = alpha * .36
    ctx.fillStyle = "#9bdffc"
    ctx.beginPath()
    ctx.arc(cx + r * .22, cy + r * .2, .7 * r, 0, tau)
    ctx.fill()
  }
}

export function stitch(ctx: Pen, path: DOMPoint[], cycle: number) {
  for (let j = 0; j < 9; j++) {
    const pt = path[Math.floor(cycle * (path.length + 10)) - j]
    if (!pt) continue
    ctx.globalAlpha = .95 - j * .098
    ctx.fillStyle = j < 2 ? "#fffed7" : "#ffd252"
    ctx.beginPath()
    ctx.arc(pt.x, pt.y, j === 0 ? 3.3 : 2.1, 0, tau)
    ctx.fill()
  }
}

export function reflection(ctx: Pen, [x, y]: Point, cycle: number) {
  if (cycle > .2) return
  const strength = Math.sin(cycle * Math.PI * 5) ** 2
  ctx.globalAlpha = strength
  ctx.fillStyle = "#ffffed"
  ctx.beginPath()
  for (let k = 0; k < 8; k++) {
    const r = (k % 2 ? 2.2 : 10) * (.5 + strength * .5)
    ctx.lineTo(x + Math.cos(k * tau / 8) * r, y + Math.sin(k * tau / 8) * r)
  }
  ctx.fill()
}
