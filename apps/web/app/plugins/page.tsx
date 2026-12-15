import type { Metadata } from "next"
import Link from "next/link"
import { listPlugins } from "@/lib/plugin-store"
import { pageViewer, PluginCards } from "./PluginCards"
import { CopyCommand } from "../components/CopyCommand"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Plugin marketplace — silicon omni",
  description: "Search public Omni plugins by name, publisher or capability. Install the harnesses you need on macOS and Linux.",
}

export default async function PluginsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const raw = (await searchParams).q
  const query = ((Array.isArray(raw) ? raw[0] : raw) || "").trim()
  const { plugins, ranking, weak, degraded } = await listPlugins(query, await pageViewer())
  const publishing = Boolean(process.env.SILICON_APP_SECRET || (!process.env.VERCEL && process.env.OMNI_STORE_DIR))

  return (
    <div className="wrap marketplace">
      <div className="section-header">
        <div className="eyebrow">Silicon Omni · Marketplace</div>
        <h1>Plugins</h1>
        <p>
          Omni starts with no plugins. Choose one below or run <code>omni search</code> in your terminal.
          Public plugins are available without sign-in.
        </p>
      </div>
      <form className="pg-input-row" action="/plugins" role="search">
        <input className="pg-input" type="search" name="q" defaultValue={query} key={query}
          placeholder="Search by name, capability or publisher" aria-label="Search plugins" maxLength={256} />
        <button className="btn btn-primary" type="submit">Search</button>
      </form>
      <div className="catalog-tools">
        <span>{plugins.length} {plugins.length === 1 ? "plugin" : "plugins"}
          {query && (ranking === "hybrid" ? " · Ranked by text and meaning" : " · Text matches")}
        </span>
        {query ? <Link href="/plugins">Clear search</Link> : <a href="#publish">Publish a plugin ↓</a>}
      </div>

      <section aria-label="Plugin results">
        {degraded && <p className="catalog-note">Some listings are temporarily unavailable. Please try again later.</p>}
        {weak && plugins.length > 0 && <p className="catalog-note">Only loosely related plugins found.</p>}
        {plugins.length === 0 ? (
          <p>{query ? `No plugin matches “${query}”. Try a different name or provider.` : "No plugins have been published yet."}</p>
        ) : (
          <PluginCards plugins={plugins} />
        )}
        <aside className={`create-plugin${weak || plugins.length === 0 ? " prominent" : ""}`}>
          <div>
            <p>Didn’t find what you were looking for?</p>
            <h3>Create your own plugin.</h3>
            <code>omni init my-plugin</code>
          </div>
          <Link className="btn btn-primary" href="/docs/plugins">Authoring guide</Link>
          <Link className="btn" href="/docs/plugins#publish">How to publish</Link>
        </aside>
        {plugins.length > 0 && <p className="catalog-note">Plugins run with your permissions. Check the publisher before installing.</p>}
      </section>

      <section id="publish" className="section section-grid">
        <div className="section-header">
          <div className="eyebrow">For developers</div>
          <h2>Publish a plugin</h2>
          <p>
            Run <code>omni init my-plugin</code> to start with a working offline reply. Replace <code>respond</code> in
            <code> integration.py</code> and update your description. The starter needs Python 3.9+ and no build step.
          </p>
          <p>Use <code>--private</code> to restrict access. Organization admins can publish with <code>--org</code>.</p>
          <Link href="https://github.com/teamofsilicons/silicon-omni/blob/main/docs/plugin-store.md">Publishing guide ↗</Link>
        </div>
        <div>
          {!publishing && <p className="catalog-note">Publisher sign-in is awaiting configuration on this server.</p>}
          <CopyCommand label="Try it locally" text={`omni init my-plugin\n./my-plugin/omni-plugin --test "Hello"`} />
          <CopyCommand label="Publish your integration"
            text={`silicon-accounts login --app omni -q | omni login --slt-stdin\nomni publish ./my-plugin`} />
        </div>
      </section>
    </div>
  )
}
