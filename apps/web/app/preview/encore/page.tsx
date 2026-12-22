import type { Metadata } from "next"
import { SceneGrid } from "../silicons/SceneGrid"

export const metadata: Metadata = {
  title: "Encore · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function EncoreGallery() {
  return <SceneGrid group="encore" />
}
