import type { Metadata } from "next"
import { Gallery } from "./Gallery"
import "./gallery.css"

export const metadata: Metadata = {
  title: "Ten ways to begin · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function OpeningsPage() {
  return <Gallery />
}
