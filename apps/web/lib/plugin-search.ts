import { createHash } from "node:crypto"
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda"
import { aws, embeddingFunction } from "./marketplace-aws"
import type { Plugin } from "./plugin-store"
import concepts from "./search-concepts.json"
import releaseScores from "./release-similarity.json"

const lambda = embeddingFunction ? new LambdaClient({ ...aws, maxAttempts: 1 }) : undefined
const clean = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()

function publisher(plugin: Plugin) {
  const { owner } = plugin
  const profile = owner.type === "repository" ? owner.organization : owner
  return [profile.id, profile.name].join(" ")
}

// Only send fixed, public search concepts. Query text (including potential
// private names) is processed locally, even when the caller has signed in.
function conceptFor(query: string) {
  const words = ` ${clean(query)} `
  return concepts.find(([aliases]) => aliases.split("|").some((s) => words.includes(` ${s} `)))?.[1]
}

type Scores = Record<string, number>

function searchableMetadata(p: Plugin) {
  return { visibility: "public", id: p.id, name: p.name, description: p.description, publisher: publisher(p), terms: "" }
}

export function metadataHash(plugin: Plugin) {
  return createHash("sha256").update(JSON.stringify(searchableMetadata(plugin))).digest("hex")
}

export async function indexPublic(plugins: Plugin[], concept?: string): Promise<Scores> {
  if (!lambda || !embeddingFunction) return {}
  const docs = plugins.filter((p) => p.visibility !== "private").map(searchableMetadata)
  const scores: Scores = {}
  const signal = AbortSignal.timeout(4500)
  for (let start = 0; start < docs.length; start += 100) {
    try {
      const reply = await lambda.send(new InvokeCommand({
        FunctionName: embeddingFunction,
        Payload: Buffer.from(JSON.stringify({ documents: docs.slice(start, start + 100), concept })),
      }), { abortSignal: signal })
      if (reply.Payload && !reply.FunctionError) {
        const data = JSON.parse(Buffer.from(reply.Payload).toString())
        Object.assign(scores, data.scores)
      }
    } catch {
      // Search and publishing remain available on a timeout or exhausted budget.
      break
    }
  }
  return scores
}

export async function rankPlugins(visible: Plugin[], query: string) {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return { plugins: visible.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id)), ranking: "browse", weak: false }
  }
  const phrase = clean(needle)
  const exact = visible.some((p) => p.id === needle)
  const concept = conceptFor(needle)
  const scores: Scores = {}
  if (concept) {
    // Release metadata is public. Keep its precomputed cosine similarities
    // usable during a storage outage and for local browsing without credentials.
    const cached = (releaseScores.scores as Record<string, Scores>)[concept] ?? {}
    const fingerprints: Record<string, string> = releaseScores.documents
    const pending = visible.filter((plugin) => {
      if (plugin.visibility || !Object.hasOwn(cached, plugin.id) ||
          fingerprints[plugin.id] !== metadataHash(plugin)) return true
      scores[plugin.id] = cached[plugin.id]
      return false
    })
    Object.assign(scores, await indexPublic(pending, concept))
  }
  const semantic = Object.keys(scores).length > 0
  const best = Math.max(0, ...Object.values(scores))
  const tokens = phrase.split(" ").filter((s) => s.length > 2 && !["the", "for", "and", "with", "from", "that", "can", "use"].includes(s))
  const ranked = visible.map((plugin) => {
    const { id, name, description, owner } = plugin
    const text = [id, name, description, owner.id, owner.name, publisher(plugin)].join(" ").toLowerCase()
    const normalized = clean(text)
    const match = id === needle ? 10 : name.toLowerCase() === needle ? 8 :
      (id.startsWith(needle) || owner.id.toLowerCase() === needle || (owner.type === "repository" && owner.organization.id === needle)) ? 6 :
      text.includes(needle) || (phrase && normalized.includes(phrase)) ? 3 :
      tokens.length > 1 && tokens.every((word) => normalized.includes(word)) ? 1 : 0
    const similarity = scores[id] ?? 0
    if (exact && id !== needle) return { plugin, match: 0, similarity, related: false }
    // Exclude unrelated results even when every description mentions coding.
    const related = similarity >= Math.max(0.60, best - 0.045)
    return { plugin, match, similarity, related }
  }).filter(({ match, related }) => match || related)
  // Give exact IDs, names and publisher handles precedence. A passing
  // mention in a long description gets a small boost over semantic matches.
  const score = ({ match, similarity }: (typeof ranked)[number]) =>
    match >= 6 ? match : (similarity || (match ? 0.65 : 0)) + match * 0.01
  ranked.sort((a, b) => score(b) - score(a) || a.plugin.id.localeCompare(b.plugin.id))
  const weak = !ranked.some((item) => item.match >= 3 || item.similarity >= 0.7)
  return { plugins: ranked.map((item) => item.plugin), ranking: semantic ? "hybrid" : "text", weak }
}
