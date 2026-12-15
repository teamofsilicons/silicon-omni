import { ArrowDown, ArrowRight, ArrowUpRight, CheckCircle, GithubLogo } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Commands } from "./landing/Commands"
import { Copy } from "./landing/Copy"
import { HandoffCards, HandoffExample, Lake } from "./landing/Illustrations"

const repo = "https://github.com/teamofsilicons/silicon-omni"
const request = "Help me set up Silicon Omni using https://omni.teamofsilicons.com/#get-started. Check what’s already installed. Ask which coding agent I use before adding a plugin. Leave sign-in to me, then help me start a session."
const install = "curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash"

export default function HomePage() {
  return (
    <div className="omni-site">
      <section className="omni-hero">
        <Lake />
        <div className="hero-message">
          <a href={repo} className="source-link"><GithubLogo weight="fill" size={18} aria-hidden /> Open source on GitHub <ArrowUpRight size={14} aria-hidden /></a>
          <h1>Switch agents. Keep the thread.</h1>
          <p>Use Claude Code, Codex and more in one chat. Silicon Omni lets you switch coding agents without explaining the task again.</p>
          <div className="hero-ctas">
            <a className="omni-btn primary" href="#get-started">Get started <ArrowDown aria-hidden /></a>
            <Copy text={request} label="Copy for your agent" target="agent-prompt" />
          </div>
        </div>
        <HandoffCards />
      </section>

      <section className="omni-wrap duo" aria-labelledby="demo">
        <div className="story">
          <span className="kicker">Try a handoff</span>
          <h2 id="demo">Who picks up the next turn?</h2>
          <ul className="checkpoints">
            <li><CheckCircle /><div><h3>Start with a question</h3><p>Claude Code finds a bug in the checkout total. The diagnosis stays in your Omni session.</p></div></li>
            <li><CheckCircle /><div><h3>Choose who fixes it</h3><p>Switch between Codex and Claude Code in the example. Both can see what you asked and what the first agent found.</p></div></li>
            <li><CheckCircle /><div><h3>Use your own accounts</h3><p>Omni keeps the transcript on your computer and shares relevant history with the provider you choose. Each account signs in separately.</p></div></li>
          </ul>
          <Link className="text-link" href="/power-users">Explore Power users <ArrowRight /></Link>
        </div>
        <HandoffExample />
      </section>

      <section id="get-started" className="setup-band">
        <div className="omni-wrap">
          <span className="kicker">Get started</span>
          <h2>Run your first session.</h2>
          <p className="section-intro">Omni runs on macOS and Linux, on x86-64 and ARM64. The steps below use Codex as an example.</p>
          <ol className="setup-list">
            <li>
              <div><h3>Install Omni</h3><p>Run the installer in a terminal. It puts the CLI in <code>~/.local/bin</code>. Make sure that directory is on your PATH.</p>
                <a href={repo + "/releases/latest"} className="text-link">Download a release <ArrowUpRight /></a></div>
              <Commands id="install-omni" title="Terminal" text={install} />
            </li>
            <li>
              <div><h3>Choose a plugin</h3><p>A fresh install of Omni 2.3 has no plugins. Search the public catalog without signing in. Check the publisher before installing a plugin, which runs with your permissions.</p>
                <Link className="text-link" href="/plugins">Browse plugins <ArrowRight /></Link></div>
              <div className="command-stack">
                <Commands id="find-plugins" title="Browse available plugins" text="omni search" />
                <Commands id="add-plugin" title="Install Codex and check installed plugins" text={"omni add codex\nomni plugin list"} />
              </div>
            </li>
            <li>
              <div><h3>Connect your account</h3><p>Give your Codex account a local name such as <code>work</code>. Complete provider sign-in yourself. Check the available models, then leave the daemon running.</p></div>
              <Commands id="connect-account" title="Set up a new account" text={"omni account create work --plugin codex\nomni auth login work\nomni models work\nomni daemon"} />
            </li>
            <li>
              <div><h3>Open the dashboard</h3><p>Visit <a href="http://127.0.0.1:4242">127.0.0.1:4242</a> on the same computer. In <strong>Sessions</strong>, choose <strong>New Session</strong>, pick a project folder and a model, then ask your first question.</p>
                <p>To switch agents, set up a second plugin and account. When the current turn finishes, choose the other model in the same chat.</p></div>
              <div><h3>Already use an editor?</h3><p>In a client that supports Agent Client Protocol (ACP), set the command to <code>omni</code> and the argument to <code>acp</code>. The client launches <code>omni acp</code> to connect to the daemon.</p>
                <Link className="text-link" href="/docs#wire-protocol">Read the ACP guide <ArrowRight /></Link></div>
            </li>
          </ol>
        </div>
      </section>

      <section className="omni-wrap duo agent-share" id="for-agents">
        <div className="story">
          <span className="kicker">Share with your agent</span>
          <h2>Want help setting up?</h2>
          <p>Copy this request into your agent’s chat. It includes the link to these instructions. Nothing is sent automatically.</p>
          <Copy target="agent-prompt" text={request} label="Copy for your agent" />
        </div>
        <div>
          <blockquote id="agent-prompt" tabIndex={-1}>{request}</blockquote>
          <p><strong>For agents</strong> — Run <code>omni --version</code> and <code>omni plugin list --json</code> first if Omni is installed. Use <code>omni search --json</code> for discovery. Confirm the plugin and account with the user before making changes. Keep keys and sign-in codes out of chat.</p>
          <Link href="/docs" className="text-link">Read the documentation <ArrowRight /></Link>
        </div>
      </section>
    </div>
  )
}
