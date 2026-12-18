import { ArrowRight, ArrowUpRight, Code, GitFork, Laptop, Path, PlugsConnected, TerminalWindow, Users } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"

const workflows = [
  [PlugsConnected, "Create your plugin", "Start with a working plugin, connect your tool and test it locally. Publish it when you’re ready.", "create"],
  [Users, "Accounts & limits", "Connect several subscriptions, check the limits each provider reports and choose which account takes over.", "accounts"],
  [Path, "Model routing", "Choose a model for each task, pin an account or redirect a request. Preview the route before you send a prompt.", "categories"],
  [GitFork, "Session forks", "Try two approaches to the same problem. Each branch keeps the conversation up to the point where you split it.", "fork"],
  [Code, "Editors & apps", "Use Omni in an ACP editor or connect your app with the TypeScript SDK. Follow each request in the dashboard.", "integrations"],
] as const

export function Features() {
  return <div className="omni-wrap capabilities">
    <section id="remote-login" className="remote feature-row">
      <div>
        <span className="index-tag">Remote login</span>
        <h2>Code on a server.<br />Sign in on your laptop.</h2>
        <p>When you work over SSH, you can leave the dashboard private. Sign-in methods vary by plugin.</p>
        <Link href="/power-users#remote-login" className="text-link">Follow the remote login guide <ArrowRight /></Link>
      </div>
      <ol aria-label="Example using a Codex account named devbox">
        <li>
          <TerminalWindow aria-hidden />
          <h3>On the server</h3>
          <p>Start device login for your Codex account. We use <code>devbox</code> here.</p>
          <pre><code>omni auth login devbox --slot openai --method device_code</code></pre>
        </li>
        <li>
          <Laptop aria-hidden />
          <h3>On your laptop</h3>
          <p>Enter the code on the provider’s verification page. Once you approve the request, the server finishes signing in.</p>
        </li>
      </ol>
    </section>
    <section className="workflows feature-row" id="features">
      <div>
        <span className="index-tag">Power users</span>
        <h2>How we work together.</h2>
        <p>We turn to different collaborators for a first draft, a second opinion and a review. In Omni, you can give each kind of work its own model and fallback.</p>
        <Link className="text-link" href="/power-users">Try the failover demo <ArrowRight /></Link>
      </div>
      <div>
        {workflows.map(([Icon, title, text, id]) =>
          <Link href={"/power-users#" + id} key={id}>
            <Icon aria-hidden /><div><h3>{title}</h3><p>{text}</p></div><ArrowUpRight aria-hidden />
          </Link>)}
      </div>
    </section>
  </div>
}
