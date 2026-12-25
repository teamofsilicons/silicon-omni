"use client"

import { useRef, useState } from "react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Mark } from "@/app/mark"
import { accounts, agents, choose, modelOn, title, type Agent, type Plug } from "./patch"

const row = 64
const height = accounts.length * row
const agentY = (i: number) => (i + .5) * height / agents.length
const accountY = (id: string) => (accounts.findIndex(a => a.id === id) + .5) * row
const accountName = (id: string) => accounts.find(a => a.id === id)!.name
const start = Object.fromEntries(agents.map(agent => [agent.id, choose(agent, [])]))
const list = new Intl.ListFormat("en")

// The field stretches sideways only, so x is a percentage and y is in pixels.
function cable(x1: number, y1: number, x2: number, y2: number) {
  const sag = 34 + Math.abs(y2 - y1) * .16
  return `M${x1} ${y1}C${x1 + (x2 - x1) * .3} ${y1 + sag} ${x1 + (x2 - x1) * .7} ${y2 + sag} ${x2} ${y2}`
}

export function Panel() {
  const [plugs, setPlugs] = useState<Record<string, Plug | null>>(start)
  const [limited, setLimited] = useState<string[]>([])
  const [held, setHeld] = useState<Agent | null>(null)
  const [loose, setLoose] = useState<{ x: number; y: number } | null>(null)
  const [message, setMessage] = useState("Four agents are running. Each cable is the account Omni chose.")
  const field = useRef<HTMLDivElement>(null)
  const from = useRef<{ x: number; y: number } | null>(null)
  const dragged = useRef(false)

  // Two plugs in one account sit one above the other.
  function plugY(agent: Agent) {
    const plug = plugs[agent.id]
    if (!plug) return agentY(agents.indexOf(agent)) + 74
    const shared = agents.filter(({ id }) => plugs[id]?.account === plug.account)
    return accountY(plug.account) + (shared.indexOf(agent) - (shared.length - 1) / 2) * 13
  }

  function plugIn(agent: Agent, account: string) {
    setHeld(null)
    if (limited.includes(account)) return setMessage(`${accountName(account)} is at its limit. Choose another account.`)
    const model = modelOn(agent, account)
    setPlugs({ ...plugs, [agent.id]: { account, model } })
    setMessage(`${agent.name} runs ${title(model)} on ${accountName(account)} from the next turn. The conversation goes with it.`)
  }

  function letOmniChoose(agent: Agent) {
    setHeld(null)
    const plug = choose(agent, limited)
    setPlugs({ ...plugs, [agent.id]: plug })
    setMessage(plug ? `Omni put ${agent.name} on ${accountName(plug.account)} with ${title(plug.model)}.` : `Every account for ${agent.name} is at its limit.`)
  }

  function toggleLimit(account: string) {
    setHeld(null)
    if (limited.includes(account)) {
      const open = limited.filter(id => id !== account)
      const next = { ...plugs }
      const back = agents.filter(({ id }) => !plugs[id])
      for (const agent of back) next[agent.id] = choose(agent, open)
      setLimited(open)
      setPlugs(next)
      return setMessage(`${accountName(account)} has reset. ${back.some(({ id }) => next[id]) ? "Waiting work carries on." : "Work can use it again."}`)
    }
    const full = [...limited, account]
    const next = { ...plugs }
    const moves = new Map<string, string[]>()
    for (const agent of agents.filter(({ id }) => plugs[id]?.account === account)) {
      const before = plugs[agent.id]!.model
      const plug = next[agent.id] = choose(agent, full, before)
      const how = !plug ? "for a reset" : `${plug.model === before ? "on" : "to"} ${title(plug.model)} with ${accountName(plug.account)}`
      moves.set(how, [...moves.get(how) ?? [], agent.name])
    }
    const notes = [...moves].map(([how, names]) => {
      const verb = how.startsWith("for") ? "wait" : how.startsWith("on") ? "stay" : "move"
      return `${list.format(names)} ${verb}${names.length > 1 ? "" : "s"} ${how}.`
    })
    setLimited(full)
    setPlugs(next)
    setMessage(`${accountName(account)} is at its limit. ${notes.join(" ") || "Nothing was plugged into it."}`)
  }

  function pick(agent: Agent) {
    if (held === agent) { setHeld(null); return setMessage(`${agent.name} stays where it is.`) }
    setHeld(agent)
    setMessage(`You are holding ${agent.name}. Choose an account.`)
  }

  const inField = (e: React.PointerEvent) => {
    const box = field.current!.getBoundingClientRect()
    return { x: (e.clientX - box.left) / box.width * 100, y: e.clientY - box.top }
  }
  // Click works on its own. Dragging the same jack is the shortcut.
  const drag = (agent?: Agent) => agent && ({
    onPointerDown(e: React.PointerEvent<HTMLButtonElement>) {
      if (e.button) return
      from.current = { x: e.clientX, y: e.clientY }
      dragged.current = false
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove(e: React.PointerEvent) {
      if (!from.current) return
      if (!dragged.current && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) < 7) return
      if (!dragged.current) { dragged.current = true; setHeld(agent) }
      setLoose(inField(e))
    },
    onPointerUp(e: React.PointerEvent) {
      from.current = null
      if (!dragged.current) return
      setLoose(null)
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-account]")
      if (target) plugIn(agent, target.dataset.account!)
      else letOmniChoose(agent)
    },
    onPointerCancel() { from.current = null; dragged.current = false; setLoose(null); setHeld(null) },
  })
  const clicked = (act: () => void) => () => { if (dragged.current) dragged.current = false; else act() }

  return <div className="panel" role="group" aria-label="Patch panel" data-held={held ? "" : undefined}
    onKeyDown={e => { if (e.key === "Escape" && held) pick(held) }}>
    <i className="screw" /><i className="screw" /><i className="screw" /><i className="screw" />
    <div className="head">
      <span className="plate"><Mark h={13} ramp /> Omni patch panel</span>
      <div className="lcd"><p aria-live="polite">{message}</p>
        {held && !loose && <Button size="sm" variant="secondary" onClick={() => letOmniChoose(held)}>Let Omni choose</Button>}</div>
    </div>
    <div className="bay" style={{ height }}>
      <ul className="agents" aria-label="Agents">{agents.map(agent => {
        const plug = plugs[agent.id]
        return <li key={agent.id}><b>{agent.name}</b><span>{plug ? title(plug.model) : "Waiting"}</span></li>
      })}</ul>
      <div className="field" ref={field}>
        <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" aria-hidden>
          {agents.map((agent, i) => {
            const end = held === agent && loose ? loose : { x: 100, y: plugY(agent) }
            const plug = plugs[agent.id]
            const d = cable(0, agentY(i), !plug && !loose ? 22 : end.x, end.y)
            return <g key={agent.id} style={{ color: agent.color }} data-loose={held === agent && loose ? "" : undefined}
              data-dim={held && held !== agent ? "" : undefined}>
              <path className="shade" d={d} /><path className="jacket" d={d} /><path className="shine" d={d} />
            </g>
          })}
        </svg>
        {agents.map((agent, i) => <button key={agent.id} type="button" className="jack" style={{ top: agentY(i), color: agent.color }}
          aria-pressed={held === agent} aria-label={`${agent.name} agent. ${plugs[agent.id] ? `${title(plugs[agent.id]!.model)} on ${accountName(plugs[agent.id]!.account)}` : "Waiting for an account"}. Pick up its cable`}
          onClick={clicked(() => pick(agent))} {...drag(agent)}><i /></button>)}
        {accounts.map(({ id, name }) => {
          const last = agents.findLast(agent => plugs[agent.id]?.account === id)
          return <button key={id} type="button" className="jack in" data-account={id} style={{ top: accountY(id) }}
            aria-label={held ? `Plug ${held.name} into ${name}` : last ? `${name}. Pick up the ${last.name} cable` : `${name}, nothing plugged in`}
            aria-disabled={!held && !last || undefined}
            onClick={clicked(() => held ? plugIn(held, id) : last ? pick(last) : setMessage(`Nothing is plugged into ${name}. Pick up an agent’s cable first.`))}
            {...(held ? undefined : drag(last))} />
        })}
        {agents.map(agent => {
          const pulled = held === agent && loose
          return (plugs[agent.id] || pulled) && <i key={agent.id} className="plug" data-loose={pulled ? "" : undefined}
            style={{ top: pulled ? loose.y : plugY(agent), left: pulled ? loose.x + "%" : undefined, color: agent.color }} />
        })}
      </div>
      <ul className="accounts" aria-label="Accounts">{accounts.map(({ id, name, tier }) => {
        const off = limited.includes(id)
        const busy = agents.filter(agent => plugs[agent.id]?.account === id)
        return <li key={id} data-account={id} data-state={off ? "limit" : busy.length ? "busy" : "free"}>
          <i className="led" /><b>{name}</b><small>{tier}</small>
          <span>{off ? "At its limit" : busy.length ? list.format(busy.map(agent => agent.name)) : "Free"}</span>
          <button type="button" role="switch" aria-checked={off} aria-label={`${name} is at its limit`} onClick={() => toggleLimit(id)}><i /></button>
        </li>
      })}</ul>
    </div>
    <p className="legend"><span>Pick up a cable, then choose a jack. Dragging works too.</span><span>Flip a switch to put an account at its limit.</span></p>
  </div>
}
