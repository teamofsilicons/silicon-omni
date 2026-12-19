"use client"

import { useEffect, useState, type CSSProperties } from "react"
import { ArrowCounterClockwise, FastForward, Pause, Play } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import "./express.css"

const journey = [
  ["Claude · Work", "Scout starts on the work account."],
  ["Claude · Studio", "Omni finds another account for Claude."],
  ["GPT · Personal", "Omni tries the fallback model we chose."],
  ["Out of accounts", "Scout pauses until an account is available."],
]

function Railway({ stopped }: { stopped: boolean }) {
  return <div className="rail-scene" aria-hidden data-halt={stopped}>
    <div className="rail-moon" />
    <div className="rail-train">
      <div className="rail-smoke">{Array.from({length:12}, (_,i)=>
        <i key={i} style={{ animationDelay: -i*.23 + "s", "--wind": (i%3)*-34+"%" } as CSSProperties} />
      )}</div>
      <div className="rail-light" />
      <img src="/heroes/art/express.webp" width={1888} height={177} alt="" />
    </div>
    <svg className="rail-bridge" width="100%" height="100%" fill="#050f22">
      <defs>
        <pattern id="rail-trestle" width="220" height="300" patternUnits="userSpaceOnUse">
          <path d="M0 0H220V3H0ZM0 16H220V21H0ZM0 20H181Q18 42 18 200V300H0ZM220 20H39Q202 42 202 200V300H220Z"/>
          <path d="M0 16H220M0 4H220" fill="none" stroke="#33446a" strokeWidth="2"/>
          <path d="M0 9H220" stroke="#050f22" strokeWidth="14" strokeDasharray="3 10" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#rail-trestle)"/>
    </svg>
  </div>
}

export function Express() {
  const [step, setStep] = useState(0)
  const [playing, play] = useState(false)
  const done = step === journey.length-1
  useEffect(() => {
    if (!playing) return
    if (done) { play(false); return }
    const id = window.setTimeout(() => setStep(s => s+1), 3400)
    return () => window.clearTimeout(id)
  }, [step, playing, done])
  return <div className="rail-pass">
    <Railway stopped={done} />
    <div className="rail-copy">
      <h1>A limit doesn’t have<br />to stop your agent.</h1>
      <p className="hero-lede">When an account runs out, Silicon Omni can try another one or a fallback model you’ve chosen. Your agent stays in the same session.</p>
      <div className="rail-control" data-js="">
        <Button variant="secondary" onClick={() => { play(false); setStep(done ? 0 : step+1) }}>
          {done ? <ArrowCounterClockwise aria-hidden /> : <FastForward weight="fill" aria-hidden />}
          {done ? "Reset example" : step === 0 ? "Simulate a limit" : "Hit another limit"}
        </Button>
        <button className="rail-play" aria-label={playing ? "Pause example" : "Play example"} title={playing ? "Pause example" : "Play example"}
          onClick={()=>{ if(done) setStep(0); play(!playing) }}>
          {playing ? <Pause weight="fill" aria-hidden /> : <Play weight="fill" aria-hidden />}
        </button>
      </div>
      <div className="rail-status" aria-live="polite" aria-atomic="true" data-out={done}>
        <span className="hero-arrive" key={step}><b>{journey[step][0]}</b> {journey[step][1]}</span>
      </div>
    </div>
  </div>
}
