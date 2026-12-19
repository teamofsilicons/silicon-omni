"use client"

import { useState } from "react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@teamofsilicons/silicon-ui/popover"
import { CaretDown, Check, PencilSimple } from "@phosphor-icons/react"
import "./compose.css"

const projects = [
  ["build an app", "the layout we sketched"],
  ["plan a trip", "the train times we found"],
  ["write a book", "our outline for chapter two"],
  ["start a garden", "the beds we mapped out"],
]
const moments = ["I hit a limit", "I switch models", "I change tools"]

function Underline() {
  return <svg className="pencil-line" aria-hidden viewBox="0 0 240 14" preserveAspectRatio="none">
    <path d="M2 9Q105 -1 233 4Q241 5 239 7Q145 4 97 9Q218 6 204 10Q79 10 12 14L19 11Q2 13 2 9Z" fill="currentColor" />
  </svg>
}

function Name({ name, save }: { name: string; save: (name: string) => void }) {
  const [open, show] = useState(false)
  return <Popover open={open} onOpenChange={show}>
    <PopoverTrigger className="ink-choice ink-name" aria-label={"Rename your agent, currently " + name}>
      <img width={432} height={432} src="/prints/scout.webp" alt="" />
      <bdi>{name}</bdi><PencilSimple size={20} aria-hidden /><Underline />
    </PopoverTrigger>
    <PopoverContent className="ink-menu" align="center" sideOffset={10} aria-label="Name your agent" collisionPadding={{ top: 76, bottom: 80, left: 14, right: 14 }}>
      <form onSubmit={e => {
        e.preventDefault()
        const field = e.currentTarget.elements.namedItem("agent") as HTMLInputElement
        save(field.value.trim() || "Scout")
        show(false)
      }}>
        <label htmlFor="agent-name">What do you call your agent?</label>
        <div><input autoComplete="off" spellCheck={false} name="agent" id="agent-name" maxLength={14}
          dir="auto" defaultValue={name} onFocus={e => e.currentTarget.select()} />
          <Button size="sm" type="submit">Done</Button></div>
      </form>
    </PopoverContent>
  </Popover>
}

function Choose({ label, options, active, select }: {
  label: string; options: string[]; active: number; select: (index: number) => void
}) {
  const [open, show] = useState(false)
  return <Popover open={open} onOpenChange={show}>
    <PopoverTrigger className="ink-choice" aria-label={label + ", " + options[active]}>
      <span key={active}>{options[active]}</span><CaretDown weight="bold" aria-hidden /><Underline />
    </PopoverTrigger>
    <PopoverContent className="ink-menu" align="center" sideOffset={10} aria-label={label}
      collisionPadding={{ top: 76, bottom: 80, left: 14, right: 14 }}>
      {options.map((option, i) => <button key={option} aria-pressed={i === active}
        onClick={() => { select(i); show(false) }}>{option}{i === active && <Check aria-hidden size={17} />}</button>)}
    </PopoverContent>
  </Popover>
}

export function Compose() {
  const [name, rename] = useState("Scout")
  const [work, project] = useState(0)
  const [moment, change] = useState(0)
  const response = [
    "Silicon Omni tries the next available account I’ve connected.",
    "Silicon Omni passes the relevant conversation to the model I choose.",
    "I connect the new harness to Silicon Omni through a plugin.",
  ]
  return <div className="compose">
    <p>My agent <Name name={name} save={rename} /> is helping me{" "}
      <Choose label="Choose a project" options={projects.map(p => p[0])} active={work} select={project} />.{" "}
      We’re halfway through when <Choose label="Choose what changes" options={moments} active={moment} select={change} />.
    </p>
    <div className="ink-result" aria-live="polite" aria-atomic="true">
      <svg viewBox="0 0 85 88" aria-hidden fill="none" stroke="#3460f0" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 3c-4 59 34 56 37 31C46 12 12 20 22 49c7 20 25 27 55 21M62 56l18 13-18 15" />
      </svg>
      <p className="show-copy" key={work + "-" + moment + name}>{response[moment]} <bdi>{name}</bdi> can keep working from {projects[work][1]} in the same session.</p>
    </div>
  </div>
}
