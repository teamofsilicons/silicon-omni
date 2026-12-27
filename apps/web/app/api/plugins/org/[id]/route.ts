import { publisherCatalog, summary } from "@/lib/plugin-store"
import { errorResponse, listing, optionalAccount } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  recordRequest("/api/plugins/org/[id]")
  try {
    const viewer = await optionalAccount(request)
    const { organization, current, previous } = await publisherCatalog((await params).id, viewer)
    return listing({ organization, plugins: current.map(summary), earlier_releases: previous.map(summary) }, viewer)
  } catch (error) {
    return errorResponse(error)
  }
}
