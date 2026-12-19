"use client"

import { useRef, useState, type CSSProperties, type PointerEvent } from "react"
import { ArrowRight, ArrowsClockwise } from "@phosphor-icons/react"
import { Mark } from "../../mark"
import { plugins } from "../product"
import "./patch.css"

const ports = [...plugins, { name: "Any plugin", id: "" }].map((plug,i) => ({
  ...plug, x: i < 3 ? 183 : 457, y: 108 + (i%3) * 128,
}))
type Point = { x: number; y: number }
const source = { x: 320, y: 211 }

function Plug({ x,y }: Point) {
  return <g transform={"translate("+x+" "+y+")"}>
    <circle r="25" cy="3" fill="#642512" />
    <circle r="24" fill="url(#rubber-cap)" />
    <circle r="17" stroke="#ce390d" strokeWidth="2" fill="#ff8a3d" />
    <circle r="11" fill="url(#rubber-cap)" />
  </g>
}

function Cable({ x, y }: Point) {
  const side = x < source.x ? -1 : 1
  const d = "M320 211 C"+(320-14*side)+" 486 "+(x-72*side)+" "+Math.min(520,y+254)+" "+x+" "+y
  return <svg className="patch-cable" viewBox="0 0 640 486" fill="none" aria-hidden>
    <defs>
      <linearGradient id="rubber-cap" x2="0" y2="1">
        <stop stopColor="#ffd391"/><stop offset=".25" stopColor="#ff7d2c"/><stop offset=".7" stopColor="#ff5610"/><stop offset="1" stopColor="#a62508"/>
      </linearGradient>
    </defs>
    <Plug {...source} />
    <Plug x={x} y={y} />
    <g strokeLinecap="round">
      <path d={d} stroke="#841a04" strokeWidth="19" transform="translate(0 2)" />
      <path d={d} stroke="#d83809" strokeWidth="18" />
      <path d={d} stroke="#ff5f12" strokeWidth="15" transform="translate(0 -1)" />
      <path d={d} stroke="#ff7a21" strokeWidth="9" transform="translate(-1 -3)" />
      <path d={d} stroke="#ffad62" strokeWidth="4" transform="translate(-2 -4)" />
    </g>
  </svg>
}

const where = (p: Point) => ({left: p.x/640*100+"%", top: p.y/486*100+"%"}) as CSSProperties
const closest = (p: Point) => ports.findIndex(s => Math.hypot(s.x-p.x, s.y-p.y) < 60)

function Panel({ current, connect }: { current: number; connect: (i:number)=>void }) {
  const panel = useRef<HTMLDivElement>(null)
  const [wire, draw] = useState<Point>()
  const grab = useRef<Point | null>(null)
  const moved = useRef(false)
  function point(e: PointerEvent<HTMLButtonElement>) {
    const rect = panel.current!.getBoundingClientRect()
    return { x: (e.clientX-rect.left)/rect.width*640, y: (e.clientY-rect.top)/rect.height*486 }
  }
  function clear() { grab.current = null; draw(undefined) }
  function jack(i: number) {
    return {
      onPointerDown(e: PointerEvent<HTMLButtonElement>) {
        moved.current = false
        if (!e.isPrimary || e.button !== 0 || (i !== current && i !== -1)) return
        e.currentTarget.setPointerCapture(e.pointerId)
        grab.current = point(e)
      },
      onPointerMove(e: PointerEvent<HTMLButtonElement>) {
        if (!grab.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
        const p = point(e)
        if (Math.hypot(p.x-grab.current.x,p.y-grab.current.y)>8) moved.current = true
        if (moved.current) draw(p)
      },
      onPointerUp(e: PointerEvent<HTMLButtonElement>) {
        if (moved.current && grab.current) {
          const near = closest(point(e))
          if (near !== -1) connect(near)
        }
        clear()
      },
      onPointerCancel: clear, onLostPointerCapture: clear,
      onClick(e: React.MouseEvent) {
        if (!moved.current || e.detail === 0) connect(i === -1 || current === i ? (current+1)%ports.length : i)
        moved.current = false
      },
    }
  }
  return <div className="patch-unit" role="group" aria-label="Choose a harness for Scout" ref={panel}>
    <div className="patch-brand" aria-hidden><Mark h={12} /> Omni</div>
    <div className="patch-vents" aria-hidden />
    {[0,1,2,3].map(i=><span key={i} aria-hidden className="patch-screw" />)}
    <button className="patch-scout" aria-label="Connect Scout to the next harness" style={where(source)} {...jack(-1)}>
      <img src="/prints/scout.webp" width="432" height="432" alt="" /><b>Scout</b>
    </button>
    {ports.map(({id, name, x,y},i)=>
      <button className="patch-port" style={where({x,y})} data-bank={i < 3 ? "left" : "right"}
        key={id} data-target={wire && closest(wire)===i} aria-pressed={i===current} {...jack(i)}>
        <span>{name}</span>
      </button>)}
    <Cable {...(wire ?? ports[current])} />
  </div>
}

export function Patch() {
  const [current, connect] = useState(0)
  const { name, id } = ports[current]
  return <div className="patch-layout">
    <div className="patch-copy">
      <h1>One agent.<br />Any harness.</h1>
      <p className="hero-lede">Your agent can use the tools in Claude Code, Codex or a harness you built. A plugin connects each one to Silicon Omni.</p>
      <div className="patch-action" data-js="">
        <button onClick={() => connect((current+1)%ports.length)}>
          <ArrowsClockwise size={17} aria-hidden />Switch harness
        </button>
        <a className="hero-text-link" href={id ? "/plugins/"+id : "/plugins"}>
          {id ? "View plugin" : "Go to marketplace"} <ArrowRight aria-hidden />
        </a>
      </div>
    </div>
    <figure>
      <Panel current={current} connect={connect} />
      <figcaption aria-live="polite">
        <b key={name} className="hero-arrive">{id ? "Scout uses "+name : "Choose any plugin for Scout"}</b>
        <span data-js="">Drag the cable or tap a socket.</span>
      </figcaption>
    </figure>
  </div>
}
