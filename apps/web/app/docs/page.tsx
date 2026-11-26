import type { Metadata } from "next"
import { DOC_SECTIONS } from "./content"
import { DocsView } from "./docs"

export const metadata: Metadata = {
  title: "Documentation — silicon omni",
  description:
    "Complete Silicon Omni v2 documentation: canonical 4-key + fast addressing, plan-tier ranking, round-robin, fallback lists, work categories with 3-way merge, replacement rules, OpenRouter/local policy, TypeScript SDK, ACP protocol, and CLI reference.",
}

export default function DocsPage() {
  return <DocsView sections={DOC_SECTIONS} />
}
