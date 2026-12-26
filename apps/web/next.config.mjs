import { fileURLToPath } from "node:url"

export default {
  serverExternalPackages: ["@aws-sdk/client-s3", "@aws-sdk/s3-request-presigner", "@aws-sdk/client-lambda"],
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  turbopack: { root: fileURLToPath(new URL(".", import.meta.url)) },
  async redirects() {
    return [
      { source: "/preview/:id(studio|orbit|camp|glow|relay|keys)", destination: "/preview/passage", permanent: false },
    ]
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      ...["/categories.json", "/api/categories", "/registry.json", "/health"].map((source) => ({
        source,
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
          { key: "Cache-Control", value: "public, max-age=300, s-maxage=600, stale-while-revalidate=86400" },
        ],
      })),
      // No Cache-Control here: the answer depends on the question, so the route sets it.
      {
        source: "/choose.json",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
        ],
      },
      // Signed-out store pages are the same for everyone. A new publish shows within a minute.
      ...["/plugins", "/plugins/:path*"].map((source) => ({
        source,
        missing: [{ type: "header", key: "authorization" }],
        // Next.js overwrites Cache-Control on these pages, so this uses the header only Vercel reads.
        headers: [{ key: "Vercel-CDN-Cache-Control", value: "max-age=60" }],
      })),
    ]
  },
}
