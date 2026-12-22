// Each ribbon bends at the left face of the prism. The fine fold on its
// underside follows the same curve, like a sliver of the darker reverse.
export const bands = [
  {
    colors: ["#691537", "#a61737", "#e32237", "#ff5349", "#ff9570"],
    shape: "M188 42C335 12 309 159 513 132L600 227V232L501 155C315 177 285 61 188 42Z",
    cut: "M188 42C301 50 308 180 505 146L600 232L501 155C315 177 285 61 188 42Z",
  },
  {
    colors: ["#9e2030", "#e63b1f", "#ff5c1d", "#ff902c", "#ffcc78"],
    shape: "M142 119C243 23 314 201 493 169L600 232V236L481 191C330 217 257 87 142 119Z",
    cut: "M142 119C245 61 317 209 486 182L600 236L481 191C330 217 257 87 142 119Z",
  },
  {
    colors: ["#cb4619", "#fc7613", "#ffa318", "#ffd350", "#fff2ba"],
    shape: "M155 197C252 85 305 243 474 204L600 236V240L461 228C314 269 264 153 155 197Z",
    cut: "M155 197C258 121 304 261 467 217L600 240L461 228C314 269 264 153 155 197Z",
  },
  {
    colors: ["#004764", "#007475", "#06a78e", "#4bc799", "#caf29a"],
    shape: "M176 273C244 165 321 287 454 240L600 240V244L442 262C338 315 242 221 176 273Z",
    cut: "M176 273C239 202 322 306 447 253L600 244L442 262C338 315 242 221 176 273Z",
  },
  {
    colors: ["#122786", "#0659b7", "#0097e4", "#18cbea", "#a6f3fb"],
    shape: "M150 353C211 238 308 352 435 275L600 244V248L422 299C313 380 231 287 150 353Z",
    cut: "M150 353C230 269 287 372 428 288L600 248L422 299C313 380 231 287 150 353Z",
  },
  {
    colors: ["#17185e", "#3031ac", "#4949d4", "#8c76fa", "#c8c4ff"],
    shape: "M206 428C244 352 331 412 416 310L600 248V252L401 337C342 445 283 383 206 428Z",
    cut: "M206 428C262 371 337 434 407 327L600 252L401 337C342 445 283 383 206 428Z",
  },
]

export const front = "M553 60L740 431H349Z"
export const side = "M553 60L614 28 802 399 740 431Z"
export const beam = "M595 227L662 232 829 232V248H662L595 252Z"

// One transform for the printed silhouette, the hover clip and the moving eyes.
const angle = -8 * Math.PI / 180, scale = 1.43
const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale
const tx = 921 - c * 120 + s * 125, ty = 240 - c * 125 - s * 120
export const pose = `matrix(${c} ${s} ${-s} ${c} ${tx} ${ty})`
export function sproutPoint(x: number, y: number): [number, number] {
  return [tx + c * x - s * y, ty + s * x + c * y]
}

export const depth = "M80 60L97 51H177V61H197V71H207V91H217V151L207 156V161L197 166V171L180 180H177V191L160 200 140 180H117V191L100 200 74 177Z"
export const leaves = ["M114 45C92 49 76 42 66 14Q106 8 114 45Z", "M116 44C123 10 149 7 165 12Q155 47 116 44Z"]
