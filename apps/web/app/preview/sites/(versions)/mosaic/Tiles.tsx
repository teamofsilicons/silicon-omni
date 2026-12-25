"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { useMotion } from "@/app/landing/Edition"

const accounts = [["Claude Max", "Opus"], ["Claude Pro", "Opus"], ["ChatGPT Pro", "Astra"]] as const
const news = [
  "Claude Max has reset. It takes the next turn.",
  "Claude Max is at its limit. Claude Pro runs the same model.",
  "Both Claude plans are at their limit. Astra is next on your list.",
]

export function Meters() {
  const root = useRef<HTMLDivElement>(null)
  const [{ at, left }, set] = useState({ at: 0, left: [62, 100, 100] })
  const animate = useMotion()
  // Moving on also refills the account after next, so there is always somewhere to go.
  const spend = (amount: number) => set(({ at, left }) => {
    const rest = left[at] - amount
    if (rest > 0) return { at, left: left.map((value, i) => i === at ? rest : value) }
    const next = (at + 1) % 3
    return { at: next, left: left.map((value, i) => i === at ? 0 : i === (at + 2) % 3 || i === next ? 100 : value) }
  })
  useEffect(() => {
    if (!animate) return
    let timer = 0
    const seen = new IntersectionObserver(([entry]) => {
      clearInterval(timer)
      if (entry.isIntersecting) timer = window.setInterval(() => spend(5), 700)
    }, { threshold: .4 })
    seen.observe(root.current!)
    return () => { seen.disconnect(); clearInterval(timer) }
  }, [animate])
  return <div ref={root} className="meters">
    <ul>{accounts.map(([name, model], i) => <li key={name} data-on={at === i || undefined}>
      <span className="meter"><i style={{ height: left[i] + "%" }} /></span>
      <strong>{name}</strong><span>{left[i] === 0 ? "At its limit" : at === i ? "Running " + model : "Ready"}</span>
    </li>)}</ul>
    <p><span>{news[at]}</span> <button type="button" onClick={() => spend(100)}>Use it up</button></p>
  </div>
}

const lines = [["You", "Draft the release notes."], ["Opus", "Done. Three sections, newest first."], ["You", "Now check the code samples."]] as const
const models = [["Opus", "claude"], ["Astra", "chatgpt"], ["Neon", "gemini"]] as const

export function Swap() {
  const [model, setModel] = useState(1)
  return <div className="swap">
    <ol>
      {lines.map(([who, text]) => <li key={text}><b>{who}</b>{text}</li>)}
      <li aria-live="polite"><b className="now">{models[model][0]}</b>Two samples need a new import. I read the notes above.</li>
    </ol>
    <div role="group" aria-label="Choose who answers the next turn">
      {models.map(([name, logo], i) => <button key={name} type="button" aria-pressed={model === i} onClick={() => setModel(i)}>
        <img src={"/landing/" + logo + ".svg"} alt="" width="18" height="18" />{name}
      </button>)}
    </div>
  </div>
}

const names: Record<string, string[]> = { claude: ["opus", "sonnet", "haiku", "fable"], gpt: ["astra", "terra", "sol", "luna"], gemini: ["neon", "hydrogen"] }
const families = Object.keys(names), efforts = ["low", "medium", "high", "max"]
const after = (list: string[], value: string) => list[(list.indexOf(value) + 1) % list.length]

export function Address() {
  const [family, setFamily] = useState("claude")
  const [name, setName] = useState("opus")
  const [effort, setEffort] = useState("high")
  return <div className="address">
    <button type="button" onClick={() => { const next = after(families, family); setFamily(next); setName(names[next][0]) }}><b>{family}</b><small>family</small></button><i>/</i>
    <button type="button" onClick={() => setName(after(names[family], name))}><b>{name}</b><small>name</small></button><i>/</i>
    <span><b>latest</b><small>version</small></span><i>/</i>
    <button type="button" onClick={() => setEffort(after(efforts, effort))}><b>{effort}</b><small>effort</small></button>
  </div>
}

export function Turns() {
  const [sessions, setSessions] = useState(5)
  const first = Math.max(0, sessions - 16)
  return <>
    <div className="turns" aria-hidden>
      {[0, 1].map(side => <span key={side}>
        {Array.from({ length: sessions }, (_, i) => i).filter(i => i >= first && i % 2 === side).map(i => <i key={i} />)}
      </span>)}
    </div>
    <button type="button" onClick={() => setSessions(sessions + 1)}>New session</button>
    <p className="mosaic-hidden" aria-live="polite">Session {sessions} runs on account {sessions % 2 ? "A" : "B"}.</p>
  </>
}

export function Fork() {
  const [split, setSplit] = useState(false)
  return <>
    <svg viewBox="0 0 120 60" data-split={split || undefined} aria-hidden>
      <path d="M6 30H52" /><path d="M52 30H60L80 10H114" /><path className="branch" pathLength="1" d="M52 30H60L80 50H114" />
      <circle cx="52" cy="30" r="6" />
    </svg>
    <button type="button" aria-pressed={split} onClick={() => setSplit(!split)}>{split ? "Join up" : "Fork"}</button>
  </>
}

export function Tiers() {
  const [order, setOrder] = useState(["20x", "10x", "team", "1x", "local", "api"])
  return <ol className="tiers">{order.map((tier, i) => <li key={tier}>
    <button type="button" aria-label={i ? `Put ${tier} first` : `${tier} is first`} onClick={() => setOrder([tier, ...order.filter(other => other !== tier)])}>{tier}</button>
  </li>)}</ol>
}

export function Device() {
  const [approved, setApproved] = useState(false)
  return <div className="device">
    <output data-done={approved || undefined}>{approved ? "Signed in" : "FKQX-2841"}</output>
    <button type="button" onClick={() => setApproved(!approved)}>{approved ? "Start over" : "Approve"}</button>
  </div>
}

export function Private() {
  const [on, setOn] = useState(true)
  return <div className="private">
    <button type="button" role="switch" aria-checked={on} onClick={() => setOn(!on)}><i />Private plugin</button>
    <code>{"omni publish ./team-tool\n  --org my-team" + (on ? " --private" : "")}</code>
  </div>
}

export function Hopper({ children }: { children: ReactNode }) {
  const [right, setRight] = useState(false)
  const flying = useRef(false)
  const animate = useMotion()
  // A hop always finishes; clicks in the air are ignored.
  return <button type="button" className="hopper" data-right={right || undefined} aria-label="Make the bird hop"
    onClick={() => { if (flying.current) return; flying.current = animate; setRight(!right) }}
    onAnimationEnd={() => { flying.current = false }}><span key={String(right)}>{children}</span></button>
}
