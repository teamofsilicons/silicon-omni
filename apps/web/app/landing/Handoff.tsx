"use client"

import { ArrowUpRight, CaretDown } from "@phosphor-icons/react"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import Link from "next/link"
import { useState } from "react"
import { choices, type AgentId } from "./agents"
import { GlowFigure } from "./GlowFigure"
import { usePluginSelection } from "./PluginRadio"

const agents = choices.filter(agent => agent.id !== "custom")

type Agent = typeof choices[number]

function AgentPicker({ label, agent, items, onPick }: {
  label: string
  agent: Agent
  items: readonly Agent[]
  onPick: (id: string) => void
}) {
  return <label className="handoff-picker">
    <Chip shape="pill" variant="ring" size={32} aria-hidden>
      <span className="agent-caption">{agent.name}<CaretDown size={13} /></span>
    </Chip>
    <select aria-label={label} value={agent.id} onChange={event => onPick(event.target.value)}>
      {items.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
  </label>
}

function Flight({ route }: { route: string }) {
  return <svg className="flight" viewBox="0 0 560 160" aria-hidden>
    <defs>
      <linearGradient id="trail-ink" x1="0" y1="0" x2="1" y2="0">
        <stop stopColor="currentColor" stopOpacity=".2" />
        <stop offset=".35" stopColor="currentColor" />
        <stop offset="1" stopColor="currentColor" stopOpacity=".55" />
      </linearGradient>
      <linearGradient id="wing" x1=".1" y1="1" x2=".85" y2="0">
        <stop stopColor="#4672ff" />
        <stop offset="1" stopColor="#bbd6ff" />
      </linearGradient>
    </defs>
    <path className="trail" d="M8 90C67 143 193 131 181 64C172 16 108 56 149 99C212 162 334 -50 550 88"
      stroke="url(#trail-ink)" strokeWidth="3" strokeLinecap="round" strokeDasharray=".1 11" fill="none" />
    <path d="m535 91 16-3-5-15" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
    <g className="dispatch" key={route}>
      <g className="plane">
        <path d="M-18 5-15 26 40-26Z" fill="#3153c6" />
        <path d="m-15 26 8-19 47-33Z" fill="#193794" />
        <path d="M-42-6 40-26-18 5Z" fill="#c8ddff" />
        <path d="M-7 7 40-26 12 35Z" fill="url(#wing)" />
        <path d="M-42-6 40-26-7 7" stroke="#eef5ff" strokeWidth="1.5" fill="none" strokeLinejoin="round" />
      </g>
    </g>
  </svg>
}

export function Handoff({ ready }: { ready: boolean }) {
  const { selected, select } = usePluginSelection()
  const [first, setFirst] = useState<AgentId>("opencode")
  const next = choices.find(agent => agent.id === selected)!
  // The hero, train and setup picker can all change the receiving agent.
  const start = agents.find(agent => agent.id === first && agent.id !== selected)
    ?? agents.find(agent => agent.id !== selected)!

  function pick(id: string, side: "start" | "next") {
    const choice = choices.find(agent => agent.id === id)
    if (!choice) return
    if (side === "start") {
      if (choice.id === selected) select(start.id)
      setFirst(choice.id)
    } else {
      if (choice.id === start.id && selected !== "custom") setFirst(selected)
      select(choice.id)
    }
  }

  return <section className="handoff" aria-labelledby="demo">
    <h2 id="demo">One agent finds the bug. <span>Another fixes it.</span></h2>
    <p>Omni saves the chat on your machine and shares relevant messages with the next agent.</p>
    <div className="handoff-scene" role="group" aria-label="Example handoff. No model calls.">
      <div className="handoff-agent" data-agent={start.id}>
        <GlowFigure prefix="finder-" key={start.id} id={start.id} />
        {ready ? <AgentPicker label="Who finds the bug?" agent={start} items={agents} onPick={id => pick(id, "start")} />
          : <strong>{start.name}</strong>}
        <p key={start.finding}>“{start.finding}”</p>
      </div>
      <Flight route={start.id + "-" + next.id} />
      <div className="handoff-agent" data-agent={next.id}>
        <GlowFigure prefix="fixer-" key={next.id} id={next.id} />
        {ready ? <AgentPicker label="Who takes the next turn?" agent={next} items={choices} onPick={id => pick(id, "next")} />
          : <strong>{next.name}</strong>}
        {next.id === "custom"
          ? <Link className="text-link" href="/plugins">Go to marketplace <ArrowUpRight aria-hidden /></Link>
          : <p key={next.reply}>“{next.reply}”</p>}
      </div>
    </div>
  </section>
}
