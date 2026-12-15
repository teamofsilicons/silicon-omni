import { listPlugins, summary } from "@/lib/plugin-store"
import { errorResponse, json, optionalAccount } from "@/lib/store-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Every public plugin, optionally filtered with `?q=`. Signed-in callers also see the private ones they can use. */
export async function GET(request: Request): Promise<Response> {
  try {
    const query = new URL(request.url).searchParams.get("q") || ""
    const { plugins, ranking, weak, degraded } = await listPlugins(query, await optionalAccount(request))
    return json({ plugins: plugins.map(summary), ranking, weak, degraded })
  } catch (error) {
    return errorResponse(error)
  }
}
