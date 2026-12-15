import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft, ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Lake } from "../landing/Illustrations"
import { Commands } from "../landing/Commands"
import { Failover } from "./Failover"

const title = "Power users — Silicon Omni"
const description = "Try a rate limit, set an ordered fallback, pin an account, fork a session, redirect a model or build an Omni plugin."
export const metadata: Metadata = {
  title, description, openGraph: { title, description, siteName: "Silicon Omni", type: "website" },
}

const sdk = `import { OmniClient } from "@teamofsilicons/omni-acp"

const omni = await OmniClient.connectSocket()
const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  models: ["claude/opus", "gpt/astra"],
})
await omni.prompt(sessionId, "Review the checkout code.")
omni.close()`

export default function PowerUsersPage() {
  return <div className="omni-site">
    <section className="omni-hero power-hero">
      <Lake />
      <div className="hero-message">
        <span className="kicker">Power users</span>
        <h1>What if your agent hits a limit?</h1>
        <p>Try a backup plan with two Claude accounts and one Codex account. This simulation uses sample data and makes no model calls.</p>
      </div>
      <Failover />
    </section>

    <div className="omni-wrap power-guide">
      <nav aria-label="Power user examples" className="recipe-links">
        <a href="#fallback">Fallbacks</a>
        <a href="#pin">Account pinning</a>
        <a href="#fork">Session forks</a>
        <a href="#redirect">Model redirects</a>
        <a href="#create">Plugin creation</a>
      </nav>
      <section id="fallback" className="duo">
        <div className="story">
          <span className="kicker">Ordered fallbacks</span>
          <h2>Can I try both Claude accounts before switching to Codex?</h2>
          <p>Yes. Connect each account separately, then put <code>claude/opus</code> first and <code>gpt/astra</code> second. Preview the order with the CLI. The preview leaves your sessions unchanged.</p>
          <p>Pass that list to a new session with the <a href="https://github.com/teamofsilicons/silicon-omni/tree/main/sdk/ts">TypeScript SDK</a> and the daemon running. On a rate limit, Omni checks the list again from the top, skipping targets that already failed this turn.</p>
          <p>Only include providers you trust with the conversation. If a tool was interrupted, check its effects before repeating it.</p>
          <Link className="text-link" href="/routing">Try the full routing workbench <ArrowRight /></Link>
        </div>
        <div className="command-stack">
          <Commands id="preview" title="Preview your connected accounts" text={'omni route resolve "claude/opus" "gpt/astra"'} />
          <Commands id="session-ts" title="TypeScript · Node.js 20+" text={sdk} />
        </div>
      </section>

      <section id="pin" className="duo">
        <div className="story">
          <span className="kicker">Account pinning</span>
          <h2>How do I keep a task on my work account?</h2>
          <p>List the models on your <code>work</code> account. Copy the exact <code>account/model</code> pair from the output. Here the example model is <code>gpt-6.3-astra</code>. Substitute one your account actually offers.</p>
          <p>In the dashboard, choose that provider account and model for the session. In the SDK, pass the pair as <code>model</code> without any fallbacks. A single explicit target leaves no alternate account to try.</p>
          <Link className="text-link" href="/docs#canonical-addressing">Compare model addresses <ArrowRight /></Link>
        </div>
        <div className="command-stack">
          <Commands id="inspect-target" title="Check the target" text={'omni models work\nomni route resolve "work/gpt-6.3-astra"'} />
          <Commands id="select-target" title="With a connected OmniClient" text={'await omni.createSession({\n  cwd: process.cwd(),\n  model: "work/gpt-6.3-astra",\n})'} />
        </div>
      </section>

      <section id="fork" className="duo">
        <div className="story">
          <span className="kicker">Session forks</span>
          <h2>Can I try a second approach without losing the first?</h2>
          <p>List your sessions, then replace <code>checkout</code> with the session ID you want to branch from. Pick an unused ID for the fork. Open the new session under <strong>Sessions</strong> to try a different model or prompt.</p>
          <p>The fork copies conversation history. It still uses the same project files unless you pass <code>--cwd</code> with a different working directory.</p>
        </div>
        <Commands id="fork-example" title="Branch a conversation" text={"omni session list\nomni session inspect checkout\nomni session fork checkout --new-id checkout-alt"} />
      </section>

      <section id="redirect" className="duo">
        <div className="story">
          <span className="kicker">Model redirects</span>
          <h2>Can I redirect requests without changing my app?</h2>
          <p>This saved rule sends matching Opus requests above version 4.5 to Gemini Neon 4. The variables <code>x</code> and <code>y</code> carry the requested effort and fast setting through the rewrite. Actual support depends on the destination.</p>
          <p>Run <code>omni route replace list</code> first. Use an unused rule ID in both commands. Preview the result and remove the rule when you finish. Use the <Link href="/routing">workbench</Link> to experiment without changing your routing configuration.</p>
          <Link className="text-link" href="/docs#replacement-rules">Read about replacement rules <ArrowRight /></Link>
        </div>
        <div className="command-stack">
          <Commands id="rewrite" title="Save and check a rule" text={'omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y" --id opus-trial\nomni route resolve "claude/opus/5.5/high/fast"'} />
          <Commands id="undo" title="Remove the trial rule" text="omni route replace remove opus-trial" />
        </div>
      </section>

      <section id="create" className="duo">
        <div className="story">
          <span className="kicker">Plugin creation</span>
          <h2>What if my tool has no plugin yet?</h2>
          <p>Check the <Link href="/plugins">marketplace</Link>, then use Omni 2.3 or later and Python 3.9+ to try a working offline reply. Edit <code>respond</code> in <code>integration.py</code> and update <code>plugin.toml</code>.</p>
          <p>The starter handles discovery, sessions and optional API keys. You decide whether to install or publish it.</p>
          <Link className="text-link" href="/docs/plugins">Build your plugin <ArrowRight /></Link>
          <Link className="text-link" href="/docs/plugins#publish">Publishing instructions <ArrowUpRight /></Link>
        </div>
        <Commands id="create-example" title="Test a new integration" text={'omni search my-plugin\nomni init my-plugin\n./my-plugin/omni-plugin --test "Hello"'} />
      </section>
      <div className="back-row">
        <Link className="text-link" href="/"><ArrowLeft /> Back to overview</Link>
        <Link className="omni-btn primary" href="/#get-started">Get started <ArrowRight /></Link>
      </div>
    </div>
  </div>
}
