"use client"

import { useEffect, useRef, useState, type CSSProperties } from "react"
import { Play, Pause, ArrowClockwise } from "@phosphor-icons/react"
import { useMotion } from "../Edition"
import "./signal.css"

const events = [
  { label: "Request", text: "Find an hour when we’re all free.", tokens: 84 },
  { label: "Thinking summary", text: "I’ll compare everyone’s working hours.", tokens: 153 },
  { label: "Tool call", text: "Read availability from three calendars.", tokens: 429 },
  { label: "Thinking summary", text: "Thursday works in all three time zones.", tokens: 586 },
  { label: "Reply", text: "We’re all free on Thursday at 10 am.", tokens: 668 },
]
const end = 16
const at = (time: number) => events[Math.floor(time/4)]
const stamp = (time: number) => "00:"+String(time).padStart(2,"0")

// A strip of points for each row in depth. Motion changes the phase, seeking changes
// the envelope. Only draw frames while this hero is in view.
function Spectrum({ time }: { time: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const motion = useMotion()
  const scrub = useRef(time)
  const paint = useRef<() => void>(()=>{})
  useEffect(()=>{ scrub.current = time; paint.current() }, [time])

  useEffect(()=>{
    const node = canvas.current!
    const ctx = node.getContext("2d")
    if (!ctx) return
    let width=0, height=0, start=0, frame=0, last=0
    let visible=false
    let ink: CanvasGradient
    const draw = (tick = last) => {
      const t = (tick-start) * .00036 + scrub.current * .175
      ctx.clearRect(0,0,width,height)
      ctx.fillStyle=ink
      const rows = Math.min(76, Math.floor(height / 4))
      const columns = Math.min(328, Math.ceil(width / 4))
      const weight = Math.min(2.85, width / columns * .5)
      for (let row=0;row<rows;row++) {
        const z=row/rows
        const side=1+z*.26
        const y0 = .43 + z*.4
        const amp = .175 + Math.sin(z*Math.PI)*.17
        const phi = z*6.28-t
        const d = weight * (.53+z*.6)
        ctx.globalAlpha=.32+.62*Math.sin(Math.PI*(z+.03))
        for (let i=0;i<=columns;i++) {
          const u=(i/columns-.5)*side+.5
          if (u<0 || u>1) continue
          const a = 11*u+phi
          const ripple = .46*Math.sin(a+z)+.27*Math.cos(1.9*a-t+z*5)+.19*Math.sin(28*u-t-z*5)
          const peak = .54*Math.sin(15*u-t*.53+z*3.4) * Math.cos(8*u+z*3.4+t*.45)
          const y = y0 + (peak+ripple)*amp
          ctx.fillRect(width*u,height*y,d,d)
        }
      }
      ctx.globalAlpha=1
    }
    const size = () => {
      width=node.clientWidth; height=node.clientHeight
      const dpr=Math.min(window.devicePixelRatio,2)
      node.width=Math.round(width*dpr); node.height=Math.round(height*dpr)
      ctx.setTransform(dpr,0,0,dpr,0,0)
      ink=ctx.createLinearGradient(0,0,width,height*.35)
      ;["#479bfe","#6e6fff","#c890ff","#ff917c","#ffc875","#fb84ae","#7563ff","#45d4fc"].forEach((color,i)=>ink.addColorStop(i/7,color))
      draw()
    }
    function animate(t: number) {
      if (!start) start=t
      if (t-last>44) { last=t; draw() }
      frame=requestAnimationFrame(animate)
    }
    function sync() {
      cancelAnimationFrame(frame)
      if (visible && !document.hidden && motion) frame=requestAnimationFrame(animate)
    }
    const resize = new ResizeObserver(size)
    const observer = new IntersectionObserver(([entry])=>{ visible=entry.isIntersecting; sync() })
    paint.current=draw
    size()
    resize.observe(node)
    observer.observe(node)
    document.addEventListener("visibilitychange",sync)
    return ()=> {
      resize.disconnect(); observer.disconnect(); cancelAnimationFrame(frame)
      document.removeEventListener("visibilitychange",sync)
    }
  }, [motion])
  return <canvas ref={canvas} aria-hidden />
}

export function Signal() {
  const [time, set] = useState(4)
  const [play, run] = useState(false)
  const done = time===end
  useEffect(()=>{
    if (!play) return
    if (done) { run(false); return }
    const timer=window.setTimeout(()=>set(t=>Math.min(end,t+1)),800)
    return ()=>window.clearTimeout(timer)
  }, [play,time,done])
  const event = at(time)
  return <div className="signal-player">
    <div className="signal-title">
      <h1>Follow the work.</h1>
      <p className="hero-lede">See your agent’s usage, tool calls and any thinking summaries its harness shares. Silicon Omni brings them together in one dashboard.</p>
    </div>
    <div className="signal-reel" style={{ "--seek":time/end*100+"%" } as CSSProperties}>
      <Spectrum time={time} />
      <div className="signal-head" aria-hidden />
      <input data-js="" type="range" aria-label="Explore Scout’s example session" value={time} min="0" max={end}
        aria-valuetext={stamp(time)+" · "+event.label+" · "+event.text+" "+event.tokens+" tokens"}
        onChange={e=>{run(false); set(e.currentTarget.valueAsNumber)}} />
    </div>
    <div className="signal-marks" data-js="">
      {events.map(({label},i)=>
        <button key={i} onClick={()=>{run(false);set(i*4)}} aria-pressed={i===Math.floor(time/4)} aria-label={label+" at "+stamp(i*4)}>{stamp(i*4)}</button>)}
    </div>
    <div className="signal-event">
      <button className="signal-play" onClick={()=>{ if(done) set(0); run(!play) }} data-js=""
        aria-label={(done ? "Replay" : play ? "Pause" : "Play")+" example session"}>
        {done ? <ArrowClockwise weight="bold" aria-hidden /> : play ? <Pause weight="fill" aria-hidden /> : <Play weight="fill" aria-hidden />}
      </button>
      <div role="status" aria-atomic="true">
        <span>{event.label}</span><p key={event.text} className="hero-arrive">{event.text}</p>
      </div>
      <div className="signal-usage">
        <span>Scout · Sample session</span><b>{event.tokens} tokens</b>
      </div>
    </div>
  </div>
}
