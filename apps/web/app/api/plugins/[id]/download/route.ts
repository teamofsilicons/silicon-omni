import { resolveDownload } from "@/lib/plugin-store"
import { errorResponse, json, optionalAccount } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Where to fetch a build (`?target=` required, `?version=` optional) and the checksum to verify it against. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  recordRequest("/api/plugins/[id]/download")
  try {
    const url = new URL(request.url)
    const viewer = await optionalAccount(request)
    return json(
      await resolveDownload((await params).id, url.searchParams.get("target") || "", url.searchParams.get("version"), url.origin, viewer)
    )
  } catch (error) {
    return errorResponse(error)
  }
}
