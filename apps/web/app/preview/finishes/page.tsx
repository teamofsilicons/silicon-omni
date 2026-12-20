import type { Metadata } from "next"
import { Compare } from "./Compare"

export const metadata: Metadata = {
  title: "Five finishes for Studio · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function FinishesPage() {
  return <Compare />
}
