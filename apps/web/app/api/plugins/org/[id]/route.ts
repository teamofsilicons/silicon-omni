import { publisherCatalog, summary } from "@/lib/plugin-store"
import { errorResponse, json, optionalAccount } from "@/lib/store-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { organization, current, previous } = await publisherCatalog((await params).id, await optionalAccount(request))
    return json({ organization, plugins: current.map(summary), earlier_releases: previous.map(summary) })
  } catch (error) {
    return errorResponse(error)
  }
}
