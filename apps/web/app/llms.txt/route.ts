import { repository } from "@/lib/omni-setup"

export const dynamic = "force-static"

const origin = "https://omni.teamofsilicons.com"

export function GET() {
  const guide = `# Silicon Omni

> Omni connects an AI agent (a Silicon) to models and provider accounts through harness plugins. Your agent talks to Omni over the Agent Client Protocol (ACP) or the TypeScript SDK.

## Connect an agent

1. Work on the machine where the agent runs. Check \`omni --version\`. If missing, use the [setup guide](${origin}/#get-started) with the user's approval.
2. Check \`omni plugin list --json\` and \`omni account list\`. A fresh install has no plugins. Use \`omni search --json\` to browse the marketplace.
3. Confirm the plugin, publisher, prerequisites and account with the user before installation. Plugins run with the user's permissions. Reuse an existing installation where possible.
4. For example, for a new Codex setup with an unused account name, run \`omni add codex\`, \`omni account create work --plugin codex\` and \`omni auth methods codex\`.
5. Have the user run \`omni auth login work\` in their terminal. Keep keys, tokens, sign-in codes and redirect URLs out of chat and logs.
6. Check \`omni models work\`. If Omni is not running, start \`omni daemon\`. Use \`omni route resolve code\` or preview a model the account offers. This preview makes no model call.
7. Configure an ACP client to launch \`omni\` with the argument \`acp\`. A Node.js agent can use [OmniClient](${origin}/power-users#integrations) over the local socket. Use the provider accounts the user has approved.

## During a session

- Use round-robin across equally ranked accounts for new sessions. To use a specific account, pin an explicit account/model pair.
- If the user wants accounts to switch differently, show \`omni route switch list\` and let them choose. A custom rule can move a running session to another account between turns.
- To allow automatic model changes, provide an ordered list of approved models. On a rate limit, Omni can try another available account, then the configured fallbacks. If all options fail, report the error.
- To change models between turns, keep the same session ID. Omni shares relevant history with the next provider and omits private reasoning.
- Use \`omni limits\` for reported quotas. Session updates include tool calls and any thinking summaries the harness provides.

## Guides

- [Remote login](${origin}/power-users#remote-login)
- [Session activity and model changes](${origin}/power-users#activity)
- [Subscription sign-in for apps](${origin}/power-users#subscription)
- [Create a plugin for your own harness](${origin}/docs/plugins)
- [Model routing, SDK and ACP](${origin}/docs)
- [Source](${repository})
`
  return new Response(guide, { headers: { "Content-Type": "text/plain; charset=utf-8" } })
}
