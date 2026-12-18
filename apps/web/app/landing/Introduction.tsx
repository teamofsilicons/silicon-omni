import { ArrowDown, ArrowRight, ArrowUpRight } from "@phosphor-icons/react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import Link from "next/link"
import type { ReactNode } from "react"
import type { Design } from "./designs"
import { Railway } from "./Railway"
import { Copy } from "./Copy"

function Actions({ request }: { request: string }) {
  return <div className="cover-actions">
    <ButtonLink href="#get-started" size="lg">Get started <ArrowRight size={16} aria-hidden /></ButtonLink>
    <Copy text={request} label="Copy for your agent" target="agent-prompt" />
  </div>
}

function Explore() {
  return <nav className="cover-links" aria-label="Explore Omni">
    <a href="#remote-login">Remote login <ArrowDown aria-hidden /></a>
    <Link href="/docs/plugins" className="build-link">Build a plugin <ArrowUpRight aria-hidden /></Link>
    <a href="#add-plugin" className="starter-link">Try omni init <ArrowDown aria-hidden /></a>
  </nav>
}

export function Introduction({ design, motion, request, picker, handoff }: {
  design: Design
  motion: boolean
  request: string
  picker: ReactNode
  handoff: ReactNode
}) {
  return <div className="console-intro">
    <section className="front">
      {design === "glow" && <div className="cover-copy">
        <h1>Many agents.<br /><span>One conversation.</span></h1>
        <p>Start a task with one coding agent. Pick it up with another. Silicon Omni keeps the conversation together.</p>
        <Actions request={request} />
      </div>}
      {design === "relay" && <>
        <div className="cover-copy">
          <h1>Keep the thread.</h1>
          <p>Switch coding agents mid-task. Silicon Omni brings the conversation with you.</p>
          <Actions request={request} />
        </div>
        <Railway motion={motion} />
      </>}
      {design === "camp" && <>
        <div className="night-sky" aria-hidden>
          <span className="moon" />
          <span className="meteor" />
        </div>
        <div className="cover-copy">
          <h1>One chat. Any agent.</h1>
          <p>Ask one coding agent to fix a bug. Switch to another for a review, all in the same conversation.</p>
          <Actions request={request} />
        </div>
      </>}
      {design === "camp" ? <div className="campsite">
        <div className="campfire" aria-hidden>
          <span className="flames" />
          <i /><i /><i />
        </div>
        {picker}
      </div> : picker}
      <Explore />
    </section>
    <div className="omni-wrap">{handoff}</div>
  </div>
}
