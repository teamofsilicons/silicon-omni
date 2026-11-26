import { NextResponse } from "next/server"
import {
  CATEGORIES_REVISION,
  CATEGORIES_UPDATED_AT,
  DEFAULT_TIER_ORDER,
  PLUGINS_REGISTRY,
  UPSTREAM_CATEGORIES,
} from "@/lib/omni-data"

export const dynamic = "force-static"

export function GET() {
  return NextResponse.json(
    {
      schema: "silicon-omni/registry/v2",
      revision: CATEGORIES_REVISION,
      updatedAt: CATEGORIES_UPDATED_AT,
      addressing: {
        keys: ["family", "name", "version", "effort"],
        toggle: "fast",
        defaults: {
          version: "latest",
          effort: "medium",
          fast: "off",
        },
        examples: [
          "claude/opus/>4.5/high/fast",
          "claude/opus/latest/default/no",
          "claude opus 5.5 high fast",
          "gemini neon 4 medium",
        ],
      },
      defaultTierOrder: DEFAULT_TIER_ORDER,
      plugins: PLUGINS_REGISTRY,
      categories: UPSTREAM_CATEGORIES,
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=86400",
      },
    }
  )
}
