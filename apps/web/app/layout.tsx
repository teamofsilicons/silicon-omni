import type { Metadata } from "next"
import { Chrome } from "./chrome"
import "@teamofsilicons/silicon-ui/styles.css"
import "./globals.css"
import "./guides.css"
import "./landing/shell.css"

const title = "Silicon Omni — One agent, many models"
const description = "Connect your AI agent to the models, harnesses and subscriptions you choose. Omni tracks usage, rotates accounts and carries the conversation across models."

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
