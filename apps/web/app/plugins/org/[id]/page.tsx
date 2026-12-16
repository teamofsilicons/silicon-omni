import Link from "next/link"
import { notFound } from "next/navigation"
import { publisherCatalog } from "@/lib/plugin-store"
import { StoreError } from "@/lib/store-auth"
import { OrganizationLogo } from "../../OrganizationLogo"
import { pageViewer, PluginCards } from "../../PluginCards"

export const dynamic = "force-dynamic"
export const metadata = { title: "Organization plugins — Silicon Omni" }

export default async function OrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  const { organization, current, previous } = await publisherCatalog((await params).id, await pageViewer()).catch((error) => {
    if (error instanceof StoreError && error.status === 404) notFound()
    throw error
  })
  return (
    <div className="wrap marketplace">
      <Link href="/plugins">← All plugins</Link>
      <header className="publisher publisher-header">
        <OrganizationLogo name={organization.name} logo={organization.logo_url} />
        <div><h1>{organization.name}</h1><small>{organization.id} · Organization</small></div>
      </header>
      {current.length > 0 && <section>
        <h2>Published plugins</h2>
        <PluginCards plugins={current} showPublisher={false} />
      </section>}
      {previous.length > 0 && <section className="previous-releases">
        <h2>Earlier repository releases</h2>
        <p>These plugins were released through the project repository. They haven’t been published through the organization’s marketplace account yet.</p>
        <PluginCards plugins={previous} showPublisher={false} />
      </section>}
    </div>
  )
}
