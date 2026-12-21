import type { Metadata } from "next"
import { SceneGrid } from "./SceneGrid"

export const metadata: Metadata = {
  title: "Five ways to power a Silicon · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function SceneGallery() {
  return <SceneGrid />
}
