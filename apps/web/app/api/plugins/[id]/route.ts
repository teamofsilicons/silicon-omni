import { getPlugin, publicView } from "@/lib/plugin-store"
import { errorResponse, json, optionalAccount } from "@/lib/store-auth"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** One plugin with all of its published versions. Private plugins need a signed-in caller with access. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    return json(publicView(await getPlugin((await params).id, await optionalAccount(request))))
  } catch (error) {
    return errorResponse(error)
  }
}
