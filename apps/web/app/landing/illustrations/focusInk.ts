// Each coordinate in this screen represents a vector mark six units wide.
// Group by ink and shape to avoid sending thousands of individual DOM nodes.
const rays = [
  ["#630926","#8c1534","#b51046","#db1640","#f8244f","#ff576c","#ff9292","#ffd2bb"],
  ["#8b1532","#b52b1f","#d33313","#ed4b13","#ff6617","#ff8734","#ffaf54","#ffe4a8"],
  ["#a22912","#d7510e","#f77e00","#ff9c0f","#ffb922","#ffd351","#ffe886","#fff6c4"],
  ["#003050","#005752","#007259","#06916e","#15af88","#32cf96","#81ecb0","#cef9c2"],
  ["#071b71","#053a9a","#055dc2","#047de2","#009fea","#09c8ee","#64e2fa","#c0faff"],
  ["#1b0b54","#251181","#3022a5","#4329cc","#583cef","#7660fb","#9279ff","#c9b9ff"],
]
const glass = ["#0d104a","#161470","#20279d","#274bd3","#2287e9","#28bdef","#5be6ff","#98f5ff","#cdffff","#f9ffff"]
const violet = ["#1e0a48","#310c68","#411685","#5d1ca9","#7135d5","#9659f9","#b690ff","#e2cbff","#f7ebff"]
const ocean = ["#0b1346","#0b1e6e","#102490","#102fb1","#1242d6","#1958ef","#1178fa","#129bf8","#0ac6f4","#48e3f6","#a6faff","#edffff"]
const copper = ["#411033","#820836","#b31e53","#f23650","#fe6131","#ff982c","#ffd37a","#fff0b4","#fffcd6"]

// A stable scatter field lets the website and downloaded vector share every fleck.
function noise(x: number, y: number, seed: number) {
  let n = Math.imul(x + 1327, 19349663) ^ Math.imul(y + 713, 73856093) ^ Math.imul(seed, 83492791)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}

// Monoline marks, independent of fonts in the viewer.
const marks = [
  "m-2-3 4 6m0-6-4 6", "m-2 0h4m-2-2v4", "m-2 3 4-6", "m-1-2 1-1v6m-1 0h2",
  "m-2-1h4m-4 2h4m-2-4-1 6m3-6-1 6", "m-2-2 4 2-4 2", "m2-1h-4v2h4",
  "m2-2q0-1-2-1t-2 3 2 3 2-3v-2m0 0-4 4", "m-2-2h4l-2 2 2 2h-4",
  "m2-2q-4-3-4 2t4 2", "m0-3q-2 0-2 3t2 3 2-3-2-3m0 2v2", "m-2-1h4m-4 2h4",
]

type Strokes = Map<string, string>
function add(paths: Strokes, ink: string, x: number, y: number, stroke = "h.01") {
  paths.set(ink, (paths.get(ink) ?? "") + "M" + x + " " + y + stroke)
}

function screen() {
  const dots: Strokes = new Map(), tiles: Strokes = new Map(), type: Strokes = new Map()
  const warm: Strokes = new Map(), cool: Strokes = new Map()
  function cell(x: number, y: number, colors: string[], value: number, round: number, detail = 1) {
    const salt = noise(x, y, 2)
    const grain = (noise(x, y, 1) - .5) * 1.96 + (salt > .82 ? 3.4 : .26) * (noise(x, y, 3) * 2 - 1)
    const level = Math.max(0, Math.min(colors.length - 1, Math.round(value + grain)))
    const shape = noise(x, y, 4) < round ? dots : tiles
    add(shape, colors[level], x, y)
    // A sparse second impression follows the pointer. Sample the same grid
    // as the print so the gaps between rays and the bright core stay clear.
    if (noise(x, y, 7) < .16 && level < colors.length - 1) {
      const bright = noise(x, y, 8) > .7
      if (shape === dots) add(cool, bright ? "#45d6ff" : "#1549ef", x, y)
      else add(warm, bright ? "#ffba26" : "#ff5021", x, y)
    }
    if (noise(x, y, 5) < .055 * detail) {
      const ink = level < colors.length * .57 ? "#fffdf2" : "#100f40"
      add(type, ink, x, y, marks[Math.floor(noise(x, y, 6) * marks.length)])
    }
  }
  return { dots, tiles, type, warm, cool, cell }
}

export const rayStarts = [123, 87, 117, 141, 93, 147]
export const rayHeight = (index: number) => 171 + index * 36
export const faceX = (y: number) => 528 - (y - 66) * .577

function crystal() {
  const layer = screen()
  const { cell } = layer
  const dust: Strokes = new Map(), muted: Strokes = new Map()
  for (let y = 15; y < 459; y += 6) {
    const left = y < 66 ? 600 - (y - 36) * 2.4 : faceX(y)
    const ridge = 528 + (y - 66) * .577
    const right = y < 360 ? 600 + (y - 36) * .593 : 792 - (y - 360)
    const band = Math.round((y - 171) / 36)
    for (let x = 9; x < 1188; x += 6) {
      const scatter = noise(x, y, 10)
      const flutter = noise(x, y, 11)
      const within = x >= left && x <= right && y >= 36 && y < 420
      // The six horizontal shafts use round dots. Break up the input edges.
      if (x < left && band >= 0 && band < rays.length && Math.abs(y - rayHeight(band)) < 15) {
        const start = rayStarts[band]
        const offset = (y - rayHeight(band)) / 6
        if (x >= start + (scatter - .5) * 38 || (x > start - 50 && flutter > .68)) {
          cell(x, y, rays[band], 3.6 - .59 * offset + .65 * Math.sin(x / 48 + band), .93)
          continue
        }
      }
      // One white-hot core, with cyan then cobalt along its edges.
      const radius = 5 + (x - 558) * .073
      const beam = Math.abs(y - 267)
      if (x >= 558 && x < 865 && beam < radius) {
        cell(x, y, glass, 10.5 - beam / radius * 7.8, .12, .55)
        continue
      }
      if (within) {
        const round = Math.max(.06, Math.min(.94, (610 - x) / 200))
        const facet = x - ridge
        const base = (y - 362) / 58
        // Refraction changes the angle at the sloping entrance face.
        let ray = -1
        if (x < 558) {
          ray = rays.findIndex((_, i) => {
            const t = (558 - x) / (558 - faceX(rayHeight(i)))
            return Math.abs(y - (267 + (rayHeight(i) - 267) * t)) < 13 * t + 1
          })
        }
        if (Math.abs(facet) < 4 || (x - left < 5 && y > 70) || Math.abs(y - 363) < 2) {
          cell(x, y, glass, 8.9, round, .25)
        } else if (ray >= 0) {
          cell(x, y, rays[ray], 4.4 + (x - left) / 54, round)
        } else if (base >= 0) {
          const ref = (x - 327) / 470
          if (base > .87) cell(x, y, glass, 1.2 + ref, round)
          else if (ref < .43 * base) cell(x, y, copper, 6 - base * 3, round)
          else if (ref > .67 + .18 * base) cell(x, y, glass, 5.4 - base * 5, round)
          else cell(x, y, violet, 1.2 + Math.abs(ref - .56) * 12 + base * 1.6, round)
        } else if (facet > 0) {
          const p = facet / (right - ridge)
          if (x > right - 7) cell(x, y, glass, 4.8, round)
          else if (y < 72 + (x - 528) * .64) cell(x, y, copper, 2 + p * 6, round)
          else if (y < 165 + (x - 600) * .4) cell(x, y, glass, 8.3 - p * 6, round)
          else if (y > 336 - (x - 714) * 1.8) cell(x, y, glass, 2.5 + p * 4, round)
          else cell(x, y, violet, 1.4 + p * 3 + (y - 220) / 75, round)
        } else {
          const t = (x - left) / (ridge - left)
          if (t < .16) cell(x, y, glass, 2.7 + t * 27, round)
          else if (t > .84) cell(x, y, glass, 5 - t * 3.5, round)
          else if (y > 264 + (x - 540) * .52) cell(x, y, violet, 7.6 - (y - 250) / 20, round)
          else cell(x, y, glass, 4 + t * 4.7 + (y - 150) / 74, round)
        }
        continue
      }
      const edge = x < left ? left - x : x - right
      const close = edge > 0 && edge < 31 && y > 33 && y < 432
      const spread = x < 410 ? Math.abs(y - 258) - 100 : x > 812 ? Math.abs(y - 247) - 145 : 0
      const pigment = x < 410 ? rays[Math.max(0, Math.min(5, band))] : glass
      if (scatter < (close ? .092 : spread < 48 ? .021 : .006)) {
        const ink = pigment[1 + Math.floor(flutter * 5)]
        if (noise(x, y, 12) < .24) add(muted, ink, x, y, marks[Math.floor(flutter * marks.length)])
        else add(dust, ink, x, y)
      }
    }
  }
  return { ...layer, dust, muted }
}

// The Silicon uses the same six-unit grid as the crystal. Clip this field to
// the shared sprout silhouette, leaving its gaze independent of the print.
function silicon() {
  const layer = screen()
  for (let y = 3; y < 324; y += 6) {
    for (let x = 3; x < 288; x += 6) {
      const u = x / 288, v = y / 324
      const reflected = 3 * Math.max(0, 1 - Math.hypot((u - .05) * 2.1, (v - .56) * 3.5))
      const rim = u > .9 || (u > .78 && v > .67) ? 1.6 : 0
      const light = Math.sin(u * 9 + v * 3.1) * .65 + Math.sin(x * .05 - y * .06) * .4
      const shade = 10.3 - v * 7.5 - u * 2.3 + light + reflected - rim
      layer.cell(x, y, v > .78 && u < .71 ? violet : ocean, shade, .068, .86)
    }
  }
  return layer
}

export const print = crystal()
export const avatar = silicon()
