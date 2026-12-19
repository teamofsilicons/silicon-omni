"use client"

import { useState } from "react"
import { ArrowRight, Check, ArrowCounterClockwise } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import "./airmail.css"

const steps = [
  {
    line: "Your agent runs on a server. With a plugin that supports remote login, you can sign in from your laptop.",
    server: "Scout’s server", browser: "Your laptop", action: "Try remote login",
  },
  {
    line: "We started a Codex sign-in on Scout’s server. On your laptop, check the provider’s address and approve only the request you started.",
    server: "Waiting for approval", browser: "Your browser", action: "Approve example",
  },
  {
    line: "Silicon Omni checks the sign-in on the server. Now Scout can use Codex there while the dashboard stays private.",
    server: "Scout is connected", browser: "Approved", action: "Replay example",
  },
]

function PaperPlane() {
  return <svg viewBox="0 0 120 90" aria-hidden>
    <path d="M4 7L116 19L46 42Z" fill="#6695ff" />
    <path d="M46 42L116 19L48 81Z" fill="#1c3dbc" />
    <path d="M48 81L116 19L60 54Z" fill="#093085"/>
    <path d="M32 49L116 19L86 86Z" fill="#345ff5" />
    <path d="M32 49L116 19L60 54Z" fill="#a0d5ff" />
  </svg>
}

export function Airmail() {
  const [i, set] = useState(0)
  const step=steps[i]
  const advance=()=>set((i+1)%steps.length)
  return <div className="post-flight" data-step={i}>
    <div className="post-layout">
      <div className="post-route">
        <svg className="post-path" viewBox="0 0 600 110" preserveAspectRatio="none" aria-hidden>
          <path d="M0 108C128 -13 468 -13 600 108" strokeDasharray="3 7" strokeLinecap="round" stroke="#5680df" fill="none" vectorEffect="non-scaling-stroke" strokeWidth="1.5"/>
        </svg>
        <button className="post-plane" onClick={advance} aria-label={step.action+" with the paper plane"}><PaperPlane /></button>
      </div>
      <div className="post-invitation">
        <h1>Sign in from<br /><em>where you are.</em></h1>
        <p className="hero-lede" role="status"><span key={i} className="hero-arrive">{step.line}</span></p>
        <div className="post-cta">
          <Button onClick={advance} data-js="">{i===2 && <ArrowCounterClockwise aria-hidden />}{step.action}{i!==2 && <ArrowRight aria-hidden />}</Button>
          <a href="/power-users#remote-login" className="hero-text-link">Read the guide</a>
        </div>
      </div>
      {["there","here"].map((place, side)=><button key={place} className="post-window" data-place={place}
        aria-label={(side ? step.browser : step.server)+", "+step.action} onClick={advance}>
        <span><img src={"/heroes/art/"+place+".webp"} width="720" height="1080" alt=""/></span>
        <b>{i===2 && <Check weight="bold" aria-hidden />}{side ? step.browser : step.server}</b>
      </button>)}
    </div>
  </div>
}
