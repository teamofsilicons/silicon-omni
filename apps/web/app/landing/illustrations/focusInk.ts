// The bands stay parallel up to the left edge of the glass. Each refracts
// to a four-unit stripe at the middle of the 1200 × 480 print.
export const bands = [
  ["#6f0e35", "#c0173d", "#f03246", "#ff5751", "#ff9d70"],
  ["#991e1c", "#da3819", "#ff5b1a", "#ff8b28", "#ffd077"],
  ["#bf5316", "#ee8213", "#ffac10", "#ffd247", "#fff2b4"],
  ["#014568", "#007d71", "#09a882", "#54ca85", "#c6ef92"],
  ["#102774", "#0958bc", "#0096dc", "#1dcced", "#aef8fc"],
  ["#201866", "#3334a2", "#6247d8", "#9677f9", "#cfc4ff"],
].map((colors, i) => {
  const x = [165, 125, 155, 180, 135, 165][i]
  const y = 125 + i * 40
  const hit = Math.round(553 - (y - 60) * .55)
  const out = 228 + 4 * i
  const shape = `M${x} ${y}H${hit}L600 ${out}V${out + 4}L${hit - 16} ${y + 30}H${x}Z`
  return { colors, x, y, hit, shape }
})

export const front = "M553 60L740 431H349Z"
export const side = "M553 60L614 28 802 399 740 431Z"
export const beam = "M600 228L708 221 801 214V266L708 259 600 252Z"

// One transform for the printed silhouette, the hover clip and the moving eyes.
const angle = -2.5 * Math.PI / 180, scale = 1.45
const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale
const tx = 934 - c * 120 + s * 125, ty = 252 - c * 125 - s * 120
export const pose = `matrix(${c} ${s} ${-s} ${c} ${tx} ${ty})`
export function sproutPoint(x: number, y: number): [number, number] {
  return [tx + c * x - s * y, ty + s * x + c * y]
}

export const depth = "M80 60L97 51H177V61H197V71H207V91H217V151L207 156V161L197 166V171L180 180H177V191L160 200 140 180H117V191L100 200 74 177Z"
export const leaves = ["M114 45C92 49 76 42 66 14Q106 8 114 45Z", "M116 44C123 10 149 7 165 12Q155 47 116 44Z"]
