"use client"

import { useContext, useLayoutEffect } from "react"
import { initial, storyFor } from "../readings/stories"
import { useLength } from "../readings/useLength"
import { Words } from "../readings/Words"
import { Dial, Step, Turner, type LengthControl } from "../readings/Controls"
import { AskAction, AskPlacement } from "./AskAction"
import { FinishDial } from "../finishes/FinishDial"
import { Surface } from "../finishes/Swatches"
import type { DialKind } from "./index"
import "../openings/zoom.css"
import "./study.css"

const story = storyFor("dial")
const { counts } = story
const last = counts.length - 1

function Numerals({ value }: { value: number }) {
  return <div className="dial-number" aria-hidden><span key={value}>{counts[value]}</span> words</div>
}

function Halo({ value }: { value: number }) {
  return <>
    <svg viewBox="0 0 360 360" className="dial-orbits" fill="none" aria-hidden>
      <defs>
        <linearGradient id="spectrum">
          <stop stopColor="#63c6fc" /><stop offset=".46" stopColor="#315aff" /><stop offset=".77" stopColor="#976bfc" /><stop offset="1" stopColor="#ff9775" />
        </linearGradient>
      </defs>
      {[114,122,155,163].map((r, i) => <circle key={r} cx="180" cy="180" r={r} stroke="#9bb5f1"
        strokeDasharray={i % 2 ? "1 5" : "none"} strokeOpacity={i % 2 ? .86 : .3} strokeWidth={i % 2 ? 1.6 : .9} />)}
      <path d="M81 279a140 140 0 1 1 198 0" stroke="#ebeef7" strokeWidth="5" strokeLinecap="round" />
      <path className="dial-trail" d="M81 279a140 140 0 1 1 198 0" pathLength="1" stroke="url(#spectrum)" strokeWidth="5" strokeLinecap="round" strokeDasharray="1" />
      {counts.map((n,i) => <circle key={n} cx="180" cy="40" r="5.7" fill={i <= value ? "#4060f5" : "#b8c2df"}
        stroke="#fff" strokeWidth="3" transform={"rotate(" + (i * 270 / last - 135) + " 180 180)"} />)}
    </svg>
    <div className="halo-arm" aria-hidden><i /></div>
    <Numerals value={value} />
  </>
}

function Sunrise({ value }: { value: number }) {
  return <>
    <svg viewBox="0 0 600 200" aria-hidden fill="none">
      <defs>
        <linearGradient id="day-sky" x1=".5" x2=".5" y2="1">
          <stop stopColor="#f4f9ff" /><stop offset=".68" stopColor="#fbfcff" /><stop offset="1" stopColor="#fff" />
        </linearGradient>
        <linearGradient id="day-stroke">
          <stop stopColor="#f6ad71" /><stop offset=".45" stopColor="#fa825b" /><stop offset="1" stopColor="#647dff" />
        </linearGradient>
      </defs>
      <path d="M30 176A270 146 0 0 1 570 176" fill="url(#day-sky)" stroke="#d9e1f3" strokeWidth="1.5" />
      <path className="dial-trail" d="M30 176A270 146 0 0 1 570 176" pathLength="1" stroke="url(#day-stroke)" strokeDasharray="1" strokeWidth="2.2" />
      {Array.from({ length: last * 8 + 1 }, (_, i) => {
        const t = Math.PI * i / (last * 8)
        const x = 300 - Math.cos(t)*270
        const y = 176 - Math.sin(t)*146
        const major = i % 8 === 0
        const length = major ? 16 : 7
        return <path key={i} d={"M" + x.toFixed(3) + " " + y.toFixed(3) + "l" + (Math.cos(t)*length).toFixed(3) + " " + (Math.sin(t)*length).toFixed(3)}
          stroke={i <= value * 8 ? "#ec8e61" : major ? "#8290af" : "#cad3e3"} strokeWidth={major ? 2.6 : 1.3} />
      })}
      <path d="M5 176H218M382 176H595" stroke="#d1d8e9" />
    </svg>
    <div className="dial-sun" aria-hidden><i /></div>
    <Numerals value={value} />
  </>
}

function Drum({ value }: { value: number }) {
  return <div className="drum-body" aria-hidden>
    <div className="drum-roll">
      {counts.map((n,i) => <div key={n} className="drum-row" data-chosen={value === i} style={{ top: (50 + i*20.5) + "%" }}>
        <i /><span>{n}</span><i /></div>)}
    </div>
    <div className="drum-mark" />
    <div className="drum-mask" />
  </div>
}

function Iris({ value }: { value: number }) {
  return <>
    <svg viewBox="0 0 300 300" className="iris-petals" aria-hidden>
      <defs>
        <linearGradient id="petal-ink" x1="0" x2=".62" y2="1">
          <stop stopColor="#adf5ff" /><stop offset=".36" stopColor="#4b9fff" /><stop offset=".83" stopColor="#464bf4" /><stop offset="1" stopColor="#a297fc" />
        </linearGradient>
      </defs>
      {Array.from({ length: 44 }, (_, i) =>
        <g key={i} transform={"rotate(" + 360 * i / 44 + " 150 150)"}>
          <path d="M150 88C121 68 141 16 148 4Q176 41 150 88Z" fill="url(#petal-ink)" stroke="white" strokeWidth=".9" />
        </g>)}
    </svg>
    <div className="iris-index" aria-hidden><i /></div>
    <Numerals value={value} />
  </>
}

function Instrument({ kind, control }: { kind: DialKind; control: LengthControl }) {
  const surface = useContext(Surface)
  if (kind === "studio") return surface ? <FinishDial finish={surface.finish} control={{
    ...control, change: level => {
      if (level === control.value) return
      surface.report(counts[level])
      control.change(level)
    },
  }} /> : <Dial {...control} />
  const { value } = control
  const mode = kind === "sunrise" ? "arc" : kind === "drum" ? "drum" : "circle"
  return <div className="zoom-control dial-instrument" data-js="">
    <Turner {...control} mode={mode} className="turn-surface">
      {kind === "halo" && <Halo value={value} />}
      {kind === "sunrise" && <Sunrise value={value} />}
      {kind === "drum" && <Drum value={value} />}
      {kind === "iris" && <Iris value={value} />}
      {kind === "pocket" && <div className="dial-cap" aria-hidden><i /></div>}
    </Turner>
    {kind === "pocket" && <Numerals value={value} />}
    <div className="dial-stepper">
      <Step {...control} by={-1} />
      {kind === "drum" && <span aria-hidden>words</span>}
      <Step {...control} by={1} />
    </div>
  </div>
}

export function Study({ kind }: { kind: DialKind }) {
  const length = useLength(initial.dial, counts)
  const { value, change } = length
  // The comparison table can open Studio at any complete sentence.
  useLayoutEffect(() => {
    if (kind !== "studio") return
    const words = Number(new URLSearchParams(location.search).get("words"))
    const level = counts.indexOf(words)
    if (level >= 0) change(level)
  }, [kind])
  const place = useContext(AskPlacement)
  return <div className="zoom-story dial-study" data-dial={kind} data-ask={place} data-level={value} data-length={counts[value]}>
    <div className="dial-column">
      <Instrument kind={kind} control={{ counts, value, change }} />
      {(place === "hub" || place === "under" || place === "beside") && <AskAction />}
    </div>
    <Words ink story={story} length={length}>
      {(place === "text" || place === "message") && <AskAction />}
    </Words>
  </div>
}
