import type { Metadata } from "next"
import { Chrome } from "./chrome"
import "./globals.css"
import "./landing/landing.css"

const title = "Silicon Omni — Switch coding agents in one conversation"
const description = "Use Claude Code, Codex and other coding agents in the same session. Choose your plugins, connect your accounts and switch models without starting over."

export const metadata: Metadata = {
  metadataBase: new URL("https://omni.teamofsilicons.com"),
  title,
  description,
  openGraph: { title, description, siteName: "Silicon Omni", type: "website" },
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
