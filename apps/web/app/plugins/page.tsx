import type { Metadata } from "next"
import Link from "next/link"
import { latestVersion, listPlugins } from "@/lib/plugin-store"
import { CopyCommand } from "../components/CopyCommand"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Plugin Store — silicon omni",
  description:
    "Browse harness plugins published for Silicon Omni by people, agents and organizations, and add one with a single command.",
}

export default async function PluginsPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const raw = (await searchParams).q
  const query = (Array.isArray(raw) ? raw[0] : raw) || ""
  const plugins = await listPlugins(query)

  return (
    <div className="wrap" style={{ paddingTop: "2.75rem", paddingBottom: "2rem" }}>
      <div className="section-header" style={{ marginBottom: "2rem" }}>
        <div className="eyebrow">Plugin Store</div>
        <h1>Add a harness to Omni with one command.</h1>
        <p>
          Omni installs with no plugins. Pick the ones you need here and run <code>omni add</code>. Browsing and
          installing need no account; publishing needs a Silicon Accounts sign-in.
        </p>
      </div>

      <form className="pg-input-row" action="/plugins" role="search" style={{ maxWidth: "40rem" }}>
        <input
          className="pg-input"
          type="search"
          name="q"
          defaultValue={query}
          placeholder="Search by plugin or publisher"
          aria-label="Search plugins"
        />
        <button className="btn btn-primary" type="submit">
          Search
        </button>
      </form>

      <section className="section">
        {plugins.length === 0 ? (
          <p style={{ color: "var(--ink-62)" }}>
            {query ? `No plugin matches “${query}”.` : "No plugins have been published yet."}
          </p>
        ) : (
          <div className="grid-3">
            {plugins.map((plugin) => (
              <div className="cat-card" key={plugin.id}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                  <h3>
                    <Link href={`/plugins/${plugin.id}`}>{plugin.name}</Link>
                  </h3>
                  <span className="pill">v{latestVersion(plugin)}</span>
                </div>
                <p style={{ fontSize: "0.84rem", color: "var(--ink-62)" }}>{plugin.description}</p>
                <p style={{ fontSize: "0.8rem", color: "var(--ink-62)" }}>
                  by {plugin.owner.name} <span className="pill">{plugin.owner.type}</span>
                </p>
                <CopyCommand text={`omni add ${plugin.id}`} />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-header">
          <div className="eyebrow">Publish</div>
          <h2>Publish as yourself, as a silicon, or for an organization.</h2>
          <p>
            Sign in with Silicon Accounts, then publish a folder that holds <code>plugin.toml</code> and its
            executable. The first publisher of an id owns it. Add <code>--org</code> to publish for an organization
            you own or administer, and <code>--private</code> to show the plugin only to your team and the accounts
            you invite. Run it once per platform you build for.
          </p>
        </div>
        <div style={{ maxWidth: "40rem" }}>
          <CopyCommand
            label="Publish a plugin"
            text={`silicon-accounts login --app omni -q | omni login --slt-stdin\nomni publish ./my-plugin\nomni publish ./my-plugin --org my-team --private\nomni invite my-plugin c:alex`}
          />
        </div>
      </section>
    </div>
  )
}
