import { cream, gold, ink, iris, pen, red, rose, teal, tone, trace, type Pen } from "@/app/landing/illustrations/prints/engine"
import { azure, finch, flame, pearl } from "@/app/landing/illustrations/prints/ensemble"

const bark = ["#3a1f2b", "#5a2f2f", "#7d4532", "#a5653f", "#c98b56", "#e6b57d"]
const stone = ["#4b5478", "#6f7aa0", "#97a3c2", "#bcc7da", "#dde4ea", "#f6f5ec"]
const straw = ["#a86a1f", "#cf8d2f", "#efb549", "#f9d676", "#fdebb0", "#fffbe6"]

// The whole garden shares the print grid, without the halos and letters of a full scene, so a page of it stays light.
function Pixels({ draw, seed }: { draw: (p: Pen) => void; seed: number }) {
  const p = pen(seed)
  draw(p)
  const { plate, details } = p.finish("")
  return <>
    <g transform="scale(5)" fill="none">
      <g strokeLinecap="round" strokeWidth="1.01">{Array.from(plate.round, ([color, d]) => <path key={color} stroke={color} d={d} />)}</g>
      <g strokeLinecap="square" strokeWidth=".96">{Array.from(plate.square, ([color, d]) => <path key={color} stroke={color} d={d} />)}</g>
    </g>
    {details.map((path, i) => <path key={i} {...path} fill="none" strokeLinecap="round" className={path.strokeDasharray && "water"} />)}
  </>
}
function Sprite({ box, className, label, ...art }: { box: string; className?: string; label?: string; draw: (p: Pen) => void; seed: number }) {
  return <svg viewBox={box} className={className} role={label && "img"} aria-label={label} aria-hidden={!label} focusable="false"><Pixels {...art} /></svg>
}

/* ----------------------------------------- small plants, drawn once and reused */

const stem = (p: Pen, height: number, x = 30) => p.line(x, 110, x, 110 - height, 5, teal[2])
const blade = (p: Pen, x: number, y: number, dx: number, dy: number) =>
  p.paint(`M${x} ${y}Q${x + dx * .2} ${y + dy * .8} ${x + dx} ${y + dy}Q${x + dx * .8} ${y + dy * .2} ${x + 6} ${y}Z`, (u, _v, r) => tone(teal, .5 + (u - 30) / 120, r))
const petals = (p: Pen, x: number, y: number, n: number, reach: number, size: number, colors: string[]) => {
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2
    p.oval(x + Math.cos(a) * reach, y + Math.sin(a) * reach, size, size, (u, v, r) => tone(colors, .66 - (v - y) / 70 - (u - x) / 110, r))
  }
}

const plants = {
  cornflower(p: Pen) { stem(p, 74); blade(p, 28, 108, -22, -30); blade(p, 30, 104, 24, -36); petals(p, 30, 32, 7, 15, 8, azure); p.oval(30, 32, 8, 8, azure[1]) },
  tulip(p: Pen) {
    stem(p, 70); blade(p, 27, 110, -20, -52); blade(p, 30, 110, 24, -44)
    p.paint("M10 18L20 28L30 12L40 28L50 18V44Q48 60 30 60Q12 60 10 44Z", (x, y, r) => tone(rose, .72 - (x - 10) / 90 - (y - 14) / 130, r))
  },
  foxglove(p: Pen) {
    stem(p, 96); blade(p, 27, 110, -24, -26); blade(p, 30, 110, 26, -28)
    for (const [i, w] of [5, 7, 9, 11, 12].entries()) for (const s of [-1, 1]) p.oval(30 + s * w, 20 + i * 14, 7 + i * .8, 7, (x, y, r) => tone(iris, .74 - (x - 20) / 70 - (y - 20) / 220, r))
  },
  daisy(p: Pen) { stem(p, 74); blade(p, 28, 108, -20, -26); blade(p, 30, 108, 22, -22); petals(p, 30, 32, 8, 16, 7, pearl.slice(2)); p.oval(30, 32, 9, 9, (_x, _y, r) => tone(gold, .5, r)) },
  tuft(p: Pen) { for (const [dx, dy] of [[-20, -26], [-9, -42], [6, -48], [18, -30]]) blade(p, 28, 110, dx, dy) },
  bush(p: Pen) {
    for (const [x, y, s] of [[14, 84, 20], [46, 86, 20], [30, 72, 24]]) p.oval(x, y, s, s, (u, v, r) => tone(teal, .55 - (u - 30) / 150 - (v - 72) / 120, r))
    for (const [x, y] of [[20, 66], [40, 78], [12, 88], [50, 92]]) p.oval(x, y, 3, 3, rose[4])
  },
  cabbage(p: Pen) {
    p.oval(30, 88, 27, 20, (x, y, r) => tone(teal, .52 - (x - 30) / 120 - (y - 88) / 90, r)); p.oval(30, 84, 16, 14, (x, _y, r) => tone(teal, .86 - (x - 30) / 90, r))
  },
  carrot(p: Pen) { for (const [dx, dy] of [[-18, -34], [-6, -46], [8, -46], [18, -32]]) blade(p, 28, 90, dx, dy); p.oval(30, 98, 12, 12, (x, _y, r) => tone(flame, .7 - (x - 30) / 60, r)) },
  tomato(p: Pen) {
    stem(p, 92); for (const [x, y] of [[20, 40], [42, 56], [18, 74], [40, 88]]) { blade(p, 30, y + 8, x < 30 ? -22 : 22, -14); p.oval(x, y + 6, 8, 8, (u, v, r) => tone(red, .66 - (u - x) / 40 - (v - y) / 60, r)) }
  },
  leek(p: Pen) { for (const [dx, dy] of [[-22, -60], [-8, -84], [10, -84], [22, -58]]) blade(p, 27, 100, dx, dy); p.line(30, 110, 30, 84, 12, (_x, y, r) => tone(pearl, .6 + (y - 84) / 60, r)) },
  reed(p: Pen) { for (const [x, h] of [[18, 84], [32, 100], [44, 70]]) { p.line(x, 110, x, 110 - h, 4, teal[2]); p.oval(x, 116 - h, 5, 13, bark[2]) } blade(p, 24, 110, -22, -50) },
  lily(p: Pen) {
    p.oval(30, 92, 28, 13, (x, y, r) => tone(teal, .62 - (x - 30) / 120 - (y - 92) / 60, r)); p.paint("M30 92L58 80L60 92Z", "cut")
    petals(p, 24, 82, 5, 7, 6, rose.slice(3)); p.oval(24, 81, 4, 4, gold[5])
  },
}
export type PlantId = keyof typeof plants

export function PlantLibrary() {
  return <svg width="0" height="0" aria-hidden className="library">
    {Object.entries(plants).map(([id, draw], i) => <symbol key={id} id={"garden-" + id} viewBox="0 0 60 115"><Pixels draw={draw} seed={3100 + i * 131} /></symbol>)}
  </svg>
}
export function Plant({ id }: { id: PlantId }) {
  return <svg viewBox="0 0 60 115" aria-hidden focusable="false"><use href={"#garden-" + id} /></svg>
}

/* ------------------------------------------------------------------ the places */

function can(p: Pen, x: number, y: number, angle: number, size: number, colors: string[], flip = false) {
  const { line, oval, paint } = p.place(x, y, angle, size, flip)
  const shade = (u: number, v: number, r: number) => tone(colors, .68 - (u + 10) / 230 - v / 260, r)
  line(-58, -22, -96, -8, 11, colors[1]); line(-96, -10, -92, 34, 11, colors[1]); line(-94, 32, -58, 44, 11, colors[1])
  line(-40, -44, -14, -80, 10, colors[1]); line(-16, -78, 34, -44, 10, colors[1])
  line(50, 30, 122, -46, 17, shade)
  paint("M110-66L144-34L132-24L98-56Z", colors[2])
  paint("M-52-46H52L62 56H-62Z", shade)
  oval(0, -46, 53, 10, colors[0])
  paint("M-59 24H59L61 38H-61Z", colors[colors.length - 3])
}

export function Cans() {
  return <Sprite box="0 20 700 330" seed={8802} label="Three watering cans. One lies empty, one is pouring and one stands full." draw={p => {
    can(p, 120, 276, -84, .84, stone)
    can(p, 330, 124, 24, .92, azure)
    can(p, 590, 268, 0, .96, flame)
    for (const [i, d] of ["M452 150Q474 196 474 330", "M464 142Q494 190 496 322", "M440 162Q452 210 450 332"].entries()) {
      trace(p, d, azure[4 + i % 2], 5)
      p.details.at(-1)!.strokeDasharray = ".1 13"
    }
  }} />
}

export function Tree() {
  return <Sprite box="0 0 760 640" seed={61}  className="tree" draw={p => {
    p.paint("M340 640Q366 520 344 400L404 392Q408 520 446 640Z", (x, y, r) => tone(bark, .62 - (x - 340) / 200 + (y - 520) / 1400, r))
    p.line(372, 440, 190, 330, 24, (x, _y, r) => tone(bark, .4 + (x - 190) / 700, r))
    p.line(384, 420, 590, 316, 22, (x, _y, r) => tone(bark, .4 - (x - 590) / 900, r))
    for (const [x, y, w, h] of [[210, 250, 170, 120], [548, 240, 180, 124], [380, 150, 210, 140], [300, 300, 150, 90], [470, 306, 150, 84]])
      p.oval(x, y, w, h, (u, v, r) => r < .86 ? tone(teal, .66 - (u - 380) / 900 - (v - 60) / 620 + .1 * Math.sin((u + v) / 31), r) : null)
    for (const [x, y] of [[150, 190], [270, 96], [440, 60], [560, 150], [660, 262], [250, 330], [500, 350], [390, 220]]) p.oval(x, y, 11, 11, (u, _v, r) => tone(red, .66 - (u - x) / 60, r))
  }} />
}

const birds = [[flame, gold, false], [azure, pearl, true], [gold, rose, false], [teal, gold, true], [iris, pearl, false]] as const
export function Bird({ kind }: { kind: number }) {
  const [colors, bib, crest] = birds[kind]
  return <Sprite box="10 0 250 192" seed={911 + kind * 37} draw={p => finch(p, 146, 186, .88, false, [...colors], [...bib], crest, -2)} />
}
export function Nest() {
  return <Sprite box="10 0 250 192" seed={77} draw={p => {
    for (const [x, colors] of [[96, azure], [136, pearl], [172, azure]] as const) p.oval(x, 116, 21, 28, (u, v, r) => tone([...colors], .78 - (u - x) / 80 - (v - 100) / 160, r))
    p.paint("M34 122H232Q222 188 133 190Q44 188 34 122Z", (x, y, r) => tone(straw, .5 + .24 * Math.sin((x + y * 2) / 13) - (y - 130) / 300, r))
  }} />
}

export function Gate() {
  return <Sprite box="0 0 600 560" seed={1207} className="gate-art" label="A stone gate under an arch of roses. Both doors are open." draw={p => {
    const shade = (x: number, y: number, r: number) => tone(stone, .7 - (x % 300) / 900 - (y - 200) / 900, r)
    for (const x of [96, 504]) {
      p.paint(`M${x - 40} 210H${x + 40}V556H${x - 40}Z`, shade)
      for (let y = 256; y < 550; y += 50) p.paint(`M${x - 40} ${y}H${x + 40}V${y + 6}H${x - 40}Z`, stone[1])
      p.paint(`M${x - 52} 190H${x + 52}V214H${x - 52}Z`, stone[1])
    }
    // The arch is a ring of leaves, thick enough for roses.
    for (let i = 0; i <= 26; i++) {
      const a = Math.PI * (1 + i / 26), x = 300 + Math.cos(a) * 204, y = 222 + Math.sin(a) * 176
      p.oval(x, y, 33, 31, (u, v, r) => r < .9 ? tone(teal, .58 - (u - x) / 130 - (v - y) / 110, r) : null)
    }
    for (let i = 1; i < 13; i++) {
      const a = Math.PI * (1 + i / 13), out = i % 2 ? 190 : 218, colors = i % 3 ? rose : gold
      const x = 300 + Math.cos(a) * out, y = 222 + Math.sin(a) * (out - 28)
      p.oval(x, y, 15, 15, (u, v, r) => tone(colors, .68 - (u - x) / 50 - (v - y) / 70, r))
      p.oval(x, y, 5, 5, colors === rose ? rose[1] : gold[1])
    }
    for (const s of [-1, 1]) {
      const from = 300 + s * 160
      for (let i = 0; i < 4; i++) p.line(from - s * i * 17, 270 + i * 8, from - s * i * 17, 548 - i * 9, 6, ink)
      p.line(from, 282, from - s * 54, 304, 7, ink); p.line(from, 530, from - s * 54, 506, 7, ink)
      p.oval(from - s * 44, 408, 6, 6, gold[4])
    }
  }} />
}

export function Walker() {
  return <Sprite box="0 0 130 125" seed={404} draw={p => { p.silicon(65, 62, .62, 0, true); p.paint("M56 84H74V88H56Z", cream) }} />
}
