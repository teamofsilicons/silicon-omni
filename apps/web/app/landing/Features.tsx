import { ArrowDownRight, ArrowRight, ArrowUpRight, Laptop, TerminalWindow } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"

const workflows = [
  ["Accounts & limits", "Connect multiple subscriptions. Check the limits each provider reports and choose which account takes over when one runs out.", "accounts"],
  ["Model routing", "Pin a model, route by task like code or research, or redirect requests with a rule. Preview the result before sending a prompt.", "categories"],
  ["Sessions & forks", "Pick up a chat in the dashboard or fork the conversation to try two solutions from the same starting point.", "fork"],
  ["Editors & apps", "Use Omni from an ACP editor or build a custom workflow with the TypeScript SDK. Inspect requests in the dashboard.", "integrations"],
] as const

export function Features() {
  return <>
    <section id="remote-login" className="remote">
      <div className="omni-wrap">
        <div>
          <span className="index-tag">Remote login <ArrowDownRight /></span>
          <h2>Code on a server.<br />Sign in on your laptop.</h2>
          <p>Working over SSH on a machine with no browser? Connect a provider account without exposing the dashboard. Each plugin offers its own sign-in options.</p>
          <Link href="/power-users#remote-login" className="text-link">Follow the remote login guide <ArrowRight /></Link>
        </div>
        <ol aria-label="Example using a Codex account named devbox">
          <li>
            <TerminalWindow aria-hidden />
            <h3>On the server</h3>
            <p>Start device login. Here the Codex account is named <strong>devbox</strong>.</p>
            <code>omni auth login devbox --slot openai --method device_code</code>
          </li>
          <li>
            <Laptop aria-hidden />
            <h3>On your laptop</h3>
            <p>Open the provider’s verification page and enter the code there. Approve your request and the server finishes signing in.</p>
          </li>
        </ol>
      </div>
    </section>
    <section className="omni-wrap workflows" id="features">
      <div>
        <span className="index-tag">Inside Omni <ArrowDownRight /></span>
        <h2>One place for <br />your agents.</h2>
        <Link className="text-link" href="/power-users">Try the failover demo <ArrowRight /></Link>
      </div>
      <div>
        {workflows.map(([title, text, id]) =>
          <Link href={"/power-users#" + id} key={id}><h3>{title}</h3><p>{text}</p><ArrowUpRight aria-hidden /></Link>)}
      </div>
    </section>
  </>
}
