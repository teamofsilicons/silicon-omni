import { FocusMatrix } from "@/app/landing/illustrations/FocusMatrix"
import { SiliconEyes } from "@/app/landing/illustrations/Silicon"
import { blue, gold, ink, iris, pen, red, rose, teal, tone, trace, type Pen } from "@/app/landing/illustrations/prints/engine"
import { finch } from "@/app/landing/illustrations/prints/ensemble"

const paper = ["#9e6f64", "#f4bf76", "#ffe990", "#fff1b3", "#fff9da", "#fffcec"]

function Plate({ box, seed, label, draw }: { box: string; seed: number; label: string; draw: (p: Pen) => string }) {
  const p = pen(seed)
  const { plate, pose, details } = p.finish(draw(p))
  return <svg viewBox={box} role="img" aria-label={label}>
    <FocusMatrix plate={{ ...plate, shimmer: [[], []] }} illustrated />
    {pose && <g transform={pose}><SiliconEyes color="#081445" /></g>}
    {details.map((path, i) => <path key={i} {...path} fill="none" strokeLinecap="round" />)}
  </svg>
}

export function Reader() {
  return <Plate box="60 0 420 340" seed={31337} label="A Silicon reads a book on top of a stack of other books." draw={p => {
    for (const [i, [x, w, colors]] of ([[136, 250, iris], [152, 224, red], [128, 262, teal]] as const).entries()) {
      const y = 330 - i * 25
      p.paint(`M${x} ${y - 23}H${x + w}V${y}H${x}Z`, (u, _v, r) => tone([...colors], 0.36 + (u - x) / 620, r))
      p.paint(`M${x + w - 11} ${y - 18}H${x + w}V${y - 5}H${x + w - 11}Z`, "#fff8d7")
    }
    const pose = p.silicon(260, 128, 1, -2)
    p.paint("M124 170L262 208L398 166L386 244L262 262L136 242Z", (x, _y, r) => tone(iris, 0.21 + (262 - x) / 609, r))
    p.paint("M134 160Q212 160 262 196Q322 158 390 156L378 232Q296 238 262 252Q224 236 146 230Z", (x, y, r) => tone(paper, 0.6 + Math.abs(x - 262) / 313 - (y - 206) / 386, r * 0.88 + 0.065))
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) trace(p, `M${262 + s * 104} ${182 + i * 11}q${-48 * s} 3 ${-82 * s} 19`, ink, 2.2, 0.62)
      p.oval(262 + s * 126, 206, 15, 14, blue[2])
      p.oval(262 + s * 128, 203, 11, 10, blue[5])
    }
    return pose
  }} />
}

export function Specimen() {
  return <Plate box="0 0 260 190" seed={5521} label="A small yellow finch." draw={p => {
    finch(p, 148, 178, 0.88, false, gold, rose, false, -2)
    return ""
  }} />
}
