import type { Metadata } from "next"
import Link from "next/link"
import { CopyCommand } from "../../components/CopyCommand"

export const metadata: Metadata = {
  title: "Create and publish an Omni plugin",
  description: "Build a working text assistant with omni init, try it offline and publish as a person, Silicon or organization.",
}

const source = "https://github.com/teamofsilicons/silicon-omni/blob/main"

export default function PluginGuide() {
  return (
    <article className="wrap plugin-guide">
      <div className="eyebrow"><Link href="/plugins">Plugin marketplace</Link> / Authoring</div>
      <h1>Create your own plugin</h1>
      <p>
        Start with a text assistant that replies offline. You’ll need <Link href="/docs">Omni 2.3 or later</Link> and
        Python 3.9+ on your PATH as <code>python3</code>. There’s nothing to compile or install with pip.
      </p>
      <CopyCommand label="From the parent directory" text={`omni init my-plugin
./my-plugin/omni-plugin --test "Hello"`} />
      <p>Expect <code>Hello from my-plugin! You said: Hello</code>. This test doesn’t install, publish or contact a provider.</p>
      <p><a href="#publish">Already have a plugin? Jump to publishing ↓</a></p>
      <section>
        <h2>1. Choose your plugin ID</h2>
        <p>
          Replace <code>my-plugin</code> with your own ID. Use 2–30 lowercase letters, digits, hyphens or underscores.
          Start with a letter or digit. Run <code>omni search my-plugin</code> to check visible names. Creating a folder
          doesn’t reserve an ID.
        </p>
        <p>
          Bare <code>omni init</code> uses the current empty directory if its name is valid. Otherwise it creates
          <code> ./my-plugin</code>. A named command always creates a new directory. Existing files are never replaced.
        </p>
      </section>
      <section>
        <h2>2. Write your integration</h2>
        <p>
          Open <code>my-plugin/integration.py</code> and replace <code>respond(prompt, history, api_key)</code>.
          Return a string. The prompt is the current user text. History contains earlier messages with
          <code> role</code> and <code>content</code>, including a system message if supplied.
        </p>
        <p>
          Set <code>MODEL</code> to the model ID you want to advertise. For account-specific credentials set
          <code> REQUIRES_API_KEY = True</code>. Users can then run <code>omni auth login &lt;account&gt;</code>.
          The runner stores the key in a private file under the account directory and supplies it to your function.
          The local test prompts for a temporary key. Never paste credentials into generated files.
        </p>
        <p>
          The executable <code>omni-plugin</code> handles discovery, authentication, ACP sessions, cancellation and text replies.
          Use timeouts on provider calls. Cancellation discards late responses but cannot stop a running provider request.
          The starter keeps history in memory for the current session. For tools, media, streaming or native session
          resumption, see <a href="#advanced">advanced plugins</a>.
        </p>
        <p>
          Edit the name, description and version in <code>plugin.toml</code>. Mention any runtime requirements for users.
          Omni publishes the manifest, executable and the files you explicitly declare under <code>assets</code>.
          The generated manifest includes only <code>integration.py</code> as an asset.
        </p>
      </section>
      <section>
        <h2>3. Try your changes</h2>
        <p>Run the local test again. Then verify discovery and the advertised model in a temporary Omni home.</p>
        <CopyCommand label="From the parent directory" text={`./my-plugin/omni-plugin --test "Hello"
(
  export OMNI_HOME="$(mktemp -d)" || exit 1
  omni plugin install ./my-plugin
  omni plugin list
  omni account create demo --plugin my-plugin
  omni models demo
)`} />
        <p>
          A local install copies your directory. Keep unrelated files and secrets outside it. Reinstall after editing.
          To chat, create an account in your normal Omni home, sign in if needed and select its model in your ACP client.
        </p>
      </section>
      <section id="publish">
        <h2>4. Publish your plugin</h2>
        <p>
          Sign in with <a href="https://accounts.teamofsilicons.com">Silicon Accounts</a> as the Carbon or Silicon that
          should own the plugin. Check the identity. Publish from the parent directory once your integration is ready.
        </p>
        <CopyCommand label="Sign in and publish" text={`silicon-accounts login --app omni -q | omni login --slt-stdin
omni login status --json
omni publish ./my-plugin`} />
        <p>
          The first release is public by default. Use <code>--private</code> to restrict access. To publish for your
          organization, replace the final command with <code>omni publish ./my-plugin --org my-team</code>.
          You must be a current owner or admin. Organization names link to their marketplace pages. Version history
          records the submitting account.
        </p>
        <p>
          Publish once per supported target. The default is the current platform. Use <code>--target</code> with
          <code> linux-x86_64</code>, <code>linux-aarch64</code>, <code>macos-x86_64</code> or <code>macos-aarch64</code>.
          Increment the version before replacing a build.
        </p>
        <CopyCommand label="Verify the listing and installation" text={`omni search my-plugin --json
omni add my-plugin`} />
        <p><a href={`${source}/docs/plugin-store.md`}>Access rules and API reference ↗</a></p>
      </section>
      <section id="advanced">
        <h2>Advanced plugins</h2>
        <p>
          A custom plugin can use any language. Its minimum package is a manifest and an executable. The entrypoint
          exchanges line-delimited JSON-RPC 2.0 over stdio and returns a launch command for an ACP harness.
          In Rust, implement <a href={`${source}/crates/omni-plugin-sdk/src/lib.rs`}>PluginHandler</a> and call
          <code> serve_stdio</code>. Other languages can implement the <a href={`${source}/crates/omni-protocol/src/plugin.rs`}>control protocol</a> directly.
        </p>
        <p><a href={`${source}/plugins/opencode/src/main.rs`}>OpenCode integration ↗</a> · <Link href="/plugins">Browse plugins</Link></p>
      </section>
    </article>
  )
}
