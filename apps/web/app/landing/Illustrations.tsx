import { ArrowDownRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Reel } from "./Reel"

// Labels on the two reels and below them operate the same native radio group.
export function Switches() {
  return <div className="switches">
    <img src="/landing/thread.webp" width="1680" height="1379" alt="A continuous blue cord loops around the Claude Code and Codex controls." fetchPriority="high" />
    <svg className="leaders" viewBox="0 0 600 493" aria-hidden>
      <path d="M202 75 L250 27 H345 M390 412 L355 447 H247" />
      <circle cx="202" cy="75" r="3" /><circle cx="390" cy="412" r="3" />
    </svg>
    <Reel agent="claude">Claude Code<small>Found the bug</small></Reel>
    <Reel agent="codex">Codex<small>Standing by</small></Reel>
  </div>
}

export function Handoff() {
  return <section className="handoff" aria-labelledby="demo">
    <div className="handoff-title">
      <span className="index-tag">Try it <ArrowDownRight /></span>
      <h2 id="demo">Pass the task.</h2>
      <p>Tap either reel or choose below to see who fixes the bug.</p>
    </div>
    <div className="transcript">
      <p><strong>You</strong><span>Why is checkout off by a cent?</span></p>
      <p><strong>Claude Code</strong><span>In cart.ts, you’re rounding each item before adding it up.</span></p>
      <p><strong>You</strong><span>Fix it and add a test.</span></p>
      <fieldset>
        <legend>Who takes the next turn?</legend>
        <input aria-label="Codex" id="turn-codex" name="next" type="radio" defaultChecked />
        <label htmlFor="turn-codex">Codex</label>
        <input aria-label="Claude Code" id="turn-claude" name="next" type="radio" />
        <label htmlFor="turn-claude">Claude Code</label>
        <div aria-live="polite">
          <p><strong>Codex</strong><span>I’ll round the total once in cart.ts and test a three-item cart.</span></p>
          <p><strong>Claude Code</strong><span>I’ll move rounding after the sum and add a test for the missing cent.</span></p>
        </div>
      </fieldset>
    </div>
    <div className="handoff-aside">
      <p>Omni stores the transcript locally and sends relevant history to the provider you choose. Each account signs in separately.</p>
      <Link className="text-link" href="/power-users">Power users <ArrowUpRight /></Link>
    </div>
  </section>
}
