import Link from "next/link"
import { headers } from "next/headers"
import { latestVersion, organizationOf, type Plugin } from "@/lib/plugin-store"
import { optionalAccount } from "@/lib/store-auth"
import { CopyCommand } from "../components/CopyCommand"
import { OrganizationLogo } from "./OrganizationLogo"

// Never put a login token in a URL. Anonymous pages show public listings only.
export async function pageViewer() {
  const authorization = (await headers()).get("authorization")
  if (!authorization) return undefined
  return optionalAccount({ headers: new Headers({ authorization }) }).catch(() => undefined)
}

export function Publisher({ plugin }: { plugin: Plugin }) {
  const org = organizationOf(plugin)
  if (org) return (
    <Link className="publisher" href={`/plugins/org/${org.id}`}>
      <OrganizationLogo name={org.name} logo={org.logo_url} />
      <span><strong>{org.name}</strong><small>{org.id} · {plugin.owner.type === "repository" ? "Repository release" : "Organization"}</small></span>
    </Link>
  )
  const { owner } = plugin
  return (
    <span className="publisher">
      <span><strong>{owner.name}</strong><small>{owner.id} · {owner.type === "silicon" ? "Silicon" : "Carbon"}</small></span>
    </span>
  )
}

export function PluginCards({ plugins, showPublisher = true }: { plugins: Plugin[]; showPublisher?: boolean }) {
  return (
    <div className="grid-3">
      {plugins.map((plugin) => (
        <article className="cat-card" key={plugin.id}>
          <div className="catalog-title">
            <h3><Link href={`/plugins/${plugin.id}`}>{plugin.name}</Link></h3>
            <span className="pill">v{latestVersion(plugin)}</span>
          </div>
          {showPublisher && <Publisher plugin={plugin} />}
          {plugin.visibility === "private" && <span className="catalog-by">Private</span>}
          <p className="catalog-description">{plugin.description}</p>
          <CopyCommand text={`omni add ${plugin.id}`} />
        </article>
      ))}
    </div>
  )
}
