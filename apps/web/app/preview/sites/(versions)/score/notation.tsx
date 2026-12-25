// A small engraver. x runs 0-100 across a bar, pitch counts half spaces from a stave's bottom line.
export const height = 496
const gap = 16, pitch = 118, first = 50
const inks = ["#cf3f22", "#d9790f", "#3460f0", "#067a69"]
const names = ["red", "amber", "blue", "green"]
export const staveTop = (stave: number) => first + stave * pitch

type Note = [x: number, pitch: number]
export type Mark =
  | { beam: Note[] } | { note: Note } | { held: Note } | { chord: [x: number, pitches: number[]] }
  | { rest: [from: number, to: number] } | { pause: number } | { say: [x: number, text: string] }
export type Bar = { width: number; staves: [Mark[], Mark[], Mark[], Mark[]]; slurs?: [number, number, number, number, number, number][]; endings?: [number, number, string][] }

// Noteheads are printed like the rest of the art: round marks on the left, square on the right.
function head(hollow: boolean) {
  let light = "", base = "", dark = ""
  for (let y = -10.5; y <= 10.5; y += 3) for (let x = -16.5; x <= 16.5; x += 3) {
    const u = x * .94 - y * .34, v = x * .34 + y * .94, r = (u / 15.4) ** 2 + (v / 9.6) ** 2
    if (r > 1 || (hollow && r < .36)) continue
    const mark = x < 0 ? `M${x - 1.45} ${y}a1.45 1.45 0 1 0 2.9 0a1.45 1.45 0 1 0-2.9 0` : `M${x - 1.4} ${y - 1.4}h2.8v2.8h-2.8z`
    if (u + v * 1.4 < -9) light += mark
    else if (u + v > 9) dark += mark
    else base += mark
  }
  return [light, base, dark]
}
const shades = [["#ff8a4a", "#d8431f", "#8d1638"], ["#ffd061", "#ee8a16", "#ae3c1a"], ["#5fc4ee", "#3460f0", "#142378"], ["#66cd90", "#06917d", "#004a69"]]

export function Heads() {
  return <svg width="0" height="0" aria-hidden focusable="false" style={{ position: "absolute" }}><defs>
    {names.map((name, i) => [false, true].map(hollow => <g key={name + hollow} id={`score-${name}${hollow ? "-held" : ""}`}>
      {head(hollow).map((d, j) => <path key={j} d={d} fill={shades[i][j]} />)}
    </g>))}
  </defs></svg>
}

export function Staves({ bar, label, last }: { bar: Bar; label: string; last?: boolean }) {
  const { width, staves, slurs = [], endings = [] } = bar
  const at = (x: number) => +(x / 100 * width).toFixed(1)
  const y = (stave: number, p: number) => staveTop(stave) + 4 * gap - p * gap / 2
  const lines = staves.map((_, i) => Array.from({ length: 5 }, (_, j) => `M0 ${staveTop(i) + j * gap}H${width}`).join("")).join("")
  return <svg className="staves" viewBox={`0 0 ${width} ${height}`} style={{ aspectRatio: `${width} / ${height}` }} role="img" aria-label={label} focusable="false">
    <path d={lines} stroke="#1b1b1b" strokeOpacity=".36" />
    <path d={`M${width - (last ? 12 : .75)} ${first}V${staveTop(3) + 4 * gap}`} stroke="#1b1b1b" strokeWidth="1.5" />
    {last && <path d={`M${width - 3} ${first}V${staveTop(3) + 4 * gap}`} stroke="#1b1b1b" strokeWidth="6" />}
    {slurs.map(([x1, s1, p1, x2, s2, p2], i) => {
      const a = [at(x1), y(s1, p1) - 18], b = [at(x2), y(s2, p2) - 18], lift = Math.min(a[1], b[1]) - 46
      return <path key={i} className="slur" d={`M${a}C${a[0] + (b[0] - a[0]) * .25} ${lift} ${a[0] + (b[0] - a[0]) * .75} ${lift} ${b}C${a[0] + (b[0] - a[0]) * .74} ${lift + 9} ${a[0] + (b[0] - a[0]) * .26} ${lift + 9} ${a}Z`} fill="#1b1b1b" />
    })}
    {endings.map(([x1, x2, text]) => <g key={text}>
      <path d={`M${at(x1)} 36V12H${at(x2)}V36`} fill="none" stroke="#1b1b1b" strokeWidth="1.5" /><text x={at(x1) + 9} y="31">{text}</text>
    </g>)}
    {staves.map((marks, stave) => {
      const ink = inks[stave], id = "#score-" + names[stave]
      const stem = (x: number, p: number, up: boolean, end?: number) => `M${x + (up ? 13.5 : -13.5)} ${y(stave, p) + (up ? -4 : 4)}V${end ?? y(stave, p) + (up ? -52 : 52)}`
      return marks.map((mark, i) => {
        if ("beam" in mark) {
          const up = mark.beam.reduce((sum, [, p]) => sum + p, 0) / mark.beam.length < 4.5
          const [a, b] = [mark.beam[0], mark.beam.at(-1)!].map(([x, p]) => [at(x), y(stave, p)])
          const tilt = Math.max(-14, Math.min(14, (b[1] - a[1]) * .5))
          const flat = up ? Math.min(...mark.beam.map(([, p]) => y(stave, p))) - 44 : Math.max(...mark.beam.map(([, p]) => y(stave, p))) + 44
          const beam = (x: number) => +(flat - tilt / 2 + tilt * (x - a[0]) / (b[0] - a[0])).toFixed(1), dx = up ? 13.5 : -13.5
          return <g key={i}>
            <path d={mark.beam.map(([x, p]) => stem(at(x), p, up, beam(at(x)))).join("")} stroke={ink} strokeWidth="2" />
            <path d={`M${a[0] + dx - 1} ${beam(a[0])}L${b[0] + dx + 1} ${beam(b[0])}v${up ? 7 : -7}L${a[0] + dx - 1} ${beam(a[0]) + (up ? 7 : -7)}z`} fill={ink} />
            {mark.beam.map(([x, p]) => <use key={x} href={id} x={at(x)} y={y(stave, p)} />)}
          </g>
        }
        if ("note" in mark || "held" in mark) {
          const [x, p] = "note" in mark ? mark.note : mark.held
          return <g key={i}><path d={stem(at(x), p, p < 4.5)} stroke={ink} strokeWidth="2" /><use href={"held" in mark ? id + "-held" : id} x={at(x)} y={y(stave, p)} /></g>
        }
        if ("chord" in mark) {
          const [x, ps] = mark.chord
          return <g key={i}><path d={stem(at(x), Math.min(...ps), true, y(stave, Math.max(...ps)) - 44)} stroke={ink} strokeWidth="2" />
            {ps.map(p => <use key={p} href={id} x={at(x)} y={y(stave, p)} />)}</g>
        }
        if ("rest" in mark) {
          const [a, b] = mark.rest, mid = y(stave, 4)
          return <path key={i} d={`M${at(a)} ${mid - 14}v28M${at(b)} ${mid - 14}v28`} stroke="#1b1b1b" strokeWidth="2" >
          </path>
        }
        if ("pause" in mark) return <path key={i} d={`M${at(mark.pause) - 11} ${staveTop(stave) + gap}h22v7h-22z`} fill="#1b1b1b" />
        return <text key={i} x={at(mark.say[0])} y={staveTop(stave) - 14}>{mark.say[1]}</text>
      })
    })}
    {/* Long rests: the thick bar engravers use for silence. */}
    {staves.map((marks, stave) => marks.map((mark, i) => "rest" in mark &&
      <path key={stave + "-" + i} d={`M${at(mark.rest[0])} ${y(stave, 4) - 4}H${at(mark.rest[1])}v8H${at(mark.rest[0])}z`} fill="#1b1b1b" />))}
  </svg>
}
