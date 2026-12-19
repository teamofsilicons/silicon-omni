"use client"

import { ArrowUpRight, SpeakerHigh, SpeakerX } from "@phosphor-icons/react"
import { useEffect, useRef, useState, type CSSProperties } from "react"
import { plugins } from "../product"
import { useMotion } from "../Edition"
import { strokeScore } from "./lines"

const colors = ["#ef5925", "#00a7a7", "#3460f0", "#813ef2", "#dd4078"]
const notes = [261.63, 293.66, 329.63, 392, 440]

function Threads({ voice }: { voice: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const goal = useRef(voice)
  const move = useMotion()
  useEffect(() => { goal.current = voice }, [voice])
  useEffect(() => {
    const surface = canvas.current!
    const ctx = surface.getContext("2d")
    if (!ctx) return
    let chosen = goal.current
    let frame = 0
    let last = 0
    let elapsed = 0
    let visible = true
    const paint = (now: number) => {
      if (!visible) return
      frame = requestAnimationFrame(paint)
      if (now - last < 1000 / 32) return
      const dt = Math.min(.05, (now - last) / 1000)
      elapsed += dt
      last = now
      chosen += (goal.current - chosen) * (1 - Math.exp(-dt * 6))
      strokeScore(ctx, elapsed, chosen)
    }
    const resize = () => {
      const dpi = Math.min(2, devicePixelRatio)
      surface.width = Math.min(3250, Math.round(dpi * surface.clientWidth))
      surface.height = Math.round(dpi * surface.clientHeight)
      strokeScore(ctx, elapsed, move ? chosen : goal.current)
    }
    const sizes = new ResizeObserver(resize)
    sizes.observe(surface)
    const observe = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      cancelAnimationFrame(frame)
      if (visible && move) frame = requestAnimationFrame(paint)
    })
    observe.observe(surface)
    resize()
    return () => {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      observe.disconnect()
    }
  }, [move])
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d")
    if (!move && ctx) strokeScore(ctx, 0, voice)
  }, [move, voice])
  return <canvas className="threads" ref={canvas} aria-hidden />
}

export function Orchestra() {
  const [voice, setVoice] = useState(0)
  const [sound, setSound] = useState(false)
  const [canPlay, setCanPlay] = useState(false)
  const audio = useRef<AudioContext | null>(null)
  useEffect(() => {
    setCanPlay(Boolean(window.AudioContext))
    return () => { audio.current?.close() }
  }, [])
  function play(index: number) {
    const ctx = audio.current ??= new AudioContext()
    if (ctx.state === "suspended") void ctx.resume()
    const now = ctx.currentTime
    for (const harmonic of [1, 2, 3]) {
      const note = ctx.createOscillator()
      note.frequency.value = notes[index] * harmonic
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(.0001, now)
      gain.gain.linearRampToValueAtTime(.078 / (harmonic * harmonic), now + .023)
      gain.gain.exponentialRampToValueAtTime(.0001, now + 1.3 / Math.sqrt(harmonic))
      note.connect(gain).connect(ctx.destination)
      note.start()
      note.stop(now + 1.35)
    }
  }
  return <section className="orchestra">
    <div className="score-copy">
      <h1>Keep your agent <br /><span className="accent">in motion.</span></h1>
      <div>
        <p className="intro">Omni shares work across your accounts. When one hits a limit, your agent can keep going with the next model you’ve chosen.</p>
        <a className="read-on" href={"/plugins/" + plugins[voice].id} aria-live="polite">Explore {plugins[voice].name} <ArrowUpRight size={16} aria-hidden /></a>
      </div>
    </div>
    <div className="score-art"><Threads voice={voice} /></div>
    <div className="conductor">
      <div role="group" aria-label="Choose a harness for your agent">
        {plugins.map(({ name, id }, i) =>
          <button key={id} type="button" aria-pressed={voice === i} onClick={() => { setVoice(i); if (sound) play(i) }}
            style={{ "--voice": colors[i] } as CSSProperties}>
            <span aria-hidden>{[1,2,3,4,5,6,7].map(k => <i key={k} style={{ height: 4 + Math.round(15 * Math.abs(Math.sin((i + 1.4) * k))) + "px" }} />)}</span>
            {name}
          </button>)}
        <a href="/plugins">Any plugin <ArrowUpRight aria-hidden size={14} /></a>
      </div>
      {canPlay && <button aria-pressed={sound} aria-label="Play a note on harness selection" className="score-speaker" title={sound ? "Mute notes" : "Play a note on harness selection"}
        onClick={() => { if (!sound) play(voice); setSound(!sound) }}>
        {sound ? <SpeakerHigh size={19} aria-hidden /> : <SpeakerX size={19} aria-hidden />}
      </button>}
    </div>
  </section>
}
