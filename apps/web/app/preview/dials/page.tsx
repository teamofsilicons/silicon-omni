import type { Metadata } from "next"
import { Gallery } from "../openings/Gallery"
import "../openings/gallery.css"

export const metadata: Metadata = {
  title: "Six ways to turn the dial · Silicon Omni",
  robots: { index: false, follow: false },
}
export default function DialsPage() {
  return <Gallery section="dials" />
}
