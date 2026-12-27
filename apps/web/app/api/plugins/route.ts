import { listPlugins, summary } from "@/lib/plugin-store"
import { errorResponse, listing, optionalAccount } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Every public plugin, optionally filtered with `?q=`. Signed-in callers also see the private ones they can use. */
export async function GET(request: Request): Promise<Response> {
  recordRequest("/api/plugins")
  try {
    const query = new URL(request.url).searchParams.get("q") || ""
    const viewer = await optionalAccount(request)
    const { plugins, ranking, weak, degraded } = await listPlugins(query, viewer)
    return listing({ plugins: plugins.map(summary), ranking, weak, degraded }, viewer)
  } catch (error) {
    return errorResponse(error)
  }
}
