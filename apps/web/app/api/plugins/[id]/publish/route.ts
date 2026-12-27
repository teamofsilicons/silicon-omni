import { beginPublish, completePublish, publicView } from "@/lib/plugin-store"
import { errorResponse, json, readJson, requireAccount } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
// Allow time for Accounts, Organizations and storage verification.
export const maxDuration = 60

type Context = { params: Promise<{ id: string }> }

/** Signed in only. Step 1: get an upload address for one build. */
export async function POST(request: Request, { params }: Context): Promise<Response> {
  recordRequest("/api/plugins/[id]/publish")
  try {
    const viewer = await requireAccount(request)
    return json(await beginPublish((await params).id, await readJson(request), viewer, new URL(request.url).origin))
  } catch (error) {
    return errorResponse(error)
  }
}

/** Signed in only. Step 2: after uploading, verify the archive and list the build. */
export async function PUT(request: Request, { params }: Context): Promise<Response> {
  recordRequest("/api/plugins/[id]/publish")
  try {
    const viewer = await requireAccount(request)
    return json(publicView(await completePublish((await params).id, await readJson(request), viewer)))
  } catch (error) {
    return errorResponse(error)
  }
}
