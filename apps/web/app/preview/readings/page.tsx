import type { Metadata } from "next"
import { Gallery } from "../openings/Gallery"
import "../openings/gallery.css"

export const metadata: Metadata = {
  title: "Five ways to read Omni · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function ReadingsPage() {
  return <Gallery section="readings" />
}
