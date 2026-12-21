import type { ReactNode } from "react"

export type Artwork = { id: string; children: ReactNode }

export function Spectrum({ id, colors, x = 0, y = 1 }: { id: string; colors: string[]; x?: number; y?: number }) {
  return <linearGradient id={id} x2={x} y2={y}>
    {colors.map((color, i) => <stop key={i} offset={i / (colors.length - 1)} stopColor={color}/>)}
  </linearGradient>
}

export function Glints({ points }: { points: [number, number, number, string][] }) {
  return <>{points.map(([x, y, size, color], i) =>
    <g key={i} transform={"translate(" + x + " " + y + ") scale(" + size / 20 + ")"}>
      <path className="art-glint" fill={color} style={{ animationDelay: -i * .43 + "s" }}
        d="M0-23Q3-3 19 0Q3 3 0 23Q-3 3-19 0Q-3-3 0-23"/>
    </g>)}</>
}

// A repeatable mist of ink around the solid forms. Keep it identical on the
// server, during hydration and in the downloaded SVG.
export function Dust({ points }: { points: [number, number, number, number, string][] }) {
  return <>{points.map(([cx, cy, width, height, color], j) =>
    <g key={j} fill={color}>{Array.from({ length: 28 }, (_, i) => {
      const x = cx + (((i + 9 * j) * 1237 % 97) / 97 - .5) * width
      const y = cy + (((i + j) * 1049 % 113) / 113 - .5) * height
      const r = 1 + (i * 13 % 7) * .39
      return i % 3 ? <circle key={i} cx={x} cy={y} r={r} opacity={.24 + i % 5 * .15}/>
        : <rect key={i} x={x} y={y} width={r * 2} height={r * 2} opacity=".68"/>
    })}</g>)}</>
}
