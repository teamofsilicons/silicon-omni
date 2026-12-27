import { errorResponse, exchangeSlt, json, readJson } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/** `omni login`: trade a one-time Silicon Login Token for a short Omni session. */
export async function POST(request: Request): Promise<Response> {
  recordRequest("/api/auth/slt")
  try {
    return json(await exchangeSlt((await readJson(request)).slt))
  } catch (error) {
    return errorResponse(error)
  }
}
