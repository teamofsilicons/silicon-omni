import type { Metadata } from "next"
import { Chrome } from "./chrome"
import "./globals.css"

export const metadata: Metadata = {
  title: "silicon omni — predictable 4-key model routing across every subscription",
  description:
    "Address any model by family, name, version, effort, and fast toggle across Claude Code, Codex, Antigravity, OpenCode, Pi, OpenRouter, and local weights. Automatic plan-tier ranking (20x > 10x > team > 1x > local > api), per-session round-robin, work categories with 3-way merge, replacement rules, and restart-from-start failover.",
  openGraph: {
    title: "silicon omni",
    description:
      "Predictable 4-key model addressing, subscription tier ranking, work categories, replacement rules, and pure ACP multi-harness orchestration.",
    siteName: "silicon omni",
    type: "website",
    url: "https://omni.teamofsilicons.com",
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Chrome>{children}</Chrome>
      </body>
    </html>
  )
}
