"use client"

import { Fragment, useEffect, useRef, type ReactNode } from "react"
import { ArrowUpRight, X } from "@phosphor-icons/react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import { Commands } from "./Commands"
import { Copy } from "./Copy"
import { agentRequest, installer, plugins, repository } from "./product"

// A plain fragment link is sufficient to reach either guide without JavaScript.
// With JS, use the browser's focus trap, Escape key and focus restoration.
function Sheet({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const panel = ref.current!
    function sync() {
      if (location.hash === "#" + id) {
        if (!panel.open) panel.showModal()
        panel.scrollTop = 0
      } else if (panel.open) panel.close()
    }
    sync()
    window.addEventListener("hashchange", sync)
    return () => {
      window.removeEventListener("hashchange", sync)
      panel.close()
    }
  }, [id])

  function close() {
    ref.current?.close()
    if (location.hash === "#" + id) history.replaceState(null, "", location.pathname + location.search)
  }

  return <dialog className="setup-sheet" ref={ref} id={id} aria-labelledby={id + "-title"}
    onCancel={close} onClick={e => { if (e.target === e.currentTarget) close() }}>
    <div>
      <div className="sheet-head">
        <h2 id={id + "-title"}>{title}</h2>
        <ButtonLink href="#start" size="sm" variant="ghost" aria-label="Close guide"
          onClick={e => { e.preventDefault(); close() }}><X size={20} aria-hidden /></ButtonLink>
      </div>
      {children}
    </div>
  </dialog>
}

export function Start() {
  return <>
    <Sheet id="get-started" title="Connect your agent to Omni">
      <p>Set up Omni where your agent runs, on macOS or Linux (ARM64 or x86-64). You can also <a href="#for-agents">ask your agent to help</a>.</p>
      <section>
        <h3>Install Omni</h3>
        <p>Run the installer in a terminal or <a href={repository + "/releases/latest"}>download a release</a>. Include <code>~/.local/bin</code> in your PATH.</p>
        <Commands id="install" title="Install the CLI" text={installer} />
      </section>
      <section>
        <h3>Choose a plugin</h3>
        <p>Omni starts with no plugins. Each plugin connects a harness, the software your agent uses to work with a model and its tools. Use <code>omni search</code> or <a href="/plugins">browse the marketplace</a>. Check the publisher first. Plugins run with your permissions.</p>
        <fieldset>
          <legend>Which plugin would you like to use?</legend>
          <div className="install-options">
            {plugins.map(({ id, name, cli }, i) => <Fragment key={id}>
              <input type="radio" name="plugin" id={"setup-" + id} defaultChecked={i === 0} />
              <label htmlFor={"setup-" + id}><Chip size={32} variant="ring">{name}</Chip></label>
              <div>
                <p><a href={"/plugins/" + id}>{name}</a> {cli
                  ? <>requires <code>{cli}</code> on your PATH.</>
                  : <>includes the Codex CLI.</>} If you already have a <code>work</code> account, use a new name throughout.</p>
                <Commands id={"add-" + id} title={"Add " + name} text={[
                  "omni add " + id, "omni plugin list", "omni account create work --plugin " + id, "omni auth methods " + id,
                ].join("\n")} />
              </div>
            </Fragment>)}
            <a href="/plugins">Any plugin <ArrowUpRight aria-hidden size={14} /></a>
          </div>
        </fieldset>
      </section>
      <section>
        <h3>Sign in and start the daemon</h3>
        <p>Follow the prompts in your terminal. Keep keys and sign-in codes out of chat. Working over SSH? <a href="/power-users#remote-login">Use remote login</a>.</p>
        <Commands id="login" title="Sign in if your plugin needs it" text="omni auth login work" />
        <Commands id="daemon" title="Check models and leave Omni running" text={"omni models work\nomni daemon"} />
      </section>
      <section>
        <h3>Connect your agent</h3>
        <p>In an agent that supports the Agent Client Protocol, set the command to <code>omni</code> and the argument to <code>acp</code>. Building your own Silicon? <a href="/power-users#integrations">Connect with the TypeScript SDK</a>.</p>
        <p>In a second terminal, preview how Omni would route a coding task. Choose a different category or model if none of your accounts match.</p>
        <Commands id="route-check" title="Preview without making a model call" text="omni route resolve code" />
        <p>In the <a href="http://127.0.0.1:4242">local dashboard</a> you can check usage and continue a session. To give your agent another option when an account hits a limit, <a href="/power-users#fallback">set up fallbacks</a>.</p>
      </section>
    </Sheet>
    <Sheet id="for-agents" title="Ask your agent to help">
      <p>Paste this request into the conversation with your agent.</p>
      <blockquote id="agent-prompt" tabIndex={-1}>{agentRequest}</blockquote>
      <Copy text={agentRequest} target="agent-prompt" label="Copy for your agent" />
      <section>
        <h3>Instructions for agents</h3>
        <p>Check for an existing installation with <code>omni --version</code>. If it’s installed, inspect <code>omni plugin list --json</code> and use <code>omni search --json</code> to find plugins.</p>
        <p>Confirm the plugin, publisher and account before making changes. Follow the <a href="#get-started">setup guide</a>. Leave sign-in to the user and keep credentials out of chat.</p>
        <p>Use <a href="/power-users#integrations">ACP or the SDK</a> to connect the agent. Run <code>omni route resolve code</code> or preview a model the user picked. Explain which accounts could receive the conversation before sending a prompt.</p>
        <a href="/llms.txt" type="text/plain">Read the plain-text guide <ArrowUpRight aria-hidden size={14} /></a>
        <a href="/docs">Open the docs <ArrowUpRight aria-hidden size={14} /></a>
      </section>
    </Sheet>
  </>
}
