import { ArrowRight, GitBranch, FileCode } from "@phosphor-icons/react/dist/ssr"

export function Lake() {
  return <picture className="omni-lake" aria-hidden>
    <source media="(max-width: 680px)" srcSet="/landing/lake-small.png" />
    <img src="/landing/lake.png" width="960" height="340" fetchPriority="high" alt="" />
  </picture>
}

// Tiny pixel portraits for the two participants in the example task.
export function Agent({ codex = false }: { codex?: boolean }) {
  return <svg viewBox="0 0 24 24" className="omni-agent" aria-hidden shapeRendering="crispEdges">
    {codex ? <>
      <rect width="24" height="24" fill="#dbe8ff" />
      <path fill="#132a54" d="M11 4h2v4h-2zM5 7h14v2h2v3h2v5h-2v2h-2v2H5v-2H3v-2H1v-5h2V9h2z"/>
      <path fill="#558cfe" d="M10 2h4v4h-4zM2 13h2v3H2zm18 0h2v3h-2z"/>
      <path fill="#fff" d="M6 8h12v2h2v7h-2v2H6v-2H4v-7h2z"/>
      <path fill="#1a365d" d="M7 11h10v1h1v4H6v-4h1z"/>
      <path fill="#72ddff" d="M8 12h2v3H8zm6 0h2v3h-2z"/>
      <path fill="#96b6fc" d="M6 17h12v1H6z"/>
    </> : <>
      <rect width="24" height="24" fill="#ffe4d5" />
      <path fill="#a23f21" d="M4 8h16v3h3v5h-3v2h-1v3h-2v-3h-2v3h-2v-3h-2v3H9v-3H7v3H5v-3H4v-2H1v-5h3z"/>
      <path fill="#e87850" d="M4 7h16v3h3v5h-3v2H4v-2H1v-5h3z"/>
      <path fill="#fb996a" d="M4 7h16v1H4zM1 10h3v1H1zm19 0h3v1h-3z"/>
      <path fill="#40251c" d="M7 10h2v4H7zm8 0h2v4h-2z"/>
    </>}
  </svg>
}

export function HandoffCards() {
  return <figure className="handoff" aria-label="Example handoff from Claude Code to Codex in the same conversation">
    <div className="turn-card">
      <div className="turn-meta"><FileCode /> cart.ts <span>01</span></div>
      <div className="turn-who"><Agent /><div>Claude Code<small>Opus 5.5</small></div></div>
      <p>I found the rounding bug.</p>
    </div>
    <span className="turn-arrow"><ArrowRight size={21} weight="bold" aria-hidden /></span>
    <div className="turn-card">
      <div className="turn-meta"><GitBranch /> cart.ts <span>02</span></div>
      <div className="turn-who"><Agent codex /><div>Codex<small>GPT-6.3 Astra</small></div></div>
      <p>I’ll fix it and add a test.</p>
    </div>
  </figure>
}

export function HandoffExample() {
  return <div className="dot-field">
    <div className="chat-demo">
      <div className="example-bar"><span aria-hidden /> Checkout fix <small>Example</small></div>
      <div className="chat-body">
        <p className="chat-ask">Why is my total off by a cent?</p>
        <div className="chat-reply"><Agent /><div><strong>Claude Code</strong><p>In cart.ts, each item gets rounded before you add them up.</p></div></div>
        <p className="chat-ask">Fix that and add a test.</p>
        <fieldset>
          <legend>Who should take the next turn?</legend>
          <input id="turn-codex" name="next" type="radio" defaultChecked />
          <label htmlFor="turn-codex">Codex</label>
          <input id="turn-claude" name="next" type="radio" />
          <label htmlFor="turn-claude">Claude Code</label>
          <div className="chat-reply"><Agent codex /><div><strong>Codex</strong><p>I’ll round the total once and test a cart with three items.</p></div></div>
          <div className="chat-reply"><Agent /><div><strong>Claude Code</strong><p>I’ll update cart.ts and check that the final total rounds to the right cent.</p></div></div>
        </fieldset>
      </div>
    </div>
  </div>
}
