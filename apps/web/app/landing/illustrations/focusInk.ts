// The ribbons share an optical center, but each has its own cut end and bend.
// Keep the spine separate so the passing highlights follow the refracted light.
export const bands = [
  {
    ink: "#ef3845", colors: ["#701135", "#ad153b", "#f2243d", "#ff5b48", "#ffb662"],
    shape: "M85 119C215 114 295 164 459 158L558 267 449 182C299 191 198 139 66 145L90 136 78 133 110 129 74 128 102 123Z",
    spine: "M85 132C230 126 302 179 454 170L558 267",
    cut: "M70 145C209 138 297 191 449 182L558 267 450 176C276 183 227 128 70 145Z",
  },
  {
    ink: "#ff732a", colors: ["#971536", "#e33714", "#ff5816", "#ff8e23", "#ffcf67"],
    shape: "M53 161C205 145 291 200 440 193L558 267 427 218C278 221 189 172 43 187L72 179 40 179 94 171 53 171 77 165Z",
    spine: "M72 172C203 161 287 208 434 206L558 267",
    cut: "M43 187C189 172 278 221 427 218L558 267 429 211C266 219 204 158 43 187Z",
  },
  {
    ink: "#ffbe13", colors: ["#db4816", "#ff8424", "#ffae22", "#ffd459", "#fff2a7"],
    shape: "M104 200C225 195 275 234 419 228L558 267 406 253C272 263 206 217 85 227L126 218 83 219 118 212 91 209 151 205Z",
    spine: "M106 213C217 206 281 247 412 241L558 267",
    cut: "M85 227C206 217 272 263 406 253L558 267 409 245C275 257 229 210 85 227Z",
  },
  {
    ink: "#03ad88", colors: ["#044468", "#00806e", "#06ab86", "#43d19d", "#c2ec87"],
    shape: "M65 244C208 219 262 266 396 263L558 267 383 288C256 288 176 247 54 270L92 258 44 263 88 251 58 253 92 243Z",
    spine: "M66 256C198 234 258 277 389 275L558 267",
    cut: "M54 270C176 247 256 288 383 288L558 267 386 282C246 278 184 237 54 270Z",
  },
  {
    ink: "#129deb", colors: ["#182884", "#0055cc", "#008fea", "#10c4f0", "#7af3f2"],
    shape: "M34 292C190 255 257 300 376 298L558 267 361 324C247 327 172 286 39 316L57 309 36 309 86 296 24 306 85 287Z",
    spine: "M62 297C186 272 245 312 368 310L558 267",
    cut: "M39 316C172 286 247 327 361 324L558 267 365 316C244 320 166 274 39 316Z",
  },
  {
    ink: "#5548cf", colors: ["#201555", "#30209c", "#4e3dd0", "#894efb", "#cb9bfe"],
    shape: "M102 322C197 307 243 337 356 333L558 267 341 358C238 363 183 336 93 350L119 342 83 343 126 332 85 333 119 326Z",
    spine: "M109 334C196 322 244 350 348 345L558 267",
    cut: "M93 350C183 336 238 363 341 358L558 267 344 350C231 358 184 322 93 350Z",
  },
]

export const front = "M515 65L722 415Q519 413 306 417Q409 241 515 65Z"
export const side = "M515 65L589 32Q699 211 791 369L722 415Z"
export const beam = "M558 267L850 247V288Z"
// One transform for the printed silhouette, the hover clip and the moving eyes.
const angle = -4 * Math.PI / 180, scale = 1.72
const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale
const tx = 762 + (scale - c) * 120 + s * 125, ty = 50 + (scale - c) * 125 - s * 120
export const pose = `matrix(${c} ${s} ${-s} ${c} ${tx} ${ty})`
export function sproutPoint(x: number, y: number): [number, number] {
  return [tx + c * x - s * y, ty + s * x + c * y]
}

export const depth = "M80 60L97 51H177V61H197V71H207V91H217V151L207 156V161L197 166V171L180 180H177V191L160 200 140 180H117V191L100 200 74 177Z"
export const leaves = ["M114 45Q76 51 72 14Q106 12 114 45Z", "M116 44Q115 9 160 13Q151 45 116 44Z"]
