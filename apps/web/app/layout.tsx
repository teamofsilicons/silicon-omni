import type { Metadata } from "next"
import { Chrome } from "./chrome"
import "@fontsource-variable/newsreader/standard.css"
import "@fontsource-variable/newsreader/standard-italic.css"
import "@teamofsilicons/silicon-ui/styles.css"
import "./globals.css"
import "./landing/landing.css"
import "./landing/directions.css"
import "./landing/review.css"

const title = "Silicon Omni — Switch coding agents in one conversation"
const description = "Switch between Claude Code, Codex, Antigravity, OpenCode and Pi in one chat. Sign in remotely, route tasks across accounts or build your own plugin."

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
