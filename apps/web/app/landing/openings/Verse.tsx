"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowCounterClockwise, Pause, Play } from "@phosphor-icons/react"
import "./verse.css"

const lines = [
  "We gave our agent a name.",
  "Then we asked Scout a question.",
  "It turned into a project.",
  "A new model came along.",
  "We switched with Silicon Omni.",
  "Scout kept our place.",
]
const stars = [[12, 68], [27, 39], [49, 45], [60, 11], [78, 38], [94, 26]]
const seconds = 3

function Constellation({ current, pick, action, toggle }: {
  current: number; pick: (line: number) => void; action: string; toggle: () => void
}) {
  return <div className="constellation" data-js="" role="group" aria-label="Pick a line by its star">
    <svg viewBox="0 0 100 80" preserveAspectRatio="none" fill="none" aria-hidden>
      {stars.slice(1).map(([x,y], i) => <line key={i} x1={stars[i][0]} y1={stars[i][1]} x2={x} y2={y}
        pathLength="1" data-lit={i < current} />)}
    </svg>
    {stars.map(([x,y], i) => <button key={i} style={{ left: x + "%", top: y / .8 + "%" }}
      aria-label={i === current ? action : "Read line " + (i + 1)} aria-pressed={i === current}
      onClick={() => i === current ? toggle() : pick(i)}>
      <span />
    </button>)}
  </div>
}

export function Verse() {
  const [line, select] = useState(0)
  const [playing, play] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const last = line === lines.length - 1
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (last) play(false)
      else select(line + 1)
    }, seconds * 1000)
    return () => window.clearTimeout(timer)
  }, [line, playing, last])
  useEffect(() => {
    const observe = new IntersectionObserver(entries => { if (!entries[0].isIntersecting) play(false) })
    const pause = () => { if (document.hidden) play(false) }
    observe.observe(root.current!)
    document.addEventListener("visibilitychange", pause)
    return () => { observe.disconnect(); document.removeEventListener("visibilitychange", pause) }
  }, [])

  function pick(i: number) {
    play(false)
    select(i)
  }

  const action = playing ? "Pause" : last ? "Read again" : line ? "Continue" : "Play the lines"
  function toggle() {
    if (!playing && last) select(0)
    play(!playing)
  }

  return <div className="verse" ref={root}>
    <div className="verse-sky" aria-hidden>
      <svg viewBox="0 0 1200 660" preserveAspectRatio="none">
        {Array.from({ length: 162 }, (_, i) =>
          <circle key={i} cx={(i * 89.53 ** 2 + i ** 2 * 7.52) % 1200} cy={(i * 141.17 + i ** 2 * 2.05) % 649}
            r={(i % 6) / 6 + .33} opacity={(i % 5) * .105 + .19} />)}
      </svg>
    </div>
    <div className="verse-inner">
      <div className="verse-lines" role="group" aria-label="Why we built Omni">
        {lines.map((text,i) =>
          <button key={i} aria-pressed={line === i} onClick={() => pick(i)}>{text}</button>)}
      </div>
      <Constellation current={line} pick={pick} action={action} toggle={toggle} />
      <div className="verse-buttons" data-js="">
        <button type="button" onClick={toggle}>
          {playing ? <Pause weight="fill" aria-hidden /> : last ? <ArrowCounterClockwise aria-hidden /> : <Play weight="fill" aria-hidden />}
          {action}
        </button>
        <span aria-hidden>{String(line + 1).padStart(2, "0")} / 06</span>
      </div>
    </div>
  </div>
}
