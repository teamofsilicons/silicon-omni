import type { Metadata } from "next"
import { Gallery } from "../openings/Gallery"
import "../openings/gallery.css"

export const metadata: Metadata = {
  title: "One Silicon. Many models. · Ten hero concepts",
  robots: { index: false, follow: false },
}

export default function RevealsPage() {
  return <Gallery section="reveals" />
}
