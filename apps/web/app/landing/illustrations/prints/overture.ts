import { blue, gold, ink, iris, note, pen, red, rose, teal, tone, type Pen } from "./engine"
import { flame, azure, pearl, conductor, podium } from "./ensemble"

function swallow(p: Pen, cool: boolean) {
  const f = cool ? p.place(1197, 7, 0, 1, true) : p.place()
  const { paint, oval } = f
  const plum = cool ? azure : flame,
    chest = cool ? pearl : gold,
    accent = cool ? teal : red
  const light = (x: number, y: number, r: number) =>
    tone(plum, 0.37 - (x - 232) / 493 - (y - 155) / 586 + 0.15 * Math.sin((x - y * 0.4) / 16), r)
  // The far wing tucks behind the crown.
  paint("M278 264Q229 155 267 42Q296 67 317 131L325 82Q353 115 336 231Z", light)
  paint("M265 44Q270 132 304 153L301 133L331 179L321 113L315 131Z", plum[2])
  paint("M274 83Q292 160 325 201Q275 182 274 83Z", plum[6])
  // Forked tail, with the long outside streamers tapering down to the page.
  paint("M276 249Q223 341 104 385Q172 392 255 337L152 441Q270 402 334 289Z", (x, y, r) =>
    tone(plum, 0.32 + 0.13 * Math.sin((y + x * 0.65) / 9) + (x - 235) / 403, r),
  )
  paint("M312 282Q233 398 159 436Q234 401 277 301Z", plum[1])
  paint("M217 373L295 288L263 344Z", plum[5])
  paint("M153 375L257 324L215 355Z", chest[4])
  // Shoulder, body, bib and head.
  paint("M216 325C242 294 258 201 330 204C354 126 434 134 442 191Q437 247 396 283Q336 325 216 325Z", (x, y, r) =>
    tone(chest, 0.82 - (x - 272) / 425 - (y - 259) / 246, r),
  )
  paint("M230 314Q238 210 335 192Q375 122 431 165L440 192L405 213Q354 195 332 251Q287 296 230 314Z", (x, y, r) =>
    tone(plum, 0.44 + (x - 359) / 350 - (y - 191) / 161, r),
  )
  paint("M348 202Q399 240 439 196Q431 250 378 264L387 246L351 255L363 232L319 236Z", (x, y, r) =>
    tone(accent, 0.3 + (256 - y) / 226 - (x - 391) / 292, r),
  )
  paint("M344 194Q390 160 429 184L443 191Q418 219 376 206Z", ink)
  paint("M347 186Q390 134 429 175Q397 162 376 178Z", plum[5])
  oval(400, 188, 17, 17, chest[5])
  oval(402, 188, 12, 13, ink)
  oval(405, 183, 5, 5, "#ffffff")
  paint("M432 183L485 174L433 201Z", ink)
  paint("M433 198L467 184L435 206Z", gold[3])
  // Each primary has a separate point and a lighter inside edge.
  paint(
    "M324 249C271 153 171 171 113 49Q113 117 149 169L109 141Q127 195 172 221L131 216Q146 243 180 256L155 265Q207 303 303 277Z",
    light,
  )
  paint("M113 50Q195 149 260 163Q295 179 323 245Q254 179 192 158Q131 135 113 50Z", (x, _y, r) =>
    tone(plum, 0.23 + (x - 145) / 480, r),
  )
  paint("M137 115Q204 158 260 182Q200 174 137 115Z", plum[5])
  paint("M113 145Q204 202 252 206Q179 212 113 145Z", plum[1])
  paint("M138 169Q176 204 239 220Q177 212 138 169Z", chest[4])
  paint("M137 219Q197 247 255 238Q195 265 137 219Z", plum[2])
  paint("M298 209Q232 170 209 201L238 205L215 221L258 223L234 244L281 237L265 263Q308 266 329 247Z", (x, y, r) =>
    tone(plum, 0.58 + (y - 234) / 197 + (291 - x) / 317, r),
  )
  paint("M220 205Q287 208 310 250Q261 210 220 205Z", plum[6])
  paint("M176 263Q241 276 293 254Q248 298 176 263Z", plum[2])
}

export function overture() {
  const p = pen(2717)
  for (let i = 0; i < 5; i++) {
    const y = 176 + i * 3,
      a = 31 + i * 23
    p.paint(`M465 ${y}Q586 ${a} 748 ${y + 9}Q586 ${a + 9} 465 ${y + 4}Z`, (x, _y, r) =>
      tone(x < 560 ? red : x > 638 ? blue : iris, 0.47 + i * 0.06, r),
    )
  }
  swallow(p, false)
  swallow(p, true)
  note(p, 497, 94, -15, 0.72, rose)
  note(p, 575, 137, 10, 1.04, [ink, ink, ink, ink], true)
  note(p, 696, 105, 10, 0.92, teal)
  note(p, 373, 87, 8, 0.51, gold)
  note(p, 795, 100, -10, 0.58, blue, true)
  podium(p, 598, 411, 1)
  return p.finish(conductor(p, 590, 326, 1.05, -3, false, 98))
}
