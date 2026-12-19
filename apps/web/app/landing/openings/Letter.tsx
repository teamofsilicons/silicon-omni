"use client"

import { useState } from "react"
import { ArrowBendUpLeft, ArrowRight } from "@phosphor-icons/react"
import "./letter.css"

function Postmark() {
  return <svg viewBox="0 0 180 100" aria-hidden className="letter-postmark" fill="none" stroke="currentColor" strokeWidth="1.35">
    <defs><path id="postal-arc" d="M15 50a35 35 0 1 1 70 0a35 35 0 1 1 -70 0" /></defs>
    <circle cx="50" cy="50" r="46" /><circle cx="50" cy="50" r="31" />
    <text fill="currentColor" stroke="none" fontSize="10.3" letterSpacing="2.2">
      <textPath href="#postal-arc" startOffset="5%">SILICON OMNI </textPath>
    </text>
    <path d="M15 62Q50 112 85 62" strokeWidth="3" strokeLinecap="round" strokeDasharray=".2 6"/>
    {[33,48,63].map(y => <path key={y} d={"M74 " + y + "c29-16 48 19 99 0"} />)}
    {[35,45,55,65].map(x => <circle key={x} cx="50" cy="50" r="7.5" transform={"translate(" + (x - 50) + " 0)"} fill="currentColor" stroke="none" />)}
  </svg>
}

// Two signatures drawn in ink. Their printed names are available to a screen reader.
function Signed({ scout }: { scout: boolean }) {
  return <svg className="signature" viewBox="0 0 148 56" fill="none" stroke="currentColor" strokeWidth="2.4"
    strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={scout ? "Scout" : "Mira"}>
    {scout ? <path d="M43 11C52 -3 4 15 9 24C11 29 37 20 40 30C44 40 -2 53 5 42Q9 37 28 35M40 34Q52 23 53 26C54 29 40 30 45 37C49 41 62 27 66 27C59 26 54 39 62 38C70 37 72 25 67 27C64 29 68 34 78 29Q70 44 84 33L90 26Q78 45 100 31C119 16 124 3 118 6Q103 15 99 36Q97 44 130 28M92 21L138 14M26 50Q57 41 123 42" /> :
      <path d="M6 36C20 21 33 2 31 9C28 17 8 59 20 41C34 22 50 -1 45 13C38 34 25 54 39 37C54 18 68 -3 64 10Q37 59 68 27Q55 45 79 28Q67 43 80 31C91 21 86 37 101 27C106 23 99 19 93 30C85 45 101 31 104 25C96 42 118 30 124 26M71 17L73 14M32 48Q69 38 135 40" />}
  </svg>
}

export function Letter() {
  const [reply, turn] = useState(false)
  const action = reply ? "Read Mira’s letter" : "Read Scout’s reply"
  return <div className="letter-stack" data-reply={reply}>
    <div className="envelope"><div className="letter-page">
      <button className="letter-postage" aria-label={"Silicon Omni " + (reply ? "02" : "01") + ", " + action} title={action} onClick={() => turn(!reply)}>
        <Postmark />
        <span className="letter-stamp"><span>
          <img alt="" width="1208" height="768" src={"/prints/" + (reply ? "indigo" : "saffron") + ".webp"} />
          <span>{reply ? "02" : "01"}</span>
        </span></span>
      </button>
      <div className="letters" aria-live="polite" aria-atomic="true">
        <div hidden={reply}>
          <h2>Dear Scout,</h2>
          <p>Do you remember the pear tree?</p>
          <p>When we drew the garden, you asked why the path took such a long way round. I told you who planted that tree.</p>
          <p>Tomorrow I’m switching you to a new model. Will I have to tell you again?</p>
          <Signed scout={false} />
        </div>
        <div hidden={!reply}>
          <h2>Dear Mira,</h2>
          <p>Your grandmother planted it.</p>
          <p>We can stay in this conversation when you change models. Silicon Omni passes the parts we need to the one you choose next.</p>
          <p>I’ve kept the bend in the path.</p>
          <Signed scout />
        </div>
      </div>
      <button className="read-reply" data-js="" onClick={() => turn(!reply)}>
        {action} {reply ? <ArrowBendUpLeft aria-hidden /> : <ArrowRight aria-hidden />}
      </button>
      <noscript>Silicon Omni carries relevant history into the next turn when we switch models. Scout can keep the bend in the path.</noscript>
    </div></div>
    <p className="letter-caption">Why we built Silicon Omni for the agents we work with.</p>
  </div>
}
