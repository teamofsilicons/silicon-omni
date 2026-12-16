import { ArrowDown, ArrowDownRight, ArrowRight, ArrowUpRight, ArrowBendDownRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Commands } from "./landing/Commands"
import { Copy } from "./landing/Copy"
import { PluginSelection } from "./landing/PluginRadio"
import { Features } from "./landing/Features"
import { Handoff, PluginSetup, Switches } from "./landing/Illustrations"

const repo = "https://github.com/teamofsilicons/silicon-omni"
const request = "Help me set up Silicon Omni using https://omni.teamofsilicons.com/#get-started. Check what’s already installed. Ask which coding agent I use before adding a plugin. Leave sign-in to me, then help me start a session."
const install = "curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash"

export default function HomePage() {
  return (
    <PluginSelection>
      <div className="omni-wrap console-intro">
        <section className="front">
          <div className="cover-copy">
            <a className="edition" href={repo + "/releases/latest"}><i aria-hidden /> Open source &nbsp; / &nbsp; v2.3.0</a>
            <h1>Many agents.<br /><em>One thread.</em></h1>
            <p>Switch between Claude Code, Codex, Antigravity, OpenCode and Pi in one chat.{" "}
              <span className="existing-choice">Or <Link href="/docs/plugins">build your own plugin</Link>.</span>
              <span className="custom-choice"><Link href="/docs/plugins">Build yours with omni init <ArrowUpRight aria-hidden size={16} /></Link></span>
            </p>
            <div className="cover-actions">
              <Copy text={request} label="Copy for your agent" target="agent-prompt" />
              <a href="#get-started">Set up manually <ArrowDown size={17} /></a>
            </div>
            <nav className="cover-links" aria-label="Explore Omni">
              <Link href="/plugins">All plugins</Link>
              <a href="#remote-login">Remote login</a>
              <a href="#features">More features</a>
            </nav>
          </div>
          <Switches />
        </section>
        <Handoff />
      </div>
      <Features />
      <section className="manual" id="get-started">
        <div className="omni-wrap manual-layout">
          <div className="manual-cover">
            <span className="index-tag">Quick start <ArrowDownRight /></span>
            <h2>From install<br />to first chat.</h2>
            <p>For macOS and Linux on x86-64 or ARM64. Choose your agent in step two.</p>
            <nav aria-label="Installation steps">
              <a href="#install">Install Omni</a>
              <a href="#choose">Choose a plugin</a>
              <a href="#connect">Connect your account</a>
              <a href="#session">Start a session</a>
            </nav>
            <a className="text-link" href="#for-agents">Prefer to ask your agent? <ArrowDown /></a>
          </div>
          <ol className="setup-list">
            <li id="install">
              <div><h3>Install Omni</h3><p>Run the installer in a terminal. It puts the CLI in <code>~/.local/bin</code>. Make sure that directory is on your PATH.</p>
                <a href={repo + "/releases/latest"} className="text-link">Download a release <ArrowUpRight /></a></div>
              <Commands id="install-omni" title="Terminal" text={install} />
            </li>
            <li id="choose">
              <div><h3>Choose a plugin</h3><p>A fresh install of Omni 2.3.0 has no plugins. Search the public catalog without signing in. Check the publisher before installing a plugin, which runs with your permissions.</p>
                <Link className="text-link" href="/plugins">Browse plugins <ArrowRight /></Link></div>
              <div className="command-stack">
                <Commands id="find-plugins" title="Browse available plugins" text="omni search" />
                <PluginSetup />
              </div>
            </li>
            <li id="connect">
              <div><h3>Connect your account</h3></div>
              <div className="custom-setup">
                <p>To try the starter in Omni, install your folder locally. Keep secrets and unrelated files out of it. Use an unused local account name such as <code>work</code>. The offline example needs no sign-in.</p>
                <Commands id="local-plugin" title="From the same parent folder" text={"omni plugin install ./my-plugin &&\n  omni account create work --plugin my-plugin"} />
                <p>If you enabled <code>REQUIRES_API_KEY</code>, run <code>omni auth login work</code> yourself before starting the daemon.</p>
              </div>
              <div className="provider-setup">
                <p>Sign in yourself using a method your plugin offers. Use the same account name as in step two. Keep keys, codes and sign-in links out of chat.</p>
                <Link className="text-link" href="/power-users#remote-login">Signing in on a remote machine? <ArrowRight /></Link>
                <Commands id="connect-account" title="Complete the prompts in your terminal" text="omni auth login work" />
              </div>
              <Commands id="run-daemon" title="Check models and leave the daemon running" text={"omni models work\nomni daemon"} />
            </li>
            <li id="session">
              <div><h3>Start a session</h3><p>Visit <a href="http://127.0.0.1:4242">127.0.0.1:4242</a> on the same computer. In <strong>Sessions</strong>, choose <strong>New Session</strong>, pick a project folder and a model, then ask your first question.</p>
                <p>To switch agents, set up a second plugin and account. When the current turn finishes, choose the other model in the same chat.</p></div>
              <div className="editor-tip"><h3>Already use an editor?</h3><p>In a client that supports Agent Client Protocol (ACP), set the command to <code>omni</code> and the argument to <code>acp</code>. The client launches <code>omni acp</code> to connect to the daemon.</p>
                <Link className="text-link" href="/docs#wire-protocol">Read the ACP guide <ArrowRight /></Link></div>
            </li>
          </ol>
        </div>
      </section>

      <section className="agent-share" id="for-agents">
        <div className="omni-wrap">
          <div className="share-title"><ArrowBendDownRight aria-hidden /><h2>Give your agent the setup link.</h2></div>
          <blockquote id="agent-prompt" tabIndex={-1}>{request}</blockquote>
          <div className="share-actions">
            <Copy target="agent-prompt" text={request} label="Copy for your agent" />
            <p>Paste this into your agent’s chat. Nothing is sent automatically.</p>
          </div>
          <div className="machine">
            <strong>For agents</strong>
            <p>If Omni is installed, run <code>omni --version</code> and <code>omni plugin list --json</code> first. Use <code>omni search --json</code> for discovery. Confirm the plugin and account with the user before making changes. Keep keys and sign-in codes out of chat.</p>
            <Link href="/docs">Read the docs <ArrowUpRight /></Link>
          </div>
        </div>
      </section>
    </PluginSelection>
  )
}
