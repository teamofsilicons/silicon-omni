"use client"

import { useState, type CSSProperties } from "react"
import { Plus, ArrowCounterClockwise } from "@phosphor-icons/react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { DEFAULT_TIER_ORDER, SAMPLE_FLEET, simulateRoute } from "@/lib/omni-data"
import "./pollen.css"

const beds = [["Work","poppy"], ["Studio","aster"], ["Home","sun"]]
const model = SAMPLE_FLEET.find(m => m.accountId === "claude-max-a" && m.name === "opus")!
const fleet = beds.map(([name], i) => ({ ...model, accountId: "demo-"+i, accountLabel: name }))
const initial = { counts: [1,0,0], active: 0, session: 1, paused: [] as number[] }

function Bee() {
  return <svg className="pollen-bee" viewBox="0 0 120 112" fill="#332819" aria-hidden>
    <g stroke="#332819" strokeWidth="3.5" strokeLinecap="round" fill="none">
      <path d="M88 69Q88 46 103 43M89 74Q101 53 111 60M70 80l-2 11 9 7M53 78L43 98H31M55 79l-2 19 11 5"/>
    </g>
    <path d="M26 66L1 56 18 77Z"/>
    <g transform="rotate(16,54,72)">
      <ellipse cx="51" cy="71" rx="39" ry="24" fill="#ffc628"/>
      <path d="M20 56q14-8 17-7q-12 28 3 45q-9-1-16-8q-8-12-4-30M52 47L66 49Q52 73 70 91L55 95Q38 72 52 47"/>
    </g>
    <circle cx="85" cy="78" r="20"/><circle cx="92" cy="72" r="4" fill="#ffffec"/>
    <g className="pollen-wings" fill="#ddf4f7" fillOpacity=".91" stroke="#657f8b" strokeWidth="1.7">
      <path d="M61 57C53 33 61 4 75 4C98 4 87 46 61 57Z"/>
      <path d="M61 57C25 52 6 26 20 15C40 0 60 31 61 57Z"/>
    </g>
  </svg>
}

export function Pollen() {
  const [garden, update] = useState(initial)
  const { counts, active, session, paused } = garden
  const next = simulateRoute({
    selectors:["claude/opus"], tierOrder: DEFAULT_TIER_ORDER, categories: [], replacements: [],
    fleet: fleet.filter((_,i) => !paused.includes(i)), sessionIndex: session,
  }).selected
  function begin() {
    const i = fleet.findIndex(account => next?.target.startsWith(account.accountId + "/"))
    if (i < 0) return
    update({ ...garden, session:session+1, active:i, counts:counts.map((n,j)=>j===i ? n+1 : n) })
  }
  return <div className="pollen-page">
    <div className="pollen-intro">
      <h1>Give each<br />account a turn.</h1>
      <div>
        <p className="hero-lede">Each time your agent starts a session, Silicon Omni picks the next available account on the same tier. We call this round-robin.</p>
        <div className="pollen-actions" data-js="">
          <Button disabled={!next} onClick={begin}><Plus size={17} aria-hidden />New session</Button>
          <span role="status">{next ? "Scout · Session "+session+" on "+beds[active][0] : "Resume an account to start."}</span>
          <button className="pollen-reset" aria-label="Reset sessions" title="Reset sessions" onClick={()=>update(initial)}><ArrowCounterClockwise size={17} aria-hidden /></button>
        </div>
      </div>
    </div>
    <div className="pollen-field" role="group" aria-label="Toggle accounts for new sessions">
      <svg className="pollen-trail" viewBox="0 0 1200 260" fill="none" preserveAspectRatio="none" aria-hidden>
        <path d="M-100 199C70 207 58 62 187 95S351 224 417 150S292 99 375 168S502 33 598 56S774 194 868 114S772 79 841 146S951 53 1011 84S1130 224 1290 125"
          stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeDasharray="3 6" vectorEffect="non-scaling-stroke" />
      </svg>
      {beds.map(([name,flower],i)=>{
        const off = paused.includes(i)
        const status = off ? "Paused" : counts[i] + (counts[i]===1 ? " session" : " sessions")
        return <button key={flower} aria-pressed={!off} className="pollen-stem" data-now={active===i}
          aria-label={name+" "+status+(off?", resume account":", pause for new sessions")}
          onClick={()=>update({...garden, paused:off ? paused.filter(j=>j!==i) : [...paused,i]})}>
          <img src={"/prints/"+flower+".webp"} alt="" />
          <span><b>{name}</b>{" "}<small>{status}</small></span>
        </button>
      })}
      <div className="pollen-flight" style={{"--at":(active+.5)/3*100+"%", "--rise":active===1?"0%":"13%"} as CSSProperties}>
        <div key={session} className="pollen-hop"><Bee /></div>
      </div>
    </div>
    <p className="pollen-hint" data-js="">Tap a flower to pause or resume an account for new sessions.</p>
  </div>
}
