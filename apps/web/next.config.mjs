import { fileURLToPath } from "node:url"

export default {
  serverExternalPackages: ["@aws-sdk/client-s3", "@aws-sdk/s3-request-presigner", "@aws-sdk/client-lambda"],
  outputFileTracingRoot: fileURLToPath(new URL(".", import.meta.url)),
  turbopack: { root: fileURLToPath(new URL(".", import.meta.url)) },
  async redirects() {
    return [
      { source: "/preview/dials/:path*", destination: "/", permanent: false },
      { source: "/preview/finishes/:path*", destination: "/", permanent: false },
      { source: "/preview/readings/dial", destination: "/", permanent: false },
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
    ]
  },
}
