import { getPlugin, publicView } from "@/lib/plugin-store"
import { errorResponse, listing, optionalAccount } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** One plugin with all of its published versions. Private plugins need a signed-in caller with access. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  recordRequest("/api/plugins/[id]")
  try {
    const viewer = await optionalAccount(request)
    return listing(publicView(await getPlugin((await params).id, viewer)), viewer)
  } catch (error) {
    return errorResponse(error)
  }
}
