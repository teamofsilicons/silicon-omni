"use client"

import { useRef, useState, type PointerEvent } from "react"
import { ArrowRight, ArrowCounterClockwise, CaretLeft, CaretRight, CheckCircle } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Mark } from "../../mark"
import "./wallet.css"

const accounts = [
  { person:"Mira", provider:"Claude", plugin:"Claude Code", stock:2 },
  { person:"Alex", provider:"ChatGPT", plugin:"Codex", stock:1 },
  { person:"Sam", provider:"Google", plugin:"Antigravity", stock:0 },
]
const wrap = (n: number) => (n+accounts.length)%accounts.length

export function Wallet() {
  const [index, pick] = useState(0)
  const [step, set] = useState(0)
  const { provider, person, plugin } = accounts[index]
  const start = useRef<number | null>(null)
  const swiped = useRef(false)

  function choose(i: number) { set(0); pick(wrap(i)) }
  function swipe(e: PointerEvent<HTMLDivElement>) {
    if (start.current === null || !e.isPrimary) return
    const dx=e.clientX-start.current
    if (Math.abs(dx) > 38) {
      swiped.current = true
      choose(index + (dx>0 ? -1 : 1))
    }
    start.current = null
  }
  const action = step===0 ? "Try sign-in" : step===1 ? "Approve example" : "Reset example"

  return <div className="passbook">
    <h1>Your app. <em>Their subscription.</em></h1>
    <p className="hero-lede">Let people power the agent in your app with an account they already use. Silicon Omni handles sign-in through a supported plugin.</p>
    <div className="passbook-deck" role="group" aria-label="Sample accounts" data-state={step}
      onPointerDown={e=>{
        if (!e.isPrimary || e.button!==0) return
        start.current=e.clientX
        swiped.current=false
      }} onPointerUp={swipe} onPointerCancel={()=>{ start.current=null }}>
      {accounts.map(({ provider, person, plugin, stock },i)=>{
        const side=i===index ? "front" : wrap(i-index)===1 ? "right" : "left"
        return <button key={provider} className="membership" aria-pressed={index===i}
          aria-label={provider+" Member "+person+(step===2 && i===index ? " Connected" : "")+" via "+plugin+(index===i?", "+action:"")}
          data-side={side} data-stock={stock}
          onClick={e=>{
            if (swiped.current && e.detail>0) return
            if (index===i) set((step+1)%3)
            else choose(i)
          }}>
          <img src={"/heroes/art/silk-"+stock+".webp"} width={1120} height={690} alt="" draggable="false" />
          <span className="member-print">
            <b>{provider}</b>{" "}
            <span><small>Member</small>{" "}{person}</span>
            <Mark h={15} />
          </span>
          {step===2 && index===i && <>{" "}<span className="member-seal hero-arrive"><CheckCircle weight="fill" aria-hidden />Connected</span></>}
        </button>
      })}
    </div>
    <div className="passbook-steps">
      <button onClick={()=>choose(index-1)} aria-label="Previous account" data-js=""><CaretLeft aria-hidden /></button>
      <span role="status"><span key={person+step} className="hero-arrive">
        {step===0 ? person+" uses "+provider+" through "+plugin+"."
          : step===1 ? person+" reviews the request with "+provider+"."
          : "The app can now use "+person+"’s "+plugin+" account."}
      </span></span>
      <button onClick={()=>choose(index+1)} aria-label="Next account" data-js=""><CaretRight aria-hidden /></button>
    </div>
    <div className="passbook-actions">
      <Button onClick={()=>set((step+1)%3)} data-js="">{step===2 && <ArrowCounterClockwise aria-hidden />}{action}</Button>
      <a href="/power-users#subscription" className="hero-text-link">Add sign-in to your app <ArrowRight aria-hidden /></a>
    </div>
  </div>
}
