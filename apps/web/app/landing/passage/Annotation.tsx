"use client"

import { useState, type ReactNode } from "react"
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from "@teamofsilicons/silicon-ui/popover"
import { ArrowRight, ArrowUpRight, X } from "@phosphor-icons/react"
import { useMotion } from "../Edition"
import { plugins } from "../product"

const notes = {
  agent: {
    title: "Start with your agent", anchor: "integrations", link: "Connect your agent",
    text: "Keep the agent you use today. It can send requests to Omni over the Agent Client Protocol or through the TypeScript SDK.",
    steps: ["Your agent asks for a model to review a change.", "Omni finds a match among the accounts you connected.", "Your agent gets the review in the same session."],
    actions: ["Follow the request", "See the reply", "Start again"],
  },
  brain: {
    title: "What’s the brain?", anchor: "categories", link: "Choose models by task",
    text: "A model does the thinking. Omni connects your agent to the models you choose. You can give it different options for different jobs.",
    steps: ["Draft a proposal → Writing model", "Check the figures → Reasoning model", "Build a prototype → Coding model"],
    actions: ["Check the figures", "Build a prototype", "Draft a proposal"],
  },
  models: {
    title: "A different model for the next turn", anchor: "activity", link: "Switch models",
    text: "Change models between turns. Omni sends the next provider the relevant conversation history so your agent can continue the work.",
    steps: ["Model A drafts a note about a postponed launch.", "Model B checks the date in that draft against your brief."],
    actions: ["Switch to model B", "Back to the draft"],
  },
  remote: {
    title: "Sign in from your laptop", anchor: "remote-login", link: "Try remote login",
    text: "When the plugin supports remote login, your agent can run on a machine without a browser.",
    steps: ["Server · Start a device login", "Laptop · Open the provider’s link and confirm the code", "Server · The account is ready"],
    actions: ["Continue on laptop", "Approve example", "Start again"],
  },
  usage: {
    title: "What did that turn use?", anchor: "activity", link: "Explore the dashboard",
    text: "Follow a session in the dashboard. You can see the model, tool calls and the usage a provider reports. Some harnesses also share a thinking summary.",
    steps: ["Read a file · 812 tokens in, 114 out", "Edit the file · 938 tokens in, 126 out"],
    actions: ["See the next turn", "See the first turn"],
  },
  harness: {
    title: "Connect a harness", anchor: "create", link: "Create a plugin",
    text: "A plugin tells Omni how to run a harness. Choose one in the marketplace or make a plugin for a harness you built.",
    steps: ["Find a plugin · omni search", "Start your own · omni init my-harness"],
    actions: ["Try your own harness", "Browse instead"],
  },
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

export function Annotation({ kind, text, children, reading = false }: { kind: Note; text: string; children: ReactNode; reading?: boolean }) {
  const motion = useMotion()
  const note = notes[kind]
  return <Popover>
    <PopoverTrigger className={"with-mini passage-link" + (!reading && kind === "omni" ? " accent" : "")}
      data-ink={reading ? undefined : ""} aria-label={text + " — " + note.title}>
      {text}<span className="mini-holder">{children}</span>
    </PopoverTrigger>
    <PopoverContent className="passage-note" aria-label={note.title} data-animate={motion} align="center" sideOffset={8}
      collisionPadding={{ top: 76, bottom: 80, left: 12, right: 12 }}>
      <Example kind={kind} />
    </PopoverContent>
  </Popover>
}
