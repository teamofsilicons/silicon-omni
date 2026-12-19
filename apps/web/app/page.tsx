import type { Metadata } from "next"
import { Landing } from "./landing/Landing"

export const metadata: Metadata = { alternates: { types: { "text/plain": "/llms.txt" } } }

export default function HomePage() {
  return <Landing design="passage" />
}
