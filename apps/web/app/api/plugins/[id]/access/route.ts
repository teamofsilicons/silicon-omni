import { updateAccess } from "@/lib/plugin-store"
import { errorResponse, json, readJson, requireAccount } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** Owner only: `{invite?: [...], remove?: [...]}` changes who may use a private plugin; an empty body reads the list. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  recordRequest("/api/plugins/[id]/access")
  try {
    const viewer = await requireAccount(request)
    return json(await updateAccess((await params).id, await readJson(request), viewer))
  } catch (error) {
    return errorResponse(error)
  }
}
