import { ArrowDown, ArrowRight, ArrowUpRight } from "@phosphor-icons/react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import Link from "next/link"
import type { ReactNode } from "react"
import type { Design } from "./designs"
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

export function Introduction({ design, request, picker, handoff }: {
  design: Design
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
        <div className="railway" aria-hidden>
          <div className="track">
            <img src="/landing/train.svg" width="168" height="22" alt="" />
          </div>
        </div>
      </>}
      {design === "orbit" && <>
        <div className="cover-copy">
          <h1>Omni</h1>
          <p>One conversation across your coding agents. Switch who takes the next turn without starting over.</p>
          <Actions request={request} />
        </div>
        <div className="orbit-frame">
          <img className="orbit-print" src="/landing/orbit.svg" width="800" height="800" alt="" fetchPriority="high" />
        </div>
      </>}
      {picker}
      <Explore />
    </section>
    <div className="omni-wrap">{handoff}</div>
  </div>
}
