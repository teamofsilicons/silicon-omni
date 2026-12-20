import { airTrail, reflection, scenes, stitch, trace } from "./details"
import type { Illustration } from "./index"

const width = 1000, height = 400
const pitch = width / 240
const tau = Math.PI * 2
const alphabet = "01+≋*{}×↗"
const colors = ["#ff7a26", "#ff5361", "#ffb229", "#22ca9f", "#0c9de4", "#2856fa", "#6645db"]
type Pointer = { x: number; y: number; live: boolean; touch: number }

export function smooth(v: number, start: number, end: number) {
  const p = Math.max(0, Math.min(1, (v - start) / (end - start)))
  return p * p * (3 - 2 * p)
}

function sample(image: HTMLImageElement, origin?: [number, number]) {
  const stencil = document.createElement("canvas")
  stencil.width = 240
  stencil.height = 96
  const ctx = stencil.getContext("2d")!
  ctx.imageSmoothingQuality = "high"
  ctx.drawImage(image, 0, 0, 240, 96)
  const data = ctx.getImageData(0, 0, 240, 96).data
  let seed = 37
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const cells = []
  // Normalize the wave to the furthest corner so it clears the print before repeating.
  const extent = origin ? Math.hypot(Math.max(origin[0], width - origin[0]), Math.max(origin[1], height - origin[1])) : 1
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2]
    if (Math.min(r, g, b) > 234) continue
    const x = ((i / 4) % 240 + .5) * pitch
    const y = (Math.floor(i / 960) + .5) * pitch
    const round = x + random() * 150 < 575
    const radius = Math.hypot(x - width / 2, y - height / 2)
    const sweep = origin ? Math.hypot(x - origin[0], y - origin[1]) * width / extent : x + (y - 200) * .35
    const phase = random()
    const grain = random()
    const strength = Math.min(1, (255 - Math.min(r, g, b)) / 160)
    cells.push({
      x, y, phase, grain, round, strength,
      ink: "rgb(" + r + " " + g + " " + b + ")",
      dark: r * .3 + g * .59 + b * .11 < 140,
      when: radius / 915 + grain * .095 - .19,
      sweep: sweep + 16 * phase,
      heat: 0,
    })
  }
  return cells
}

export function createInk(canvas: HTMLCanvasElement, image: HTMLImageElement, id: Illustration) {
  const ctx = canvas.getContext("2d", { alpha: false })
  if (!ctx) return
  const scene = scenes[id] ?? {}
  const cells = sample(image, scene.ripple)
  const active = cells.filter(p => p.grain < (scene.scales ? .48 : .24))
  const threads = scene.threads?.map(trace)
  const ground = document.createElement("canvas")
  const left = scene.seam ? new Path2D(scene.seam) : null
  const right = new Path2D()
  if (left) { right.rect(0, 0, width, height); right.addPath(left) }

  function resize() {
    // The still sets the layout before the first frame makes the canvas visible.
    const w = Math.round(Math.min(2160, image.clientWidth * devicePixelRatio))
    if (w < 1 || w === ground.width && ground.height === Math.round(w * .4)) return
    canvas.width = ground.width = w
    canvas.height = ground.height = Math.round(w * .4)
    ctx!.setTransform(w / width, 0, 0, canvas.height / height, 0, 0)
    const base = ground.getContext("2d")!
    base.setTransform(w / width, 0, 0, canvas.height / height, 0, 0)
    base.imageSmoothingQuality = "high"
    base.drawImage(image, 0, 0, width, height)
    if (scene.air) {
      // The animated bubbles occupy the paper where the still shows one breath.
      base.fillStyle = "white"
      base.fill(new Path2D(scene.air.mask))
    }
  }
  resize()

  function dot(x: number, y: number, size: number, round: boolean) {
    if (round) {
      ctx!.beginPath()
      ctx!.arc(x, y, size / 2, 0, tau)
      ctx!.fill()
    } else ctx!.fillRect(x - size / 2, y - size / 2, size, size)
  }

  let last = 0
  function paint(now: number, progress: number, pointer: Pointer) {
    if (!ctx) return
    const t = now / 1000
    const dt = Math.min(80, now - last)
    last = now
    const finish = smooth(progress, .50, .73)
    ctx.globalAlpha = 1
    ctx.fillStyle = "white"
    ctx.fillRect(0, 0, width, height)

    // Grow the two inks out of the same point. Their positions are fixed in
    // the paper, so reversing the scroll retraces exactly the same marks.
    if (finish < 1) {
      for (const p of cells) {
        if (progress < p.when) continue
        const fade = smooth(progress, p.when, p.when + .14)
        ctx.fillStyle = p.ink
        ctx.globalAlpha = fade
        dot(p.x, p.y, pitch * (.51 + .44 * p.strength) * (.2 + .8 * fade), p.round)
      }
    }
    if (finish <= 0) return

    const wave = Math.sin(t * 1.48)
    const float = scene.weight ? wave * scene.weight : 0
    const drift = left ? (1 + Math.sin(t * 1.17)) * 2.6 : 0
    const rise = left ? Math.sin(t * 1.92) * 4.1 : 0
    ctx.globalAlpha = finish
    if (left) {
      ctx.save()
      ctx.clip(left)
      ctx.drawImage(ground, 0, 0, width, height)
      ctx.restore()
      ctx.save()
      ctx.translate(drift, rise)
      ctx.clip(right, "evenodd")
      ctx.drawImage(ground, 0, 0, width, height)
      ctx.restore()
    } else {
      ctx.drawImage(ground, 0, float, width, height)
    }
    if (progress < .69) return

    const live = pointer.live || pointer.touch > now
    const handX = pointer.x * width, handY = pointer.y * height
    const band = (t * .168 % 1) * 1380 - 190
    ctx.font = "bold 7px monospace"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    for (const p of active) {
      const moving = left && p.x > 530
      const x = p.x + (moving ? drift : 0)
      const y = p.y + (moving ? rise : float)
      if (p.grain < .175 && (live || p.heat > .004)) {
        const d2 = (handX - x) ** 2 + (handY - y) ** 2
        const target = live ? Math.max(0, 1 - d2 / (90 * 90)) ** 2 : 0
        p.heat += (target - p.heat) * (1 - Math.exp(-dt / (target > p.heat ? 50 : 360)))
        if (p.heat > .009) {
          ctx.globalAlpha = Math.min(.95, p.heat * 1.25)
          ctx.fillStyle = p.round ? (p.phase > .5 ? "#1352fe" : "#08cbef") : (p.phase > .5 ? "#ff4935" : "#ffb424")
          dot(x, y, pitch * (1 + p.heat * .19), !p.round)
          continue
        }
      }
      // A band of changing pigment on scales, a narrow glint on the woven pieces.
      const dist = p.sweep - band
      const span = scene.scales ? 103 : 48
      if (Math.abs(dist) < span) {
        ctx.globalAlpha = (1 - Math.abs(dist) / span) * p.strength * (scene.scales ? .83 : .61)
        ctx.fillStyle = scene.scales
          ? colors[Math.floor(x / 151 + t * .37 + p.phase * .8) % colors.length]
          : p.phase > .4 ? "#fffdeb" : p.round ? "#ffc438" : "#77edff"
        dot(x, y, pitch, p.round)
      }
      if (p.grain > .077) continue
      const beat = t * (.21 + p.grain) + p.phase * 23
      const u = beat % 1
      if (u > .25) continue
      const alpha = Math.sin(4 * Math.PI * u) ** 2
      ctx.globalAlpha = .82 * alpha
      ctx.fillStyle = p.ink
      ctx.fillRect(x - 2.5, y - 2.5, 5, 5)
      ctx.fillStyle = p.dark ? "#fff8e7" : "#273273"
      ctx.fillText(alphabet[Math.floor(beat) % alphabet.length], x, y - alpha * .8)
    }

    ctx.save()
    ctx.translate(id === "encounter" ? drift : 0, float + (id === "encounter" ? rise : 0))
    if (scene.air) airTrail(ctx, scene.air, t)
    ctx.restore()
    threads?.forEach((path, i) => {
      const cycle = id === "mechanical-diver" ? (t / 2.3 + 3 - i) % 3 : (t / 2.8 + i * .31) % 1
      if (cycle < 1) stitch(ctx, path, cycle)
    })
    scene.glints?.forEach((pos, i, points) => {
      const offset = points.length > 4 ? 1 - i / points.length : i * .33
      reflection(ctx, pos, (t * .32 + offset) % 1)
    })
    if (scene.flying) {
      for (let i = 0; i < 18; i++) {
        const u = (t * .16 + i * .317) % 1
        const x = 68 + (i * 167 % 810) + 55 * u
        const y = 100 + (i * 79 % 275) - 79 * u + 6 * Math.sin(i + t * 2)
        ctx.fillStyle = x < 480 ? "#ff713c" : "#1d6bff"
        ctx.globalAlpha = Math.sin(u * Math.PI) * .59
        dot(x, y, i % 2 === 0 ? 3.4 : 2.2, x < 480)
      }
    }
  }
  return { paint, resize }
}
