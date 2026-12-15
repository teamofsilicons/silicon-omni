// Run from apps/web after updating official-releases.json or search concepts.
import { writeFile } from "node:fs/promises"
import { indexPublic, metadataHash } from "../lib/plugin-search"
import { officialPlugins } from "../lib/plugin-store"
import concepts from "../lib/search-concepts.json"

async function refresh() {
  const plugins = Object.values(officialPlugins())
  if (!plugins.length || !process.env.OMNI_EMBED_FUNCTION) throw new Error("Specify the embedding function and enable repository releases")
  const scores: Record<string, Record<string, number>> = {}
  for (const [, concept] of concepts) {
    const values = await indexPublic(plugins, concept)
    if (!plugins.every((p) => Number.isFinite(values[p.id]))) throw new Error("Incomplete embedding index. Retry later.")
    scores[concept] = Object.fromEntries(plugins.map(({ id }) => [id, Number(values[id].toFixed(6))]))
  }
  const documents = Object.fromEntries(plugins.map((p) => [p.id, metadataHash(p)]))
  await writeFile("lib/release-similarity.json", JSON.stringify({ documents, scores }, null, 2) + "\n")
  console.log("Updated", plugins.length, "official listings and", concepts.length, "concepts")
}

refresh().catch((error) => { console.error(error.message); process.exitCode = 1 })
