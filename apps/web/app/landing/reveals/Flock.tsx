"use client"

import { useState, type CSSProperties } from "react"
import { models, Title } from "./shared"
import "./flock.css"

// Folded facets of the same hummingbird, in back-to-front order.
const facets = [
  [4, "372,332 249,17 402,188"], [2, "249,17 286,178 372,332"],
  [6, "286,178 311,292 372,332"], [1, "372,332 402,188 435,319"],
  [3, "332,384 59,587 248,483"], [5, "332,384 249,483 183,574"],
  [1, "262,438 44,488 147,498"], [6, "249,442 189,515 210,498"],
  [1, "247,462 282,368 369,317"], [6, "247,462 369,317 346,421"],
  [4, "247,462 346,421 313,459"], [3, "313,459 346,421 408,397"],
  [2, "366,303 345,422 423,316"], [0, "346,421 423,316 409,398"],
  [1, "383,302 441,228 425,325"], [2, "441,228 496,217 459,275 423,325"],
  [0, "496,217 542,233 468,256 459,275"], [5, "542,233 675,199 531,249"],
  [5, "533,248 460,280 470,255"], [3, "460,277 544,233 531,248"],
  [7, "423,316 459,275 468,311 409,398"], [8, "409,398 468,311 454,359"],
  [8, "459,275 531,248 468,311"], [9, "468,311 531,248 482,291"],
  [4, "365,348 234,197 38,72"], [0, "38,72 234,197 151,185"],
  [1, "38,72 151,185 186,244"], [2, "365,348 151,185 186,244"],
  [3, "365,348 186,244 198,292"], [6, "186,244 98,185 198,292"],
  [5, "365,348 198,292 238,334"], [4, "238,334 283,370 365,348"],
  [1, "279,115 299,183 324,221"], [6, "335,182 376,253 392,305"],
] as const

const inks = [
  ["#ffe8a7","#ffb52e","#ff7613","#fc401c","#fb8c29","#301c48","#b22f4c","#3653dd","#00aab2","#2bf4ca"],
  ["#80ecfa","#2baffc","#1767fd","#283be4","#4774ff","#161348","#5122bf","#fe3512","#ff8423","#ffce3a"],
  ["#caffcd","#73d79d","#07bc90","#008588","#1ca885","#053f49","#07656a","#e32568","#ff774c","#ffc063"],
]

// Each little silhouette travels away from its own point on the wing.
function flight(i: number): CSSProperties {
  const angle = i*2.4
  return { "--dx": Math.round(Math.cos(angle)*350)+"px", "--dy": Math.round(Math.sin(angle)*260)+"px",
    "--spin": Math.round(Math.cos(i*3.7)*175)+"deg", "--lag": (i%6)*36+"ms" } as CSSProperties
}

function birds() {
  let seed = 311
  const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const groups = Array<string>(16).fill("")
  for (let i=0;i<220;i++) {
    const u = rand()
    const x = Math.round(298 - 300*u + 106*(rand()-.5))
    const y = Math.round(351 + (rand()-.5)*(85+540*u)*(i%3 ? .75 : 1))
    const r = Math.floor((5+17*rand()) * (.63+u*.55))
    groups[i%groups.length] += "M"+x+" "+y+"l-"+r+" -"+Math.round(r*.66)+" "+Math.round(r*.6)+" "+r+" -"+r+" -"+Math.round(r*.27)+" "+r+" "+Math.round(r*.63)+"Z"
  }
  return groups
}
const smallBirds = birds()

export function Flock() {
  const [active, set] = useState(1)
  const palette = inks[active]
  return <div className="rv-spread flock-layout">
    <div className="rv-copy">
      <Title />
      <p className="hero-lede">You choose the models that power Scout. Silicon Omni keeps your conversation together as you switch.</p>
      <div role="group" aria-label="Power Scout with" className="flock-inks">
        {models.map(({name,ink},i) => <button key={name} onClick={() => set(i)} aria-pressed={active === i}>
          <i style={{background:ink}} />{name}
        </button>)}
      </div>
    </div>
    <button className="flock-art" aria-label={"Regroup with "+models[(active+1)%3].name} onClick={() => set((active+1)%3)}>
      <svg viewBox="0 0 690 610" aria-hidden>
        <g key={active}>
          {smallBirds.map((d,i) => <path key={i} d={d} fill={palette[i%10]} style={flight(i+2)} />)}
          {facets.map(([color,points],i) => <polygon key={points} points={points} fill={palette[color]} style={flight(i)} />)}
          <g style={flight(16)}><circle cx="484" cy="241" r="9.5" fill="#171935"/><circle cx="487" cy="238" r="3.3" fill="white"/></g>
        </g>
      </svg>
    </button>
  </div>
}
