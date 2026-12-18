import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import { Commands } from "../landing/Commands"

export function PluginGuide() {
  return <section className="story" id="create">
    <span className="kicker">Plugin development</span>
    <h2>Create your plugin.</h2>
    <p>Turn a task title into a branch name, right in your chat. You’ll edit one Python function. Omni handles discovery, sessions and sign-in.</p>

    <h3>Start with a working reply</h3>
    <p>Use Omni 2.3 or later and Python 3.9+. Run each command from the folder where you want to create <code>my-plugin</code>.</p>
    <Commands id="create-example" title="Create and test the starter" text={'omni init my-plugin &&\n  ./my-plugin/omni-plugin --test "Hello"'} />
    <p>You should see <code>Hello from my-plugin! You said: Hello</code>. This test runs offline.</p>

    <h3>Write your integration</h3>
    <p>In <code>my-plugin/integration.py</code>, replace only <code>respond</code>. Here we turn the prompt into lowercase words separated by hyphens.</p>
    <Commands id="plugin-respond" title="integration.py" text={'def respond(prompt, history, api_key):\n    return "-".join(prompt.lower().split())'} />
    <Commands id="plugin-test" title="Try a task title" text={'./my-plugin/omni-plugin --test "Fix checkout rounding"'} />
    <p>Expect <code>fix-checkout-rounding</code>. To call your own service, set <code>MODEL</code> to its model ID. If it needs a key, set <code>REQUIRES_API_KEY = True</code> and use the <code>api_key</code> argument.</p>

    <h3>Check that Omni can find it</h3>
    <p>Install a copy in a temporary Omni home. Your usual accounts stay untouched. Keep secrets out of the folder and reinstall after editing.</p>
    <Commands id="local-plugin" title="Check for demo/default" text={`(
  export OMNI_HOME="$(mktemp -d)" || exit 1
  omni plugin install ./my-plugin
  omni account create demo --plugin my-plugin
  omni models demo
)`} />

    <h3>Publish when you’re ready</h3>
    <p>Choose a unique plugin ID and check the name, version and files in <code>plugin.toml</code>. <Link href="/docs/plugins#publish">Sign in</Link> as a Carbon or Silicon and verify the account with <code>omni login status --json</code>.</p>
    <p>Your first release is public by default. Add <code>--private</code> to limit access. Owners and admins can add <code>--org my-team</code> with their organization’s ID to publish under its name.</p>
    <Commands id="plugin-publish" title="Publish to the marketplace" text="omni publish ./my-plugin" />
    <Link className="text-link" href="/docs/plugins">Plugin authoring guide <ArrowRight /></Link>
    <Link className="text-link" href="/plugins#publish">Marketplace publishing <ArrowUpRight /></Link>
  </section>
}
