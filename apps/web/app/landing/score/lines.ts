// Each ribbon is a ruled surface between two splines. The points move at
// different speeds so crossing strands open into a fan, then gather again.
const ribbons = [
  {
    inks: ["#db2537", "#ff7e19", "#fc3467", "#6e42f4", "#1266ff", "#1abaec"],
    a: [140, 215, -32, 142, 440, 254, 86, -67, 346, 211, 121, 194],
    b: [190, 308, 114, 311, 237, 160, 257, 203, 71, 387, 173, 210],
  },
  {
    inks: ["#ffb545", "#fc5b1d", "#fc6674", "#9c3de5", "#3924c8", "#316dff"],
    a: [140, 144, 303, 62, 67, 388, 260, 100, 111, 172, 335, 260],
    b: [260, 333, 202, 112, -3, 181, 390, 368, 109, 13, 137, 160],
  },
  {
    inks: ["#ff735c", "#d23281", "#7448ff", "#1d49ff", "#1591ff", "#04d6c0"],
    a: [70, 205, 444, 251, 110, -34, 176, 334, 244, 66, 148, 289],
    b: [200, 151, 44, 384, 259, 289, 249, 219, 399, 167, -66, 253],
  },
]

const moods = [
  [0, 1, 0], [1.7, 1.1, 1.9], [2.9, .9, 4.7], [4.3, 1.03, 7.2], [5.6, 1.13, 9.5],
]
export function strokeScore(ctx: CanvasRenderingContext2D, time: number, choice: number) {
  const { width, height } = ctx.canvas
  const compression = Math.max(1, Math.min(1.42, 3.4 * height / width))
  const xScale = width / 1440 * compression
  ctx.setTransform(xScale, 0, 0, height / 420, (1 - compression) * width / 2, 0)
  ctx.clearRect(0, 0, 1440, 420)
  ctx.lineWidth = Math.min(2.2, Math.max(1, 1.6 / xScale))
  const i = Math.floor(choice)
  const j = Math.ceil(choice)
  const [phase, amp, offset] = moods[i].map((v, k) => v + (moods[j][k] - v) * (choice - i))
  for (let j = 0; j < ribbons.length; j++) {
    const { a, b, inks } = ribbons[j]
    const ink = ctx.createLinearGradient(0, 0, 1440, 0)
    inks.forEach((_, k) => ink.addColorStop(k / (inks.length - 1), inks[k]))
    ctx.strokeStyle = ink
    const strands = 48
    for (let i = 0; i < strands; i++) {
      const q = i / (strands - 1)
      const f = .5 - Math.cos(q * Math.PI) * .5
      const t = time * .55 + j * 1.18 + q * 1.4
      const u = q * 2 - 1
      ctx.globalAlpha = .36 + .42 * Math.abs(u)
      ctx.beginPath()
      let fromX = 0, fromY = 0
      for (let k = 0; k < a.length; k++) {
        const x = -232 + k * 174 + 61 * u * Math.sin(k * 2.6 + t + phase) + 35 * Math.sin(k + offset)
        const spine = (a[k] * (1 - f) + b[k] * f - 210) * .8
        const motion = 34 * Math.cos(t + k * 1.53 + offset) + 27 * Math.sin(k * 1.75 + t - phase + u * 1.24)
        const y = 210 + 224 * Math.tanh(amp * (spine + motion) / 245)
        if (k === 0) ctx.moveTo(x, y)
        else ctx.quadraticCurveTo(fromX, fromY, (fromX + x) / 2, (fromY + y) / 2)
        fromX = x
        fromY = y
      }
      ctx.stroke()
    }
  }
  ctx.globalAlpha = 1
}
