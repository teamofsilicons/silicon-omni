import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { cache } from "react"
import { compareVersions, getPlugin, latestVersion } from "@/lib/plugin-store"
import { StoreError } from "@/lib/store-auth"
import { Publisher, pageViewer } from "../PluginCards"
import { CopyCommand } from "../../components/CopyCommand"

export const dynamic = "force-dynamic"

type Props = { params: Promise<{ id: string }> }

const load = cache(async (id: string) =>
  getPlugin(id, await pageViewer()).catch((error) => {
    if (error instanceof StoreError && error.status === 404) notFound()
    throw error
  })
)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const plugin = await load((await params).id)
  return { title: `${plugin.name} — Silicon Omni plugin`, description: plugin.description }
}

export default async function PluginPage({ params }: Props) {
  const plugin = await load((await params).id)
  const versions = Object.keys(plugin.versions).sort(compareVersions).reverse()

  return (
    <div className="wrap" style={{ paddingTop: "2.75rem", paddingBottom: "2rem" }}>
      <div className="section-header" style={{ marginBottom: "1.5rem" }}>
        <div className="eyebrow">
          <Link href="/plugins">Plugin marketplace</Link> · {plugin.id}
        </div>
        <h1>{plugin.name}</h1>
        <p>{plugin.description}</p>
        <Publisher plugin={plugin} />
        {plugin.owner.type === "repository" && <p className="catalog-note">Originally released by {plugin.owner.id}.</p>}
      </div>

      <div style={{ maxWidth: "34rem" }}>
        <CopyCommand text={`omni add ${plugin.id}`} />
      </div>
      <p style={{ marginTop: "0.9rem", fontSize: "0.84rem", color: "var(--ink-62)", maxWidth: "40rem" }}>
        A plugin is a program that runs on your machine with your permissions. Add plugins only from publishers you
        trust.
      </p>

      <section className="section">
        <div className="section-header">
          <div className="eyebrow">Versions</div>
          <h2>Latest release · v{latestVersion(plugin)}</h2>
          <p>
            Pin a version with <code>omni add {plugin.id}@&lt;version&gt;</code>.
          </p>
        </div>
        <div className="docs-table-wrap">
          <table className="docs-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Published</th>
                <th>By</th>
                <th>Platforms</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((version) => {
                const entry = plugin.versions[version]
                return (
                  <tr key={version}>
                    <td className="mono" style={{ color: "var(--ink)" }}>
                      {version}
                    </td>
                    <td>{entry.published_at.slice(0, 10)}</td>
                    <td className="mono">{entry.published_by.type === "repository" ? "Repository" : entry.published_by.id.startsWith("si:") ? "Silicon" : "Carbon"} · {entry.published_by.id}</td>
                    <td>
                      {Object.entries(entry.targets).map(([target, build]) => (
                        <span className="pill" key={target} style={{ marginRight: "0.35rem" }}>
                          {target} · {(build.size / 1048576).toFixed(1)} MiB
                          {build.published_by && build.published_by.id !== entry.published_by.id && ` · ${build.published_by.id}`}
                        </span>
                      ))}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
