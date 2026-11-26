import { NextResponse } from "next/server"
import { getUpstreamCategoriesPayload } from "@/lib/omni-data"

export const dynamic = "force-static"

export function GET() {
  return NextResponse.json(getUpstreamCategoriesPayload(), {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=86400",
    },
  })
}
