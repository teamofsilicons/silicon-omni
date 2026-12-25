import { blue, cream, gold, ink, iris, pen, red, teal, tone, trace } from "./engine"
import { azure, flame } from "./ensemble"

const paper = ["#9e6f64", "#f4bf76", "#ffe990", "#fff1b3", "#fff9da", "#fffcec"]

// Three accounts on one garland. The glow, not the lantern, is what comes and goes.
export function lanterns() {
  const p = pen(50923)
  const { line, oval, paint } = p
  trace(p, "M40 14Q300 122 600 26Q900 122 1160 14", ink, 4.4)
  for (const [i, [x, y, size, colors, light]] of ([
    [296, 196, 1.04, flame, gold],
    [600, 104, 0.72, gold, red],
    [904, 196, 1.04, azure, teal],
  ] as const).entries()) {
    const wire = i === 1 ? 26 : 69
    trace(p, `M${x} ${wire}V${y - 70 * size}`, ink, 4.4)
    // A loose ring of marks thins out as it leaves the paper.
    p.part("glow-" + i, () => {
      const reach = 172 * size
      oval(x, y, reach, reach * 0.8, (u, v, r) => {
        const far = Math.hypot((u - x) / reach, (v - y) / (reach * 0.8))
        return r < 0.95 * (1 - far) ** 1.55 ? light[far < 0.66 ? 5 : 4] : null
      })
    }, true)
    p.part("lamp-" + i, () => {
      const lamp = p.place(x, y, 0, size)
      lamp.oval(0, 0, 92, 72, (u, v, r) =>
        tone([...colors], 0.66 - (u * u + v * v * 1.3) / 19500 - u / 620 + 0.1 * Math.sin(v / 4.1), r))
      lamp.oval(-24, -14, 34, 30, (u, v, r) => tone([...colors], 0.98 - Math.hypot(u + 24, v + 14) / 130, r))
      lamp.paint("M-38-76H38V-59H-38Z", colors[0])
      lamp.paint("M-31-76H31V-70H-31Z", gold[4])
      lamp.paint("M-34 60H34V75H-34Z", colors[0])
      for (const u of [-10, 0, 10]) trace(p, `M${u} 76V${u ? 104 : 114}`, i === 2 ? blue[3] : red[2], 4.4, 1, lamp.pose)
      for (const v of [-42, -21, 0, 21, 42]) {
        const half = 92 * Math.sqrt(1 - (v / 73) ** 2) - 3
        trace(p, `M${-half} ${v}Q0 ${v + 9} ${half} ${v}`, colors[1], 1.8, 0.5, lamp.pose)
      }
    }, true)
  }

  // Finished pages pile up on one side. The tea stays warm on the other.
  for (const [i, [x, w, colors]] of ([[404, 118, iris], [414, 98, red], [399, 112, teal], [418, 86, blue]] as const).entries()) {
    const y = 448 - i * 19
    paint(`M${x} ${y - 17}H${x + w}V${y}H${x}Z`, (u, _v, r) => tone([...colors], 0.36 + (u - x) / 420, r))
    paint(`M${x + w - 9} ${y - 13}H${x + w}V${y - 4}H${x + w - 9}Z`, cream)
  }
  paint("M704 399H776Q775 446 740 448Q706 446 704 399Z", (x, y, r) => tone(red, 0.62 - (x - 712) / 190 - (y - 399) / 260, r))
  oval(740, 400, 36, 7, red[1])
  trace(p, "M776 408Q800 408 794 426Q789 438 768 434", red[2], 7)
  trace(p, "M728 384Q719 371 729 360T727 337M750 381Q742 369 751 359", iris[4], 3.2, 0.7)

  const pose = p.silicon(590, 316, 0.93, -2)
  paint("M462 349L589 384L718 346L707 432L591 454L473 430Z", (x, _y, r) => tone(iris, 0.21 + (590 - x) / 609, r))
  paint("M471 340Q542 339 590 372Q646 337 709 337L698 421Q622 426 590 441Q555 424 482 419Z", (x, y, r) =>
    tone(paper, 0.6 + Math.abs(x - 590) / 313 - (y - 395) / 386, r * 0.88 + 0.065))
  for (const s of [-1, 1]) {
    for (let i = 0; i < 4; i++) trace(p, `M${590 + s * 101} ${362 + i * 12}q${-48 * s} 3 ${-80 * s} 19`, ink, 2.2, 0.62)
    oval(590 + s * 118, 388, 15, 14, blue[2])
    oval(590 + s * 120, 385, 11, 10, blue[5])
  }
  trace(p, "M591 373L590 438", gold[4], 2.8)
  line(392, 452, 806, 452, 6, ink)
  return p.finish(pose)
}
