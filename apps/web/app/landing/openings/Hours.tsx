"use client"

import React, { useRef, useState, type CSSProperties } from "react"
import "./hours.css"

const day = [
  { time: "07:14", part: "Morning", sky: "#ffdc99", ink: "#e68e2f",
    title: "Can we see Saturn tonight?",
    text: "Over breakfast, we ask our agent, Scout, to build a map of the sky above our house. Silicon Omni starts the session with the model we chose." },
  { time: "12:08", part: "Noon", sky: "#b3e6ff", ink: "#287ee6",
    title: "Our account hits its limit.",
    text: "Scout has drawn the stars. Omni finds another account we’ve connected that can run the same model. Scout carries on with the planets." },
  { time: "17:32", part: "Evening", sky: "#ffbbb1", ink: "#dc4f37",
    title: "We’d like a second opinion.",
    text: "We switch models to check the calculations. Omni brings the relevant history along, so Scout can check the map we’ve spent the day making." },
  { time: "21:16", part: "Night", sky: "#c2bbff", ink: "#4c47ca",
    title: "There it is, just above the roof.",
    text: "Two accounts, two models, one conversation with Scout. We built Silicon Omni so the work can carry on as the tools behind our agents change." },
]

const marks = Array.from({ length: 73 }, (_, i) => {
  const t = i / 72
  const a = Math.atan((2 * t - 1) * .778)
  const height = i % 24 === 0 ? 22 : i % 6 === 0 ? 14 : 6
  const x = 40 + 720 * t
  const y = 192 - 560 * t * (1 - t)
  return <line key={i} x1={x} y1={y} x2={x + height * Math.sin(a)} y2={y - height * Math.cos(a)} strokeWidth={i % 6 ? 1.2 : 2} />
})

export function Hours() {
  const [moment, choose] = useState(0)
  const light = useRef<HTMLDivElement>(null)
  const pressed = useRef(false)
  const current = day[moment]
  const t = moment / (day.length - 1)
  const position = { "--sun-x": (5 + 90 * t) + "%", "--sun-y": (192 - 560 * t * (1 - t)) / 2.14 + "%",
    "--hue": current.ink, "--sunrise": current.sky } as CSSProperties
  return <div className="hours" data-hour={moment} style={position}>
    <div className="hours-dial">
      <svg viewBox="0 0 800 214" aria-hidden className="hours-ticks" strokeLinecap="round" fill="none">
        <path d="M40 192Q400 -88 760 192" strokeWidth="1.4" />
        {marks}
      </svg>
      <div className="daylight" ref={light} aria-hidden><i /></div>
      <div className="dial-time" aria-hidden>
        <span>A day with Scout</span>
        <time dateTime={current.time} key={moment}>{current.time}</time>
      </div>
      <input data-js="" type="range" min="0" max="3" step="1" value={moment} aria-label="Time of day with Scout"
        aria-valuetext={current.part + ", " + current.time}
        onPointerDown={e => {
          // A tap on the sun advances one stop. Dragging still uses the native range.
          const box = light.current!.getBoundingClientRect()
          pressed.current = e.button === 0 && e.isPrimary && e.clientX >= box.left && e.clientX <= box.right &&
            e.clientY >= box.top && e.clientY <= box.bottom
        }}
        onPointerCancel={() => { pressed.current = false }}
        onChange={e => { pressed.current = false; choose(e.currentTarget.valueAsNumber) }}
        onPointerUp={() => {
          if (pressed.current) choose((moment + 1) % day.length)
          pressed.current = false
        }} />
    </div>
    <div className="parts" data-js="" role="group" aria-label="Choose a time">
      {day.map(({part}, i) => <button key={part} aria-pressed={moment === i} onClick={() => choose(i)}>{part}</button>)}
    </div>
    <div className="hours-copy" aria-live="polite" aria-atomic="true">
      <div className="show-copy" key={moment}>
        <h2>{current.title}</h2>
        <p>{current.text}</p>
      </div>
    </div>
    <noscript>{day.slice(1).map(entry => <p key={entry.time}>{entry.time} — {entry.text}</p>)}</noscript>
  </div>
}
