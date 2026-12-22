import type { Metadata } from "next"
import { SceneGrid } from "../silicons/SceneGrid"

export const metadata: Metadata = {
  title: "Prism, five ways · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function PrismGallery() {
  return <SceneGrid group="prisms" />
}
