import { FocusMatrix } from "@/app/landing/illustrations/FocusMatrix"
import { SiliconEyes } from "@/app/landing/illustrations/Silicon"
import { cream, gold, iris, pen, red, rose, teal, tone, trace, type Pen } from "@/app/landing/illustrations/prints/engine"
import { azure, finch, flame, pearl } from "@/app/landing/illustrations/prints/ensemble"

// Small crops of the print grid, so one tile costs a few kilobytes instead of a full scene.
function Crop({ box, seed, draw, className }: { box: string; seed: number; draw: (p: Pen) => string | void; className?: string }) {
  const p = pen(seed)
  const { plate, pose, details } = p.finish(draw(p) ?? "")
  return <svg viewBox={box} className={className} aria-hidden focusable="false">
    <FocusMatrix plate={{ ...plate, dust: new Map(), letters: ["", "", ""], shimmer: [[], []] }} illustrated />
    {pose && <g transform={pose}><SiliconEyes color="#081445" /></g>}
    {details.map((path, i) => <path key={i} {...path} fill="none" strokeLinecap="round" />)}
  </svg>
}

const birds = [
  [flame, gold, false], [azure, pearl, true], [gold, rose, false], [teal, gold, true], [iris, pearl, false],
  [["#101444", "#1b3db5", "#3460f0", "#7389f8", "#d981c3", "#ff8e85", "#ffb880", cream], red, true],
] as const

export function Bird({ kind }: { kind: number }) {
  const [colors, bib, crest] = birds[kind]
  return <Crop box="0 0 260 200" seed={4021 + kind * 77} className="mosaic-bird"
    draw={p => finch(p, 145, 190, 0.9, false, [...colors], [...bib], crest, -2)} />
}

export function Potted() {
  return <Crop box="0 0 260 300" seed={90121} className="mosaic-potted" draw={p => {
    const pose = p.silicon(130, 130, 0.95, 0)
    const pot = p.place(130, 200, 0, 0.95)
    pot.paint("M-68-22H68L48 82H-48Z", (u, v, r) => tone(flame, 0.68 - u / 250 - v / 330, r))
    pot.paint("M-78-30H78V-6H-78Z", (u, _v, r) => tone(flame, 0.8 - u / 300, r))
    pot.oval(0, 36, 15, 15, cream)
    trace(p, "M0 0", cream, 0)
    return pose
  }} />
}
