import type { Cell, Part } from "./print"

export type Place = { x: number; y: number; size: number; turn: number; alpha: number }
export type Scene = { t: number; delta: number; active: string; live: boolean; calm: boolean }

const clamp = (v: number) => Math.max(0, Math.min(1, v))
const ease = (v: number) => v * v * v * (v * (6 * v - 15) + 10)
const toward = (v: number, target: number, step: number) => v + Math.max(-step, Math.min(step, target - v))

// A part with data-to pours to its other place, mark by mark, while data-by is pointed at.
export function carry(part: Part) {
  const [dx, dy, lift] = part.to
  const far = Math.hypot(dx, dy)
  const along = part.cells.map(c => (c.x * dx + c.y * dy) / far)
  const first = Math.max(...along), length = first - Math.min(...along) || 1
  const delay = new Map(part.cells.map((c, i) => [c, .34 * (first - along[i]) / length + .16 * c.chance]))
  let clock = 0
  return ({ delta, active, calm }: Scene) => {
    const target = Number(active === part.by)
    clock = toward(clock, target, delta / (calm ? 260 : 1150))
    part.x = clock === 1 ? dx : 0
    part.y = clock === 1 ? dy : 0
    part.place = clock && clock < 1 ? (c: Cell): Place => {
      if (calm) return { x: c.chance < clock ? dx : 0, y: c.chance < clock ? dy : 0, size: 1, turn: 0, alpha: 1 }
      const q = ease(clamp((clock - delay.get(c)!) / .5)), air = Math.sin(q * Math.PI)
      return {
        x: dx * q + air * (c.pick - .5) * 30 * -dy / far,
        y: dy * q - 4 * q * (1 - q) * lift + air * (c.pick - .5) * 30 * dx / far,
        size: 1 - air * .22 * c.grain, turn: q * Math.PI * 2 * (c.pick > .5 ? 1 : -1), alpha: 1,
      }
    } : undefined
    return clock !== target
  }
}

type Balloon = { part: Part; knot: [number, number]; ring: [number, number]; hub: [number, number]; hold: number; burst: number; full: number; phase: number }

// Parts with data-string hold up the part named basket. The one being pointed at bursts, and the others take the weight.
export function lift(parts: Part[]) {
  const basket = parts.find(({ name }) => name === "basket")!
  const balloons: Balloon[] = parts.filter(({ string }) => string.length).map((part, i) => {
    const [ax, ay, bx, by] = part.string
    const xs = part.cells.map(c => c.x), ys = part.cells.map(c => c.y)
    return {
      part, knot: [ax, ay], ring: [bx, by], hold: 0, burst: 0, full: 1, phase: i * 2.399,
      hub: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2],
    }
  })
  let sink = 0, speed = 0, time = 0

  function update({ t, delta, active, live, calm }: Scene) {
    time = t
    let moving = false, down = 0
    for (const b of balloons) {
      // Crossing a balloon on the way to another one should not burst it.
      b.hold = active === b.part.name ? b.hold + delta : 0
      if (b.hold > 90 && !b.burst && b.full > .85) {
        b.burst = .001
        if (!calm) speed += 74
      }
      if (b.burst && b.burst < 1) b.burst = toward(b.burst, 1, delta / (calm ? 220 : 950))
      else if (b.burst && !b.hold) b.burst = b.full = 0
      else if (!b.burst) b.full = toward(b.full, 1, delta / (calm ? 220 : 1250))
      if (b.burst ? b.burst < 1 || !b.hold : b.hold || b.full < 1) moving = true
      down += b.burst ? 1 : 1 - ease(b.full)
    }
    const step = delta / 1000
    speed += ((down * 7 - sink) * 62 - speed * 6.4) * step
    sink = calm ? 0 : sink + speed * step
    if (Math.abs(speed) > .4 || Math.abs(down * 7 - sink) > .1) moving = true
    basket.y = sink + (live ? Math.sin(t * .8) * 2.6 : 0)
    basket.x = live ? Math.sin(t * .47 + 1) * 2.2 : 0
    for (const b of balloons) {
      const { part, hub, knot } = b
      part.x = live ? Math.sin(t * .43 + b.phase) * 3.4 : 0
      part.y = sink * .55 + (live ? Math.sin(t * .71 + b.phase * 1.7) * 3.6 : 0)
      part.place = b.burst ? (c: Cell): Place => {
        if (calm) return { x: 0, y: 0, size: 1, turn: 0, alpha: Number(c.chance > b.burst) }
        const s = b.burst * .95, away = 1 - Math.exp(-s * 5.5)
        const angle = Math.atan2(c.y - hub[1], c.x - hub[0]) + (c.pick - .5) * 1.1, push = 26 + 150 * c.chance ** 2
        const x = Math.cos(angle) * push * away, y = Math.sin(angle) * push * away + 150 * s * s * (.35 + c.grain)
        // Fade out before the edge of the picture can cut a mark off.
        const room = clamp(Math.min(c.x + x, 1200 - c.x - x, c.y + y, 480 - c.y - y) / 44)
        return {
          x, y, size: 1 - s * .55, turn: s * 7 * (c.pick - .5),
          alpha: clamp(1.25 - b.burst * (1.3 + c.grain * .9)) * (1 - away * (1 - room)),
        }
      } : b.full < 1 ? (c: Cell): Place => {
        if (calm) return { x: 0, y: 0, size: 1, turn: 0, alpha: Number(c.chance < b.full) }
        const q = clamp(b.full * 1.35 - c.chance * .35), out = 1 + 2.2 * (q - 1) ** 3 + 1.2 * (q - 1) ** 2
        return { x: (knot[0] - c.x) * (1 - out), y: (knot[1] - c.y) * (1 - out), size: .35 + .65 * q, turn: 0, alpha: clamp(q * 2.4) }
      } : undefined
    }
    return moving
  }

  function strings(pen: CanvasRenderingContext2D) {
    for (const { part, knot, ring, burst, full, phase } of balloons) {
      const slack = burst ? ease(clamp(burst * 1.5)) : 1 - ease(clamp(full * 1.6))
      const bx = ring[0] + basket.x, by = ring[1] + basket.y
      const side = Math.sign(knot[0] - 600) || 1
      const ax = (knot[0] + part.x) * (1 - slack) + (bx + side * 16) * slack
      const ay = (knot[1] + part.y) * (1 - slack) + (by + 52) * slack
      // A string under load is almost straight, with a slight sag.
      const sag = Math.abs(ax - bx) * .09
      const cx = (ax * .54 + bx * .46) * (1 - slack) + (bx + side * 26) * slack, cy = ay + (by - ay) * .5 + sag - slack * 46
      const point = (u: number) => [(1 - u) ** 2 * ax + 2 * u * (1 - u) * cx + u * u * bx, (1 - u) ** 2 * ay + 2 * u * (1 - u) * cy + u * u * by]
      let [px, py] = point(0), left = 0
      for (let i = 1; i <= 160; i++) {
        const [qx, qy] = point(i / 160)
        left -= Math.hypot(qx - px, qy - py)
        if (left <= 0) {
          // Its color runs down the string to the Silicon while the balloon is up.
          const flow = part.ink && slack < .02 ? Math.max(0, Math.sin((i / 160 - time * .34) * 7 + phase)) ** 8 : 0
          pen.save()
          pen.translate(qx, qy)
          pen.rotate(Math.atan2(qy - py, qx - px))
          pen.fillStyle = "#1b1c5e"
          pen.fillRect(-2.3, -1.5, 4.6, 3)
          if (flow > .02) {
            pen.globalAlpha = flow
            pen.fillStyle = part.ink
            pen.fillRect(-2.5, -2.5, 5, 5)
          }
          pen.restore()
          left += 5
        }
        px = qx; py = qy
      }
    }
  }
  return { update, strings }
}
