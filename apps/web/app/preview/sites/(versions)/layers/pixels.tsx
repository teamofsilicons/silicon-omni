// Everything underground is drawn on one square grid, a coarser cousin of the dot-matrix prints.
const paint: Record<string, string> = {
  g: "#1ab28a", G: "#007172", b: "#1f8fe6", B: "#1b3db5", l: "#76d4f0", k: "#0c1238", w: "#ffffff", s: "#d7dcea",
  r: "#f15347", R: "#a3202a", y: "#f9d94a", o: "#fead75", n: "#14245f", c: "#eef7fb",
}
export function Sprite({ rows, size = 6, alt, className }: { rows: string[]; size?: number; alt?: string; className?: string }) {
  const paths: Record<string, string> = {}
  rows.forEach((row, y) => [...row].forEach((ink, x) => {
    if (ink !== ".") paths[ink] = (paths[ink] ?? "") + `M${x} ${y}h.9v.9h-.9z`
  }))
  const width = Math.max(...rows.map(row => row.length))
  return <svg className={className} viewBox={`0 0 ${width} ${rows.length}`} width={width * size} height={rows.length * size}
    role={alt ? "img" : undefined} aria-label={alt} aria-hidden={alt ? undefined : true}>
    {Object.entries(paths).map(([ink, d]) => <path key={ink} d={d} fill={paint[ink]} />)}
  </svg>
}

function random(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647
}

// A stepped seam between two layers. The pattern meets itself, so it can repeat across any width.
export function Seam({ id, seed }: { id: string; seed: number }) {
  const next = random(seed)
  let y = 3, d = "M0 36", specks = ""
  for (let x = 0; x < 80; x++) {
    if (x % 2 === 0) y = x > 72 ? Math.max(3, y - 1) : Math.min(5, Math.max(0, y + Math.floor(next() * 3) - 1))
    d += `V${y * 6}H${x * 6 + 6}`
  }
  for (let i = 0; i < 24; i++) {
    const wide = next() > .7 ? 11.4 : 5.4
    specks += `M${Math.floor(next() * 39) * 6} ${Math.floor(next() * 40) * 6}h${wide}v5.4h-${wide}z`
  }
  return <>
    <svg className="specks" aria-hidden width="100%" height="100%"><defs>
      <pattern id={id + "-specks"} width="240" height="240" patternUnits="userSpaceOnUse"><path d={specks} fill="currentColor" /></pattern>
    </defs><rect width="100%" height="100%" fill={`url(#${id}-specks)`} /></svg>
    <svg className="seam" aria-hidden width="100%" height="36"><defs>
      <pattern id={id + "-seam"} width="480" height="36" patternUnits="userSpaceOnUse"><path d={d + "V36Z"} fill="currentColor" /></pattern>
    </defs><rect width="100%" height="36" fill={`url(#${id}-seam)`} /></svg>
  </>
}

export const silicon = [
  "...gg....GG...", "....ggg.GG....", "......gGG.....", "...bbbbbbbB...", "..llbbbbbbBB..", ".llbbbbbbbBBB.", ".lbbkkbbkkBBB.",
  ".lbbkkbbkkBBB.", ".bbbkkbbkkBBB.", ".bbbbbbbbBBBB.", "..bbbbbbBBBB..", "...bbbbBBBB...",
]
export const letter = ["wwwwwwwww", "wswwwwwsw", "wwswwwsww", "wwwswswww", "wwwwswwww", "wwwwwwwww"]
export const desk = [
  "nnnnnnnnnnnnnnnnnn", "nccccccccccccccccn", "nclllllccccccccccn", "nccccccccccccccccn", "ncbbbbbbbbbbcccccn", "nccccccccccccccccn", "ncbbbbbbcccccccccn", "nccccccccccccccccn", "nnnnnnnnnnnnnnnnnn", "........nn........", "......nnnnnn......",
]
export const phone = ["nnnnnnn", "ncccccn", "ncrrrcn", "ncrrrcn", "ncccccn", "ncbbbcn", "ncccccn", "ncbbccn", "ncccccn", "nnnnnnn"]
export const cloud = [".....sss......", "...sssssss....", ".sssssssssss..", "ssssssssssssss"]
export const open = ["w.w.w.w.w.w", "...........", "w.........w", ".....y.....", "w....y....w", "...yyyyy...", "w....y....w", ".....y.....", "w.........w", "...........", "w.w.w.w.w.w"]
export const lamp = ["...s...", "...s...", "...s...", "..yyy..", ".yyyyy.", ".yywyy.", "..yyy.."]
export const safe = [
  "nnnnnnnnnnnnnn", "nssssssssssssn", "nsnnnnnnnnnnsn", "nsnbbbbbbbbnsn", "nsnbbyyyybbnsn", "nsnbyybbyybnsn", "nsnbybbbbybnsn",
  "nsnbyybbyybnsn", "nsnbbyyyybbnsn", "nsnbbbbbbbbnsn", "nsnnnnnnnnnnsn", "nssssssssssssn", "nnnnnnnnnnnnnn", ".nn........nn.",
]

// One small symmetrical fossil for each plugin.
export function fossil(seed: number, ink: string, bone: string) {
  const next = random(seed)
  return Array.from({ length: 11 }, (_, y) => {
    const half = Array.from({ length: 6 }, (_, x) => {
      const edge = Math.abs(y - 5) + (5 - x) * .9
      return edge > 6.6 ? "." : next() < (edge < 3 ? .9 : .56) ? (next() > .3 ? ink : bone) : "."
    })
    if (y === 4) half[3] = "k"
    return half.join("") + half.slice(0, 5).reverse().join("")
  })
}

// The core: rings of the brand ramp, seen from above the horizon.
export function Core() {
  const rings: Record<string, string> = {}
  const inks = ["#fff6b6", "#f9d94a", "#fead75", "#f15347", "#a3202a", "#352a6b"]
  const next = random(9241)
  for (let y = 0; y < 30; y++) for (let x = 0; x < 120; x++) {
    const reach = Math.hypot((x - 59.5) / 60, (30 - y) / 30) * 6.1 + (next() - .5) * .75
    const ink = inks[Math.max(0, Math.floor(reach))]
    if (ink) rings[ink] = (rings[ink] ?? "") + `M${x} ${y}h.88v.88h-.88z`
  }
  return <svg className="core" viewBox="0 0 120 30" aria-hidden>{Object.entries(rings).map(([ink, d]) => <path key={ink} d={d} fill={ink} />)}</svg>
}
