import { bodyPath } from "./Silicon"
import { bands, beam, depth, front, leaves, side, sproutPoint } from "./focusInk"
import { matrix, tone } from "./FocusMatrix"

const violet = ["#191559", "#32219e", "#5640da", "#8c55ed", "#be9efe", "#f8dfff"]
const ocean = ["#131849", "#162784", "#173db5", "#175ee4", "#148fe0", "#12c1e2", "#87eeed"]
const ice = ["#136acb", "#0ab8df", "#73dfee", "#aef3f0", "#ddfaf7", "#fffcea"]
const coral = ["#a5095b", "#ff1569", "#ff473a", "#ff8928", "#ffc53e", "#fff4af"]
const blue = ["#131648", "#19247c", "#253ab5", "#1c5bfd", "#3898f8"]
const fern = ["#062f55", "#00596a", "#008884", "#1fb985", "#7cce88", "#d5ee8c"]

export function spectrum() {
  const { paint, print } = matrix(375)
  for (const [i, band] of bands.entries()) {
    paint(band.shape, (x, y, r) => {
      // At the free end, let the dots thin out without a hard vertical cut.
      if (x - band.x < 76 * r) return null
      const edge = Math.abs(y - band.y - 11) / 18
      const light = .64 - edge * .34 - .24 * Math.cos(x / 59 - i * .38)
      const t = (x - band.hit) / (600 - band.hit)
      return tone(band.colors, t > 0 ? .46 + .46 * t : light, r)
    })
  }
  return print(x => x < 427 ? .98 : .83)
}

export function crystal() {
  const { paint, print } = matrix(917)
  // The far edge picks up the spectrum. Leave the middle of the glass clear.
  paint(side, (x, y, r) => tone(ocean, .97 - y / 612, r))
  paint("M553 60L614 28 629 57 572 86Z", (x, y, r) => tone(coral, (x - 548) / 80, r))
  paint("M566 54L595 38 783 409 754 424Z", (x, y, r) => tone(violet, .93 - y / 510, r))
  paint("M596 37L611 29 798 400 784 408Z", (x, y, r) => tone(ice, 1 - y / 469, r))
  paint("M614 28L802 399 796 403 608 32Z", (x, y, r) => tone(blue, .77 - y / 523, r))
  paint("M684 320L759 314 802 399 740 431Z", (x, y, r) => tone(ocean, (445 - y) / 211, r))
  paint("M699 350L802 399 740 431Z", (x, y, r) => tone(blue, (x - 732) / 78, r))

  // The shallow planes catch different colors along their bevels.
  const glass = ["#308ecd", "#60c4df", "#c4f2f9", "#e8fcff", "#fffef7"]
  paint(front, (x, y, r) => tone(glass, .21 + (y + (x - 553) * 1.8) / 614, .1 + r * .8))
  paint("M349 431L553 60 557 78 368 421Z", (x, y, r) => tone(ocean, .2 + (y - 60) / 508, r))
  paint("M557 78L578 118 392 423 367 423Z", (x, y, r) => tone(ice, .81 + y / 1450, r * .85 + .07))
  paint("M583 124L594 147 420 420 405 420Z", "#ffffff")
  paint("M553 60L740 431 731 429 549 69Z", (x, y, r) => tone(blue, (462 - y) / 470, r))
  paint("M620 203L731 426 444 426Z", (x, y, r) => tone(ice, .79 - (x - 536) / 259, .055 + r * .9))
  paint("M647 257L685 335 476 415Z", (x, y, r) => tone(ice, .87 - (x - 476) / 289, r))
  paint("M641 245L693 349 531 403Z", (x, y, r) => tone(ocean, .98 - (x - 530) / 201, r))
  paint("M349 431L412 391 728 406 740 431Z", (x, y, r) => tone(blue, (435 - y) / 52, r))
  paint("M353 429L413 392 665 409Z", (x, y, r) => tone(ice, (x - 384) / 243, r))
  paint("M402 429L694 351 731 423Z", (x, y, r) => tone(violet, (743 - x) / 320, r))
  paint("M465 429L703 373 656 401Z", (x, y, r) => tone(violet, (866 - x) / 436, r))
  paint("M356 428L423 390 534 398Z", (x, y, r) => tone(coral, (x - 355) / 199, r))

  // Inside the prism the six colors narrow into one cool ray.
  paint(beam, (x, y, r) => {
    if (x > 707 + 98 * r) return null
    const d = Math.abs(y - 240) / (12 + (x - 600) * .07)
    return tone(ice, .98 - .95 * d + (x - 682) / 816, r)
  })
  return print(x => .77 - (x - 353) / 558)
}

export function sprout() {
  // Rotate the contours into the shared grid, keeping the cells themselves upright.
  const { paint, print } = matrix(118, sproutPoint)
  paint("M111 61L112 40 118 40 118 65Z", "#141949")
  paint(leaves[0], (x, y, r) => tone(fern, (932 - x) / 69, r))
  paint("M110 43Q86 45 77 23Z", (x, y, r) => tone(fern, (932 - x) / 119, r))
  paint(leaves[1], (x, y, r) => tone(fern, (x - 910) / 92, r))
  paint("M118 42Q145 42 154 18Z", (x, y, r) => tone(fern, (x - 926) / 104, r))

  paint(depth, (x, y, r) => tone(blue, .33 - (y - 120) / 680, r))
  const tops = ["M80 60L97 51H177L160 60Z", "M160 70L177 61H197L180 70Z", "M180 80L197 71H207L190 80Z", "M190 100L207 91H217L200 100Z"]
  for (const facet of tops) paint(facet, (x, y, r) => tone(ocean, (1138 - x) / 227, r))

  paint(bodyPath, (x, y, r) => tone(ocean, .87 - (x - 815) / 465 - (y - 232) / 478, .065 + r * .89))
  paint("M40 100H50V80H60V70H80V60H160V70H139V78H85V88H69V112H55V156H40Z",
    (x, y, r) => tone(ice, .96 - (x - 800) / 296 - (y - 94) / 387, r))
  paint("M141 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H50V160H40V148H55V160H76V166H142V151H164V139H181V97H165V83H141Z",
    (x, y, r) => tone(ocean, .74 - (x - 798) / 482 - (y - 197) / 532, r))
  paint("M164 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H147V164H170V149H187V105H178V91H164Z",
    (x, y, r) => tone(blue, (1088 - x) / 364, r))
  paint("M89 90H119V94H89Z", "#c6fffa")
  paint("M54 137H75V146H54Z", (x, y, r) => tone(violet, .84, r))
  paint("M153 137H174V146H153Z", (x, y, r) => tone(violet, .78, r))
  return print(() => .04)
}
