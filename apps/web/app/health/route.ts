import { NextResponse } from "next/server"
import { CATEGORIES_REVISION } from "@/lib/omni-data"

export function GET() {
  return NextResponse.json(
    {
      ok: true,
      service: "omni.teamofsilicons.com",
      version: "2.0.0",
      categoriesRevision: CATEGORIES_REVISION,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
      },
    }
  )
}
