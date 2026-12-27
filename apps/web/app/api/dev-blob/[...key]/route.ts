// Local development stand-in for S3 upload and download addresses. `devBlobPath` 404s unless OMNI_STORE_DIR is set off Vercel.
import { mkdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { devBlobPath } from "@/lib/plugin-store"
import { errorResponse, json } from "@/lib/store-auth"
import { recordRequest } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Context = { params: Promise<{ key: string[] }> }

export async function PUT(request: Request, { params }: Context): Promise<Response> {
  recordRequest("/api/dev-blob/[...key]")
  try {
    const file = devBlobPath((await params).key.join("/"))
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, Buffer.from(await request.arrayBuffer()), { flag: "wx" })
    return json({ ok: true })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function GET(_request: Request, { params }: Context): Promise<Response> {
  recordRequest("/api/dev-blob/[...key]")
  try {
    return new Response(await readFile(devBlobPath((await params).key.join("/"))), {
      headers: { "Content-Type": "application/gzip" },
    })
  } catch (error) {
    return errorResponse(error)
  }
}
