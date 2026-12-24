import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { sdkCheckout, sdkInstall } from "@/lib/omni-setup"
import { Commands } from "../landing/Commands"
import { PluginGuide } from "./PluginGuide"
import { Failover } from "./Failover"

const title = "Power users — Silicon Omni"
const description = "Connect your Silicon to Omni, create a plugin for your own harness, switch models, follow usage, sign in remotely and offer subscription sign-in in your app."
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

const activity = `const stop = omni.onSessionUpdate(event => {
  if (event.sessionId !== sessionId) return
  const { sessionUpdate, content } = event.update
  if (sessionUpdate === "agent_thought_chunk" && content?.text) {
    showSummary(content.text)
  }
})
try {
  const turn = await omni.prompt(sessionId, "Review the changes.")
  if (turn.usage) showUsage(turn.usage)
} finally {
  stop()
}`

const signIn = `async function signIn(
  accountId: string,
  openUrl: (url: string) => Promise<void>,
  signal: AbortSignal,
) {
  const methods = await omni.authMethods("codex")
  const login = methods.find(m =>
    m.slot === "openai" && m.methodId === "oauth"
  )
  if (!login) throw new Error("Browser sign-in unavailable")

  const step = await omni.authStart(
    accountId, login.slot, login.methodId
  )
  if (step.kind === "done") return step.status
  if (step.kind !== "oauth") {
    await omni.authSubmit(accountId, step.step_id, { cancel: true })
    throw new Error("Expected a browser sign-in")
  }
  const result = await omni.completeOAuthStep(
    accountId, step, { openUrl, signal }
  )
  return result.status
}`

export default function PowerUsersPage() {
  return <div className="omni-site">
    <Failover />

    <div className="omni-wrap power-guide">
      <nav aria-label="Power user examples" className="recipe-links">
        <h2>Field guide</h2>
        <a href="#create">Create your plugin</a>
        <a href="#remote-login">Remote login</a>
        <a href="#accounts">Accounts &amp; limits</a>
        <a href="#activity">Session activity</a>
        <a href="#categories">Work categories</a>
        <a href="#fallback">Fallbacks</a>
        <a href="#pin">Account pinning</a>
        <a href="#fork">Session forks</a>
        <a href="#redirect">Model redirects</a>
        <a href="#integrations">Agents, editors &amp; SDK</a>
        <a href="#subscription">Sign-in for apps</a>
      </nav>
      <div className="recipes">
        <PluginGuide />
        <section id="remote-login">
          <div className="story">
            <span className="kicker">Remote login</span>
            <h2>How do I sign in on a server with no browser?</h2>
            <p>Connect to a trusted server over SSH or SSM. Run Omni there. This signs a coding account into its provider. <code>omni login</code> is for the plugin marketplace.</p>
            <p><strong>On the server</strong>, use an existing Codex account name or create an unused one like <code>devbox</code>. Check the installed plugin’s methods. Start device login and leave the terminal open.</p>
            <p><strong>On your laptop</strong>, verify the provider address shown in that terminal. Enter the one-time code on the provider’s page and approve only the request you started. Omni checks automatically. Press Ctrl+C in the terminal to cancel.</p>
            <p><strong>Back on the server</strong>, check the account and models. The dashboard can stay on loopback throughout. Keep codes, keys and redirect URLs out of chat, command arguments and logs.</p>
          </div>
          <div className="command-stack">
            <Commands id="device-setup" title="Only for a new Codex setup" text={"omni add codex\nomni account create devbox --plugin codex"} />
            <Commands id="device-methods" title="Inspect the plugin" text="omni auth methods codex" />
            <Commands id="device-login" title="Start login for the account" text="omni auth login devbox --slot openai --method device_code" />
            <Commands id="device-status" title="After approval" text={"omni auth status devbox\nomni models devbox"} />
          </div>
          <div className="story">
            <h3>What about my other plugins?</h3>
            <p>Use <code>omni auth methods</code> with a plugin ID, then <code>omni auth login</code> with the account name to choose interactively. Methods vary by plugin and provider.</p>
            <Link className="text-link" href="/docs#remote-auth">Compare sign-in methods <ArrowRight /></Link>
          </div>
          <dl className="providers">
            <dt>Codex and OpenCode</dt><dd>For an OpenAI subscription, both offer device codes. Other OpenCode providers may need API keys.</dd>
            <dt>Claude Code</dt><dd>If the browser can’t reach the server’s localhost callback, paste the final redirect URL or authorization code into your waiting Omni prompt.</dd>
            <dt>Antigravity</dt><dd>Open the Google sign-in link and return the authorization code to the waiting prompt for <code>agy</code>.</dd>
            <dt>Pi</dt><dd>Choose a provider such as OpenRouter and enter its API key at the secret prompt. Pi has no browser login in this plugin.</dd>
          </dl>
        </section>

        <section id="accounts">
          <div className="story">
            <span className="kicker">Multiple accounts</span>
            <h2>Can I use both subscriptions and see what’s left?</h2>
            <p>Create a separate local account for each subscription, even on the same plugin. Give each an unused name and sign in to each separately. This example adds a second Claude Code account with the plugin and its CLI already installed.</p>
            <p>If both accounts have the same tier and offer the same model, ask for the model by name, like <code>claude/opus</code>. Omni uses round-robin to give each account a turn starting new sessions. A session stays with that account while it’s among the best matches. If you change a category or add a better account, the session uses it from the next message. <Link href="#fallback">Add fallback models</Link> to give your agent more options.</p>
            <p>Run <code>omni limits</code> for all accounts or name one. Quota windows and reset times depend on what the provider reports. An empty result doesn’t mean unlimited usage.</p>
            <Link className="text-link" href="/docs#family-tiers">How Omni ranks account tiers <ArrowRight /></Link>
          </div>
          <div className="command-stack">
            <Commands id="second-account" title="Check names and create an account" text={"omni account list\nomni account create studio --plugin claude-code"} />
            <Commands id="second-login" title="Sign in to the second subscription" text="omni auth login studio" />
            <Commands id="account-limits" title="Compare usage" text={"omni limits\nomni limits studio"} />
          </div>
        </section>

        <section id="activity">
          <div className="story">
            <span className="kicker">Session activity</span>
            <h2>How do I follow my agent’s work and change models?</h2>
            <p>On the computer running Omni, open the <a href="http://127.0.0.1:4242">dashboard</a>. Check <strong>Overview</strong> for account limits. In <strong>Sessions</strong>, open a conversation to see tool calls, token usage and any thinking summaries the harness shares.</p>
            <p>Between turns, use the model picker below the message box. Omni sends relevant conversation history and tool results to the provider you choose. It leaves out private reasoning. The transcript stays on the machine running Omni.</p>
            <p>In an app, keep the same <code>sessionId</code> and call <code>setModel</code> with a model you can use. To display activity, supply your own <code>showSummary</code> and <code>showUsage</code> functions. The second example sends a prompt and may use your subscription.</p>
            <Link className="text-link" href="#integrations">Connect an OmniClient <ArrowRight /></Link>
          </div>
          <div className="command-stack">
            <Commands id="change-model" title="Switch an existing session to Astra" text={'await omni.setModel(sessionId, "gpt/astra")'} />
            <Commands id="watch-session" title="TypeScript · Follow one turn" text={activity} />
          </div>
        </section>

        <section id="categories">
          <div className="story">
            <span className="kicker">Work categories</span>
            <h2>Can I route by task instead of picking a model?</h2>
            <p>Compare the <code>code</code> and <code>research</code> categories. Each expands to an ordered list of models. Preview which of your accounts can serve them. With no matching account, the preview won’t select a target.</p>
            <p>Adjust the order in <strong>Routing</strong> in the dashboard. Use the category as the model in your app to follow that order as it changes.</p>
            <Link className="text-link" href="/docs#work-categories">Explore all categories <ArrowRight /></Link>
            <Link className="text-link" href="#redirect">Redirect a model <ArrowRight /></Link>
          </div>
          <div className="command-stack">
            <Commands id="task-preview" title="Preview two categories" text={"omni route categories\nomni route resolve code\nomni route resolve research"} />
            <Commands id="task-session" title="With a connected OmniClient" text={'await omni.createSession({\n  cwd: process.cwd(),\n  model: "code",\n})'} />
          </div>
        </section>

        <section id="fallback">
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

        <section id="pin">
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

        <section id="fork">
          <div className="story">
            <span className="kicker">Session forks</span>
            <h2>Can I try a second approach without losing the first?</h2>
            <p>List your sessions, then replace <code>checkout</code> with the session ID you want to branch from. Pick an unused ID for the fork. Open the new session under <strong>Sessions</strong> to try a different model or prompt.</p>
            <p>The fork copies conversation history. It still uses the same project files unless you pass <code>--cwd</code> with a different working directory.</p>
          </div>
          <Commands id="fork-example" title="Branch a conversation" text={"omni session list\nomni session inspect checkout\nomni session fork checkout --new-id checkout-alt"} />
        </section>

        <section id="redirect">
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

        <section id="integrations">
          <div className="story">
            <span className="kicker">Agents, editors &amp; SDK</span>
            <h2>How do I connect my Silicon to Omni?</h2>
            <p>Run Omni on the machine where your agent works. Your agent sends a request to Omni. Omni chooses an account and model from your route, then calls the harness through its <Link href="/plugins">plugin</Link>. You can also <Link href="#create">connect your own harness</Link>.</p>
            <p>Start <code>omni daemon</code> on your computer. In an Agent Client Protocol editor, add a custom agent with command <code>omni</code> and one argument, <code>acp</code>. The editor launches the process and speaks ACP over stdio.</p>
            <p>In a Node.js agent or app, use the <a href="https://github.com/teamofsilicons/silicon-omni/tree/main/sdk/ts">TypeScript SDK</a> to connect to the same daemon. Preview the route without sending a prompt. Once you’ve checked which accounts can handle the task, <Link href="#fallback">create a session</Link> and <Link href="#activity">follow the work</Link>.</p>
            <p>Open the <a href="http://127.0.0.1:4242">local dashboard</a> on that computer. Use <strong>Requests</strong> to inspect activity and <strong>Sessions</strong> to continue a conversation.</p>
            <Link className="text-link" href="/docs#typescript-sdk">SDK guide <ArrowRight /></Link>
            <Link className="text-link" href="/docs#wire-protocol">ACP reference <ArrowRight /></Link>
          </div>
          <div className="story">
            <p>From your Node.js project, check out the SDK in a sibling directory. If you already have the repository, skip the clone and adjust the paths. Build the SDK and keep the resulting <code>.tgz</code> file with your project.</p>
          </div>
          <Commands id="sdk-source" title="Get the SDK source" text={sdkCheckout} />
          <Commands id="sdk-install" title="Build and install the SDK" text={sdkInstall} />
          <Commands id="sdk-preview" title="TypeScript · Node.js 20+" text={`import { OmniClient } from "@teamofsilicons/omni-acp"

const omni = await OmniClient.connectSocket()
try {
  const models = await omni.listModels()
  const route = await omni.resolveRoute("code")
  console.log(models.length, route.matched)
} finally {
  omni.close()
}`} />
        </section>
        <section id="subscription">
          <div className="story">
            <span className="kicker">Subscription sign-in</span>
            <h2>Can people use their own subscription in my app?</h2>
            <p>Yes, when the plugin supports it. For example, a desktop app can let someone sign in to Codex with their own OpenAI account. Their browser opens the provider’s page and Omni handles the return to the app.</p>
            <p>Connect to <Link href="#integrations">the user’s Omni daemon</Link> and choose a Codex account they control. Call this function when they select sign-in. Pass the account ID, your app’s browser opener and a signal for cancellation. Check for <code>authenticated</code> before using that account.</p>
            <p>Keep accounts separate. To use only the account the person selected, <Link href="#pin">pin the session to that account</Link>. Other plugins may use a device code or a form. Only offer methods the plugin reports.</p>
            <Link className="text-link" href="/docs#remote-auth">Compare sign-in methods <ArrowRight /></Link>
          </div>
          <Commands id="app-login" title="Desktop app · Codex OAuth with a connected OmniClient" text={signIn} />
        </section>
      </div>
      <div className="back-row">
        <Link className="text-link" href="/"><ArrowLeft /> Back to overview</Link>
        <ButtonLink href="/#get-started">Get started <ArrowRight /></ButtonLink>
      </div>
    </div>
  </div>
}
