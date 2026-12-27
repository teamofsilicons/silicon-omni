import { statfs } from "node:fs/promises"
import os from "node:os"
import { NextResponse } from "next/server"
import { CATEGORIES_REVISION } from "@/lib/omni-data"
import { requestMetrics } from "@/lib/health-metrics"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function storage() {
  try {
    const stats = await statfs(process.cwd())
    const blockSize = Number(stats.bsize)
    const total = Number(stats.blocks) * blockSize
    const free = Number(stats.bfree) * blockSize
    return { used_bytes: Math.max(0, total - free), total_bytes: total }
  } catch {
    return { used_bytes: null, total_bytes: null }
  }
}

export async function GET() {
  const metrics = requestMetrics()
  return NextResponse.json(
    {
      status: "ok",
      service: "silicon-omni",
      uptime_seconds: Math.floor((Date.now() - metrics.startedAt) / 1000),
      memory: { used_bytes: process.memoryUsage().rss, total_bytes: os.totalmem() },
      storage: await storage(),
      requests_total: metrics.requestsTotal,
      requests_by_endpoint: metrics.requestsByEndpoint,
      process: { pid: process.pid },
      categoriesRevision: CATEGORIES_REVISION,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
      },
    }
  )
}
