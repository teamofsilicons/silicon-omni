import { blue, cream, gold, ink, iris, note, pen, red, rose, teal, tone, trace } from "./engine"
import { flame, azure, finch } from "./ensemble"

export function strings() {
  const p = pen(41326)
  const { line, oval, paint } = p
  const honey = ["#701537", "#ad2824", "#e75012", "#fc8517", "#ffb71b", "#ffe261", "#fff7af"]
  const lacquer = (x: number, y: number, r: number) =>
    tone(honey, 0.42 + 0.22 * Math.cos(x / 13) + 0.1 * Math.cos(y / 10), r)
  // The pillar, harmonic curve and leaning soundboard of the harp.
  paint("M149 56C246 48 276 192 388 130Q417 118 447 144C322 300 323 211 187 138Z", (_x, y, r) =>
    tone(flame, 0.28 + (142 - y) / 152, r),
  )
  paint("M163 68C234 55 310 191 410 129Q290 238 207 111L190 119Z", gold[4])
  paint("M173 84C272 108 289 222 425 139L405 172Q276 222 202 129Z", red[1])
  paint("M160 79H214L190 395H151Z", lacquer)
  paint("M177 81L183 91L170 384H160Z", gold[5])
  paint("M405 127C346 229 247 333 143 401L212 433Q298 346 441 147Z", lacquer)
  paint("M171 405Q320 308 422 140Q327 330 227 416Z", flame[2])
  paint("M126 390L226 400L276 433H122Z", lacquer)
  line(121, 432, 279, 432, 12, red[1])
  for (const y of [97, 116, 357, 375]) line(146, y, 209, y, 10, red[1])
  oval(183, 71, 39, 33, lacquer)
  oval(183, 69, 23, 21, red[1])
  oval(183, 69, 14, 12, gold[4])
  p.part("harp", () => {
    for (let i = 0; i < 13; i++) {
      const x = 202 + i * 14
      const top = [115, 126, 139, 149, 160, 166, 171, 176, 178, 177, 173, 168, 164][i]
      const bottom = [375, 366, 353, 342, 330, 319, 307, 291, 276, 258, 243, 225, 207][i]
      trace(p, `M${x} ${top}L${x - 6} ${bottom}`, [red[2], gold[3], flame[2], gold[4]][i % 4], 3.9)
      oval(x, top, 5, 5, ink)
    }
  })
  p.part("finch", () => finch(p, 340, 146, 0.65, false, flame, gold, false, 3))

  // Cello with indigo varnish, a maple bridge, and two curled f-holes.
  const c = p.place(932, 294, -17, 1.02)
  const glaze = (u: number, v: number, r: number) =>
    tone(azure, 0.43 + 0.18 * Math.sin((u + 42) / 16) - v / 359 - u / 509, r)
  c.line(0, 103, 0, 153, 9, ink)
  c.paint(
    "M-4-143Q-87-133-71-74Q-43-34-80-10C-165 109-44 138 36 118C121 97 121 25 78-12Q44-40 68-63Q102-135 8-142Z",
    (x, _y, r) => tone(iris, 0.17 - x / 487, r),
  )
  c.paint(
    "M0-149C-61-150-88-100-67-71L-61-77Q-31-40-75-6L-79-12C-132 65-92 113 0 117C84 119 138 61 78-9L72-4Q37-33 63-78L71-75C93-130 42-150 0-149Z",
    glaze,
  )
  c.paint("M-57-100Q-55-126-12-125Q-47-113-38-64C-9 5-123-3-63 80Q-119 25-57-12Q-17-36-57-100Z", azure[5])
  c.paint("M12-123Q84-140 43-62L47-99Z", azure[2])
  c.paint("M46-3Q121 38 58 93Q96 39 46-3Z", azure[2])
  c.paint("M-13-224H12L11-154L20-14H-22L-9-157Z", ink)
  c.paint("M-25 50H25L9 114H-11Z", ink)
  c.line(-28, 14, 26, 14, 10, gold[4])
  for (const s of [-1, 1]) {
    c.oval(s * 35, -25, 5.7, 6, ink)
    c.oval(s * 41, 28, 6.7, 7, ink)
    trace(p, `M${s * 35}-25C${s * 57}-32 ${s * 20} 40 ${s * 41} 28`, ink, 6, 1, c.pose)
    for (const y of [-219, -192]) {
      c.line(0, y, s * 22, y + s * 6, 6, ink)
      c.oval(s * 23, y + s * 6, 10, 7, ink)
    }
  }
  c.oval(0, -238, 20, 19, azure[3])
  c.oval(0, -238, 10, 9, ink)
  c.oval(1, -238, 5, 5, azure[5])
  for (const u of [-9, -3, 3, 9]) trace(p, `M${u * 0.52}-199L${u} 48`, cream, 1.4, 0.96, c.pose)
  trace(p, "M-65 84Q-31 109-3 106", azure[6], 4, 1, c.pose)
  p.part("bow", () => {
    trace(p, "M759 373Q950 315 1078 234", ink, 7.5)
    trace(p, "M768 381L1076 248L1078 234", gold[3], 4)
    p.line(746, 381, 792, 365, 16, ink)
  })

  // The score sits on a little three-legged stand.
  line(588, 358, 588, 410, 10, ink)
  line(587, 402, 518, 434, 9, ink)
  line(586, 402, 657, 434, 9, ink)
  line(588, 410, 588, 447, 9, ink)
  line(521, 260, 468, 232, 22, blue[2])
  const pose = p.silicon(592, 245, 1.05, 4)
  p.part("baton", () => {
    trace(p, "M468 241L450 91", ink, 4.6)
    oval(450, 91, 6, 6, gold[4])
  })
  oval(469, 233, 21, 17, blue[3])
  oval(464, 227, 15, 11, blue[5])
  paint("M449 271L589 312L728 267L714 363L592 388L462 361Z", (x, _y, r) => tone(iris, 0.21 + (590 - x) / 609, r))
  paint("M459 261Q537 259 590 297Q651 258 718 257L705 351Q623 358 590 375Q551 355 471 350Z", (x, y, r) =>
    tone(
      ["#9e6f64", "#f4bf76", "#ffe990", "#fff1b3", "#fff9da", "#fffcec"],
      0.58 + Math.abs(x - 590) / 313 - (y - 323) / 386,
      r * 0.88 + 0.065,
    ),
  )
  for (const s of [-1, 1]) {
    for (let i = 0; i < 5; i++) trace(p, `M${590 + s * 106} ${287 + i * 10}q${-52 * s} 4 ${-85 * s} 19`, ink, 1.9, 0.77)
    trace(p, `M${590 + s * 91} 319v-23l${-54 * s} 10v25`, ink, 3.5)
    for (const [x, y] of [
      [91, 319],
      [37, 330],
    ])
      trace(p, `M${584 + s * x} ${y}l5 -2`, ink, 7)
  }
  trace(p, "M591 298L590 369", gold[4], 2.8)
  paint("M597 367L610 355L619 411L610 404L604 415Z", rose[3])
  p.part("rose", () => note(p, 511, 96, 9, 1.01, rose, true))
  p.part("teal", () => note(p, 646, 109, -13, 0.75, teal))
  p.part("blue", () => note(p, 748, 161, 12, 1.02, blue, true))
  p.part("violet", () => note(p, 1037, 142, 14, 0.92, iris))
  return p.finish(pose)
}
