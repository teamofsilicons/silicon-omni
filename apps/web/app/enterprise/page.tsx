import type { Metadata } from "next"
import Link from "next/link"
import { ArrowRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Greenhouse } from "../landing/chapters/Chapters"
import { Commands } from "../landing/Commands"
import "./enterprise.css"

const title = "Enterprise — Silicon Omni"
const description = "Run Silicon Omni on your own machines, keep work on company accounts and share private plugins with your organization."
export const metadata: Metadata = {
  title, description, openGraph: { title, description, siteName: "Silicon Omni", type: "website" },
}

export default function EnterprisePage() {
  return <div className="omni-site">
    <section className="enterprise-hero omni-wrap">
      <h1>Your company’s agents, <span>on your company’s ground.</span></h1>
      <p>Omni sits between your agents and the models your company pays for. You choose the machines it runs on and the accounts it uses.</p>
      <div>
        <ButtonLink href="/#get-started">Get started</ButtonLink>
        <ButtonLink href="/docs" variant="secondary">Read the docs</ButtonLink>
      </div>
      <Greenhouse />
    </section>
    <div className="recipes omni-wrap enterprise-guide">
      <section id="data">
        <div className="story">
          <h2>Your history stays on your machine.</h2>
          <p>Omni saves session history in files that only the user running it can read. Each account keeps its credentials apart from the others. The dashboard answers only to that machine unless you change its address.</p>
          <p>Prompts still go to the providers in your route, so list only the ones your company has approved.</p>
          <Link className="text-link" href="/power-users#fallback">Set the order <ArrowRight /></Link>
        </div>
      </section>
      <section id="accounts">
        <div className="story">
          <h2>Keep work on a company account.</h2>
          <p>Pin a session to one account and model, with no fallbacks. Omni has no other account to try, so that session never moves to a personal one.</p>
          <Link className="text-link" href="/power-users#pin">Pin an account <ArrowRight /></Link>
        </div>
        <Commands id="company-account" title="Check the target" text={'omni models work\nomni route resolve "work/gpt-6.3-astra"'} />
      </section>
      <section id="plugins">
        <div className="story">
          <h2>Share plugins inside your organization.</h2>
          <p>Owners and admins can publish a private plugin for your organization. Its current members can find and install it. Nobody else sees it unless you invite them.</p>
          <Link className="text-link" href="/docs/plugins">Build and publish a plugin <ArrowRight /></Link>
        </div>
        <Commands id="company-plugin" title="Publish for your organization" text="omni publish ./team-tool --org my-team --private" />
      </section>
      <section id="servers">
        <div className="story">
          <h2>Sign in on servers without a browser.</h2>
          <p>Each machine keeps its own accounts, plugins and routing. Start the login on the server, then approve it from your laptop.</p>
          <Link className="text-link" href="/power-users#remote-login">Follow the remote login guide <ArrowRight /></Link>
        </div>
        <Commands id="company-server" title="On each server" text={"omni add codex\nomni account create work --plugin codex\nomni auth login work --slot openai --method device_code"} />
      </section>
    </div>
  </div>
}
