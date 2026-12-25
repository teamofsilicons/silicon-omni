// The four lines are one trunk, drawn on a 1200-unit wide map and offset side by side.
type Point = [number, number]
const gap = 18
const side = (i: number) => (1.5 - i) * gap
const unit = ([ax, ay]: Point, [bx, by]: Point): Point => {
  const l = Math.hypot(bx - ax, by - ay)
  return [(bx - ax) / l, (by - ay) / l]
}

function offset(points: Point[], d: number): Point[] {
  return points.map((p, i) => {
    const u = unit(points[Math.max(0, i - 1)], points[Math.max(1, i)])
    const v = i < points.length - 1 ? unit(p, points[i + 1]) : u
    const k = d / (1 + u[0] * v[0] + u[1] * v[1])
    return [p[0] - (u[1] + v[1]) * k, p[1] + (u[0] + v[0]) * k]
  })
}

// Round every bend so that neighboring lines share one center.
function path(points: Point[], d: number) {
  let out = "M" + points[0].join(" ")
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i], u = unit(points[i - 1], p), v = unit(p, points[i + 1])
    const turn = u[0] * v[1] - u[1] * v[0]
    if (Math.abs(turn) < .001) continue
    const half = Math.tan(Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1])) / 2)
    const room = Math.min(...[points[i - 1], points[i + 1]].map(q => Math.hypot(q[0] - p[0], q[1] - p[1]))) / 2
    const t = Math.min(room, Math.max(16, 58 - d * Math.sign(turn)) * half), r = t / half
    out += `L${(p[0] - u[0] * t).toFixed(1)} ${(p[1] - u[1] * t).toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${turn > 0 ? 1 : 0} ${(p[0] + v[0] * t).toFixed(1)} ${(p[1] + v[1] * t).toFixed(1)}`
  }
  return out + "L" + points.at(-1)!.map(n => n.toFixed(1)).join(" ")
}

const trunk: Point[] = [
  [600, 300], [600, 540], [170, 970], [170, 1640], [230, 1700], [970, 1700], [1030, 1760],
  [1030, 2580], [970, 2640], [230, 2640], [170, 2700], [170, 3420],
]
export const ends = [170 - side(0), 450, 740, 1030]
const routes = [0, 1, 2, 3].map(i => {
  const x = 600 - side(i), y = 64 + 44 * i, down = 170 - side(i), turn = 3560 - gap * i
  const last: Point[] = i ? [[down, turn], [ends[i], turn], [ends[i], 3690]] : [[down, 3690]]
  return [[826, y], [x + 46, y], [x, y + 46], ...offset(trunk, side(i)).slice(1, -1), ...last] as Point[]
})

const [red] = routes, at = 5 // the first bend after the accounts stop
const [a, b] = [170 - side(0), 170 - side(1)]
const loop: Point[] = [[a, 1062], [a, 1084], [68, 1159], [68, 1462], [a, 1537], [a, 1560]]
const detour: Point[] = [[a, 1066], [b, 1066 + gap], [b, 1550], [a, 1550 + gap]]

export const lines = [
  { name: "Claude Max", color: "#e8412f", tracks: [path([...red.slice(0, at), loop[0]], side(0)), path([loop[5], ...red.slice(at)], side(0))] },
  { name: "Claude Pro", color: "#f5a800", tracks: [path(routes[1], side(1))] },
  { name: "ChatGPT Pro", color: "#3460f0", tracks: [path(routes[2], side(2))] },
  { name: "Local models", color: "#0b8f78", tracks: [path(routes[3], side(3))] },
]
export const closure = path(loop, side(0))
export const fork = path([[1003, 2130], [1003, 2160], [920, 2243], [920, 2330]], 0)
export const trains = [
  { when: "open", d: path([...red.slice(0, at), ...loop, ...red.slice(at)], side(0)) },
  { when: "closed", d: path([...red.slice(0, at), ...detour, ...red.slice(at)], side(0)) },
  ...lines.slice(1).map(({ tracks }) => ({ when: "always", d: tracks[0] })),
]
export const works = [300, 480, 660, 840]
export const harnesses = [900, 772, 644, 516, 388]
