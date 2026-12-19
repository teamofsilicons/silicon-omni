"use client"

import { useState, type ReactNode } from "react"
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@teamofsilicons/silicon-ui/popover"
import { ArrowRight, ArrowUpRight, X } from "@phosphor-icons/react"
import { useMotion } from "../Edition"
import { plugins } from "../product"

const notes = {
  scout: {
    title: "Meet Scout", anchor: "integrations", link: "Connect your agent",
    text: "Scout is our AI agent, a Silicon. Change the model in this example and see who’s still working with us.",
    steps: ["Scout · Opus via Claude Code", "Scout · Astra via Codex"], actions: ["Switch to Astra", "Switch to Opus"],
  },
  idea: {
    title: "One idea, two directions", anchor: "fork", link: "Fork a session",
    text: "We asked Scout to design a garden. We can fork the conversation and explore both plans from the same starting point.",
    steps: ["One garden, with room for a pear tree.", "Plan A · A reading nook under the tree.\nPlan B · A path around the trunk."],
    actions: ["Try a fork", "Back to the first idea"],
  },
  conversation: {
    title: "What travels with the work?", anchor: "activity", link: "Switch models",
    text: "Omni passes relevant conversation history to the new provider. See how a decision from one turn shapes the next.",
    steps: ["You · “Let’s keep the pear tree.”", "Scout, on a new model · “I’ll bend the path around it.”"],
    actions: ["See the next turn", "Back to your request"],
  },
  code: {
    title: "Give Scout tools", anchor: "create", link: "Connect your own harness",
    text: "A harness lets Scout work with a model and tools such as a code editor. Install its plugin to use it with Omni.",
    steps: plugins.map(p => "omni add " + p.id), actions: plugins.map((_, i) => "Try " + plugins[(i + 1) % plugins.length].name),
  },
  omni: {
    title: "When an account hits a limit", anchor: "fallback", link: "Choose your fallbacks",
    text: "Omni can try another connected account first, then a fallback model you’ve chosen. Try it with two example accounts.",
    steps: ["Account A · Working", "Account A · At limit\nAccount B · Same model, same session", "Both accounts reached their limit. With no other options, Scout pauses."],
    actions: ["Simulate a limit", "Reach the next limit", "Reset example"],
  },
}

type Note = keyof typeof notes

function Example({ kind }: { kind: Note }) {
  const [step, advance] = useState(0)
  const note = notes[kind]
  return <>
    <div><strong>{note.title}</strong>
      <PopoverClose aria-label="Close note"><X size={15} aria-hidden /></PopoverClose>
    </div>
    <p>{note.text}</p>
    <div className="note-example">
      <div aria-live="polite">{kind === "code" ? <code>{note.steps[step]}</code> : note.steps[step]}</div>
      <button onClick={() => advance((step + 1) % note.steps.length)}>{note.actions[step]} <ArrowRight size={14} aria-hidden /></button>
    </div>
    <a href={"/power-users#" + note.anchor}>{note.link} <ArrowUpRight size={14} aria-hidden /></a>
  </>
}

export function Annotation({ kind, text, children }: { kind: Note; text: string; children: ReactNode }) {
  const motion = useMotion()
  const note = notes[kind]
  return <Popover>
    <PopoverTrigger className={"with-mini passage-link" + (kind === "omni" ? " accent" : "")}
      data-ink="" aria-label={text + " — " + note.title}>
      {text}<span className="mini-holder">{children}</span>
    </PopoverTrigger>
    <PopoverContent className="passage-note" aria-label={note.title} data-animate={motion} align="center" sideOffset={8}
      collisionPadding={{ top: 76, bottom: 80, left: 12, right: 12 }}>
      <Example kind={kind} />
    </PopoverContent>
  </Popover>
}
