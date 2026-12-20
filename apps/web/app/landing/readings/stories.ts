import type { ReadingStyle } from "./index"

// Each stop completes a thought. Editing a sentence also updates the count,
// the accessible slider value and the words that move together on the page.
type Picture = "agent" | "brain" | "models" | "limit" | "context" | "harness" | "remote" | "omni" | "usage"
type Phrase = { text: string; accent?: string } & (
  | { picture: Picture; word: string; example: string }
  | { picture?: never; word?: never; example?: never }
)
const stories: Record<ReadingStyle, Phrase[]> = {
  inline: [
    { text: "You bring your agent.", example: "You bring your assistant.", picture: "agent", word: "agent" },
    { text: "Silicon Omni provides the brain.", example: "Silicon Omni connects Claude Opus.", picture: "brain", word: "brain", accent: "Silicon Omni" },
    { text: "You choose the models it can use." },
    { text: "Start a conversation with one model and switch to another halfway through.", example: "Draft a plan with one model and ask another to review it.", picture: "context", word: "conversation" },
    { text: "Omni passes along the parts of the conversation the next model needs." },
    { text: "If an account hits its limit, Omni can try another one.", example: "When work reaches its daily limit, Omni tries your backup account.", picture: "limit", word: "limit" },
    { text: "You can pick a backup model, too." },
    { text: "Open the dashboard to see which model answered and how many tokens it used.", example: "Open the dashboard and see that Opus used 812 input and 114 output tokens.", picture: "usage", word: "dashboard" },
  ],
  lens: [
    { text: "Silicon Omni lets you change your agent’s brain.", example: "Silicon Omni lets your agent switch to Sonnet.", picture: "brain", word: "brain", accent: "agent’s brain." },
    { text: "Switch models mid-conversation." },
    { text: "One model can draft a letter.", example: "Claude Opus drafts your launch announcement.", picture: "models", word: "model" },
    { text: "Another can check the facts." },
    { text: "Omni shares the relevant history with the next model.", example: "Omni passes your original draft to the next model.", picture: "context", word: "history" },
    { text: "Your agent can keep editing the same draft." },
    { text: "You can see which model handled each turn." },
    { text: "Open that turn to see its tool calls and any thinking summary the harness shared.", example: "Open that turn to see which source your agent read to check the launch date.", picture: "usage", word: "turn" },
  ],
  dial: [
    { text: "Silicon Omni powers your agent with the models you connect.", example: "Silicon Omni powers your agent with both Opus and Sonnet.", picture: "models", word: "models", accent: "your agent" },
    { text: "Your agent starts a code review." },
    { text: "Halfway through, one account hits its limit.", example: "Your work account reaches its daily limit.", picture: "limit", word: "limit" },
    { text: "Omni tries another account for the same model." },
    { text: "If needed, Omni tries your backup model next." },
    { text: "A match keeps the review in the same session." },
    { text: "New sessions rotate across equally ranked accounts." },
    { text: "Your dashboard shows the limits each provider reports.", example: "Your dashboard shows 240 of 300 requests used.", picture: "usage", word: "dashboard" },
  ],
  current: [
    { text: "You build the agent.", accent: "agent." },
    { text: "Silicon Omni connects it to your models.", accent: "models." },
    { text: "Omni finds an account for each request." },
    { text: "A harness gives the model tools." },
    { text: "Connect yours with a plugin.", example: "Try the Claude Code plugin.", picture: "harness", word: "plugin" },
    { text: "Choose a model for each task." },
    { text: "One can read bug reports. Another can write fixes." },
    { text: "Change either model without rewriting your agent." },
  ],
  ask: [
    { text: "Already have an agent?", example: "Using a coding agent?", picture: "agent", word: "agent" },
    { text: "Silicon Omni lets you choose which models power it.", accent: "Silicon Omni" },
    { text: "Connect a subscription you already use." },
    { text: "Your agent can run on a server.", example: "Your agent can run on a VPS.", picture: "remote", word: "server" },
    { text: "Sign in from your browser." },
    { text: "See the limits your provider reports.", example: "See 80% usage before Friday’s reset.", picture: "limit", word: "limits" },
    { text: "Reach a limit and Omni can switch accounts." },
    { text: "You pick the backup." },
  ],
}

export const initial = { inline: 2, lens: 0, dial: 3, current: 1, ask: 1 }
export const guide = "https://omni.teamofsilicons.com/docs"
export const question = "How could we use Silicon Omni with my subscriptions?"

export function storyFor(style: ReadingStyle) {
  let count = 0
  const sentences = stories[style].map(({ text, example, picture, word, accent }) => {
    const alternate = example?.split(" ")
    const words = text.split(" ").map((token, index) => {
      const illustrated = word === token.replace(/[.,?]$/, "")
      const blue = accent && accent.split(" ").includes(token)
      return { token, blue, picture: illustrated ? picture : undefined, alternate: alternate?.[index] }
    })
    count += words.length
    return { text, example, words, count }
  })
  // If a short first line needs a second sentence, always keep the pair.
  const lead = style === "inline" || style === "current" || style === "ask" ? 2 : 1
  return { sentences, lead, counts: sentences.slice(lead - 1).map(s => s.count) }
}

export type { Picture }
