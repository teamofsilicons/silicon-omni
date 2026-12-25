// Eggs and islands use the same marks as the birds: one short stroke per dot, one path per color.
function print(width: number, height: number, ink: (x: number, y: number, grain: number) => string | undefined, seed: number) {
  const marks = new Map<string, string>()
  let n = seed
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    n = (n * 16807) % 2147483647
    const color = ink(x, y, n / 2147483647)
    if (color) marks.set(color, (marks.get(color) ?? "") + `M${x} ${y}h.01`)
  }
  return [...marks].map(([color, d]) => <path key={color} d={d} stroke={color} />)
}

const shells = [["#d98a4e", "#f2bd86", "#8a3517"], ["#6fae9f", "#a9d5c8", "#1f5a4f"], ["#8f7bd0", "#c0b2ec", "#3a2888"], ["#dfb02f", "#f3d56e", "#8a5a08"], ["#a89c80", "#cfc6ae", "#574e3b"], ["#e0705a", "#f4a896", "#93291a"]]
export function Egg({ size, shell }: { size: number; shell: number }) {
  const [shade, light, speck] = shells[shell], w = size, h = Math.round(size * 1.32)
  return <svg viewBox="-1 -1 32 40" aria-hidden="true" fill="none" strokeWidth=".94" strokeLinecap="round">
    <g transform={`translate(${(30 - w) / 2} ${38 - h})`}>{print(w, h, (x, y, r) => {
      const v = (y - h * .57) / (h * (y < h * .57 ? .57 : .43)), u = (x - (w - 1) / 2) / (w / 2)
      if (u * u + v * v > 1) return
      return r < .09 ? speck : u * .8 + v * .6 + r * .5 > .58 ? shade : light
    }, 77 + shell * 13)}</g>
  </svg>
}

export function Island({ colors, seed }: { colors: string[]; seed: number }) {
  return <svg viewBox="-1 -1 40 30" aria-hidden="true" fill="none" strokeWidth=".84" strokeLinecap="round">
    {print(38, 28, (x, y, r) => {
      const u = (x - 18.5) / 18, v = (y - 13.5) / 13, a = Math.atan2(v, u)
      const shore = .78 + .13 * Math.sin(a * 3 + seed) + .09 * Math.sin(a * 5 + seed * 2.3)
      const d = Math.hypot(u, v) / shore + (r - .5) * .09
      return d < .5 ? colors[0] : d < .76 ? colors[1] : d < 1 ? colors[2] : undefined
    }, seed * 991)}
  </svg>
}
