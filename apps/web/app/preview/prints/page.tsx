import type { Metadata } from "next"
import { SceneGrid } from "../silicons/SceneGrid"

export const metadata: Metadata = {
  title: "Orchestra & river · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function PrintGallery() {
  return <SceneGrid group="prints" />
}
