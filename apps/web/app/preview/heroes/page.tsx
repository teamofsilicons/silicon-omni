import type { Metadata } from "next"
import { Gallery } from "../openings/Gallery"
import "../openings/gallery.css"

export const metadata: Metadata = {
  title: "Ten heroes for Omni · Silicon Omni",
  robots: { index: false, follow: false },
}
export default function HeroesPage() {
  return <Gallery section="heroes" />
}
