"use client"

import { useState } from "react"
import { ArrowUp, ArrowUpRight, Check } from "@phosphor-icons/react"
import { DEFAULT_TIER_ORDER, SAMPLE_FLEET, simulateRoute, UPSTREAM_CATEGORIES } from "@/lib/omni-data"
import { Mark } from "../../mark"
import { plugins } from "../product"
import "./index-hero.css"

const tasks = [
  { id: "writing", verb: "Write", prompt: "Draft the release notes." },
  { id: "code", verb: "Code", prompt: "Fix the export button." },
  { id: "research", verb: "Research", prompt: "Compare file formats." },
]
const choices = [
  { model: "Claude Opus", selector: "claude/opus", account: "claude-max-a" },
  { model: "GPT Astra", selector: "gpt/astra", account: "codex-pro" },
  { model: "Gemini Neon", selector: "gemini/neon", account: "antigravity-ultra" },
]
const fleet = SAMPLE_FLEET.filter(item=>choices.some(opt=>item.accountId===opt.account &&
  item.family+"/"+item.name===opt.selector))

export function IndexHero() {
  const [selected, set] = useState(0)
  const [order, change] = useState([[0,1,2],[1,2,0],[2,0,1]])
  const { id, prompt } = tasks[selected]
  const priority = order[selected]
  const categories = UPSTREAM_CATEGORIES.map(category => category.id === id
    ? { ...category, models: priority.map(i => choices[i].selector) } : category)
  const { selected: route } = simulateRoute({
    categories, fleet, selectors:[id], tierOrder:DEFAULT_TIER_ORDER, replacements:[], sessionIndex:0,
  })
  const harness = plugins.find(p => p.id === route?.pluginId)?.name
  function first(option: number) {
    change(order.map((list,i)=>i===selected ? [option,...list.filter(n=>n!==option)] : list))
  }
  return <div className="task-layout">
    <div className="task-composer">
      <h1>Match the model to the task.</h1>
      <div className="task-verbs" role="group" aria-label="Choose Scout’s task">
        {tasks.map(({verb,id},i)=><button key={id} aria-pressed={selected===i} onClick={()=>set(i)}>
          <small>0{i+1}</small>{verb}<ArrowUpRight weight="regular" aria-hidden />
        </button>)}
      </div>
      <p className="hero-lede">You set the order for each kind of work. Your agent asks for a <a href="/power-users#categories">category</a> and Silicon Omni finds the first available model.</p>
    </div>
    <div className="task-paper">
      <section className="task-ticket" aria-label="Sample route">
        <div className="task-strip" aria-hidden />
        <header><Mark h={12} /> Sample route <span>№ 0{selected+1}</span></header>
        <div key={id} className="task-instruction"><small>Scout · {id}</small><p>{prompt}</p></div>
        <ol aria-label="Choose which model to try first">
          {priority.map((option,i)=>
            <li key={option}><button onClick={()=>first(option)} aria-pressed={!i} aria-label={"0"+(i+1)+" "+choices[option].model+(i ? ", try first" : ", first choice")}>
              <small>0{i+1}</small>{" "}{choices[option].model}{i===0?<Check weight="bold" aria-hidden />:<ArrowUp aria-hidden />}
            </button></li>
          )}
        </ol>
        <div className="task-print" role="status" aria-atomic="true">
          <span className="hero-arrive" key={harness}>{harness ? "Scout uses "+harness : "No matching account"}</span>
        </div>
        <div className="task-barcode" aria-hidden />
      </section>
      <p data-js="">Tap a model to move it to the top.</p>
    </div>
  </div>
}
