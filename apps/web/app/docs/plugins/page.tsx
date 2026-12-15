import type { Metadata } from "next"
import Link from "next/link"
import { CopyCommand } from "../../components/CopyCommand"

export const metadata: Metadata = {
  title: "Create and publish an Omni plugin",
  description: "Package an executable, test your harness locally and publish it as a person, Silicon or organization.",
}

const source = "https://github.com/teamofsilicons/silicon-omni/blob/main"

export default function PluginGuide() {
  return (
    <article className="wrap plugin-guide">
      <div className="eyebrow"><Link href="/plugins">Plugin marketplace</Link> / Authoring</div>
      <h1>Create your own plugin</h1>
      <p>
        An Omni plugin connects a coding harness to Omni. If the harness already speaks Agent Client Protocol
        (ACP), the plugin can tell Omni how to launch it. Otherwise you’ll need a bridge that translates
        sessions, tool events and cancellations into ACP.
      </p>
      <p><a href="#publish">Already have a plugin? Jump to publishing ↓</a></p>
      <section>
        <h2>1. Prepare a folder</h2>
        <p>
          The smallest package has two files, <code>plugin.toml</code> and an executable. The executable can be
          a native binary or a script with a shebang and execute permission. A script needs its interpreter
          installed on each target machine.
        </p>
        <CopyCommand label="my-plugin/plugin.toml" text={`id = "my-plugin"
name = "My plugin"
version = "1.0.0"
description = "Describe what your harness can do."
entrypoint = "./my-harness"`} />
        <p>
          Choose a unique id of 2–30 lowercase letters, digits, hyphens or underscores, starting with a letter
          or digit. The default protocol version is 1. Include additional regular files with a top-level
          <code>assets = ["bin/helper"]</code> array. Use relative paths. Keep tokens and account files out of the package.
        </p>
      </section>
      <section>
        <h2>2. Connect the harness</h2>
        <p>
          Omni runs your executable from the plugin directory. Read one JSON-RPC 2.0 request per line on stdin.
          Write one response per line on stdout with the same request id and flush it. Send logs to stderr.
        </p>
        <p>
          In Rust, implement <a href={`${source}/crates/omni-plugin-sdk/src/lib.rs`}>PluginHandler</a> and call
          <code>serve_stdio</code>. The SDK handles dispatch, ping and default methods. Other languages can implement
          the <a href={`${source}/crates/omni-protocol/src/plugin.rs`}>control protocol</a> directly.
        </p>
        <ul>
          <li>Report harness health, available authentication methods and authentication status.</li>
          <li>Handle authentication start and submission. Keep credentials in the supplied account directory.</li>
          <li>Report models and usage limits, then return the ACP command and environment for <code>session/prepare_spawn</code>.</li>
        </ul>
        <p>
          See the <a href={`${source}/plugins/mock/src/main.rs`}>test fixture</a> for a complete example or
          the <a href={`${source}/plugins/opencode/src/main.rs`}>OpenCode integration</a> for a real ACP harness.
        </p>
      </section>
      <section>
        <h2>3. Test locally</h2>
        <p>Build the executable first. Use an isolated Omni home so you can check discovery without changing your accounts.</p>
        <CopyCommand label="From the parent directory" text={`chmod +x ./my-plugin/my-harness
(
  export OMNI_HOME="$(mktemp -d)"
  omni plugin install ./my-plugin
  omni plugin list
)`} />
        <p>Check that the plugin reports its health. Exercise authentication, model discovery and a real session before releasing.</p>
      </section>
      <section id="publish">
        <h2>4. Publish your plugin</h2>
        <p>
          Use Omni 2.2 or later and the <a href="https://accounts.teamofsilicons.com">Silicon Accounts</a> CLI.
          Sign in as the person or Silicon who should own the plugin id. Verify the identity before publishing.
        </p>
        <CopyCommand label="Sign in and publish" text={`silicon-accounts login --app omni -q | omni login --slt-stdin
omni login status --json
omni publish ./my-plugin`} />
        <p>
          The first publish is public by default. Add <code>--private</code> on that first command for a restricted
          release. Organization owners and admins can use <code>--org my-team</code>.
        </p>
        <p>
          A publish covers the current platform. Build for each additional target and use <code>--target</code> with
          <code>linux-x86_64</code>, <code>linux-aarch64</code>, <code>macos-x86_64</code> or <code>macos-aarch64</code>.
          A version and platform pair is immutable. Bump the version for updates.
        </p>
        <CopyCommand label="Verify the listing and installation" text={`omni search my-plugin --json
omni add my-plugin`} />
        <p><a href={`${source}/docs/plugin-store.md`}>Access rules and API reference ↗</a> · <Link href="/plugins">Browse plugins</Link></p>
      </section>
    </article>
  )
}
