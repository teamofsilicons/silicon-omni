"use client"

import { useId } from "react"
import { Turner, Step, type LengthControl } from "../readings/Controls"
import type { Finish } from "./index"
import "./faces.css"

// Each finish shares the same physical throw. The scale stays on the desk,
// the index follows the pointer and the counter faces the reader.
function Scale({ finish, last, value }: { finish: Finish; last: number; value: number }) {
  const ticks = { alloy: 8, ceramic: 4, glass: 8, matrix: 6, print: 4 }[finish]
  return <svg className="finish-scale" viewBox="0 0 400 400" fill="none">
    {Array.from({ length: ticks * last + 1 }, (_, i) => {
      const major = i % ticks === 0
      return <g key={i} transform={"rotate(" + (270*i/(ticks*last)-135).toFixed(3) + " 200 200)"}
        data-lit={i <= value*ticks} data-major={major} data-current={i === value*ticks}>
        {finish === "matrix" ? <>
          <circle cx="200" cy="21" r="4.2" />
          {major && <circle cx="200" cy="7" r="2.6" />}
        </> : finish === "ceramic" && !major ? <circle cx="200" cy="13" r="2.8" />
          : <path d={major ? "M200 3V32" : "M200 9V22"} />}
      </g>
    })}
  </svg>
}

// LED numerals have an actual five by seven matrix, including the unlit dots.
const glyphs = [
  [14,17,19,21,25,17,14], [4,12,4,4,4,4,14], [14,17,1,2,4,8,31],
  [30,1,1,14,1,1,30], [2,6,10,18,31,2,2], [31,16,16,30,1,1,30],
  [14,16,16,30,17,17,14], [31,1,2,4,8,8,8], [14,17,17,14,17,17,14], [14,17,17,15,1,1,14],
]
function Matrix({ count }: { count: number }) {
  return <svg viewBox="0 0 12 7" className="led">
    {String(count).split("").map((digit, pos) => glyphs[Number(digit)].map((row, y) =>
      <g key={pos+"-"+y}>
        {[0,1,2,3,4].map(x => <circle key={x} cx={pos*7+x+.5} cy={y+.5} r=".39"
          fill={row & (16 >> x) ? "#d6faff" : "#364153"} />)}
      </g>))}
  </svg>
}

// Turn the sculpted grip under a fixed light, without rotating its shadow.
function Ceramic() {
  const id = useId()
  const lobes = 12
  const profile = Array.from({length: 240}, (_, i) => {
    const t = Math.PI * 2 * i / 240
    const radius = 149 + 5.7 * Math.cos(t * lobes)
    return (i ? "L" : "M") + (160+radius*Math.sin(t)).toFixed(2) + " " + (160-radius*Math.cos(t)).toFixed(2)
  }).join("") + "Z"
  return <svg viewBox="0 0 320 320" className="pottery">
    <defs>
      <linearGradient id={id} x1=".22" x2=".55" y2="1">
        <stop stopColor="#fffef9"/><stop offset=".46" stopColor="#e9e6df"/><stop offset=".94" stopColor="#c0bcb4"/><stop offset="1" stopColor="#dbd6cc"/>
      </linearGradient>
      <linearGradient id={id+"-edge"} x2=".45" y2="1">
        <stop stopColor="#d2cec5"/><stop offset=".3" stopColor="#fff"/><stop offset="1" stopColor="#bab5ae"/>
      </linearGradient>
    </defs>
    <g className="rotor">
      <path d={profile} fill={"url(#"+id+")"} stroke={"url(#"+id+"-edge)"} strokeWidth="1.3"/>
      {Array.from({length:lobes},(_,i)=>
        <g key={i} transform={"rotate("+(i*360/lobes+15)+" 160 160)"}>
          <path d="M137 11 Q159 23 183 11 L172 45 H144Z" fill="#776e6015"/>
          <path d="M161 19Q166 18 175 14L171 48H158Z" fill="#fff8"/>
        </g>)}
    </g>
  </svg>
}

export function FinishDial({ finish, control, sample = false }: {
  finish: Finish; control: LengthControl; sample?: boolean
}) {
  const { counts, value } = control
  const count = counts[value]
  return <div className="zoom-control zoom-dial" data-js="">
    <Turner {...control} className="zoom-wheel" label={sample ? finish + " word count" : undefined}>
      <div key={finish} className="finish" data-finish={finish} aria-hidden>
        <Scale finish={finish} last={counts.length-1} value={value} />
        <div className="hardware">
          {finish === "ceramic" && <Ceramic />}
          <div className="bezel" />
          <div className="cap" />
          <div className="rotor indicator" />
          <div className="counter">
            {finish === "matrix" ? <Matrix count={count} /> : <b key={count}>{count}</b>}
            <span>words</span>
          </div>
        </div>
      </div>
    </Turner>
    {!sample && <div className="zoom-turn">
      <Step {...control} by={-1} /><Step {...control} by={1} />
    </div>}
  </div>
}
