import type { ReadingStyle } from "./index"

// Each stop completes a thought. Editing a sentence also updates the count,
// the accessible slider value and the words that move together on the page.
type Picture = "agent" | "brain" | "models" | "limit" | "context" | "harness" | "remote" | "omni" | "usage"
type Phrase = { text: string; picture?: Picture; word?: string; accent?: string }
const stories: Record<ReadingStyle, Phrase[]> = {
  inline: [
    { text: "You bring your agent.", picture: "agent", word: "agent" },
    { text: "Silicon Omni provides the brain.", picture: "brain", word: "brain", accent: "Silicon Omni" },
    { text: "You choose the models it can use." },
    { text: "Start a conversation with one model and switch to another halfway through.", picture: "context", word: "conversation" },
    { text: "Omni passes along the parts of the conversation the next model needs." },
    { text: "If an account hits its limit, Omni can try another one.", picture: "limit", word: "limit" },
    { text: "You can pick a backup model, too." },
    { text: "Open the dashboard to see which model answered and how many tokens it used.", picture: "usage", word: "dashboard" },
  ],
  lens: [
    { text: "Silicon Omni lets you change your agent’s brain.", picture: "brain", word: "brain", accent: "agent’s brain." },
    { text: "Switch models mid-conversation." },
    { text: "One model can draft a letter.", picture: "models", word: "model" },
    { text: "Another can check the facts." },
    { text: "Omni shares the relevant history with the next model.", picture: "context", word: "history" },
    { text: "Your agent can keep editing the same draft." },
    { text: "You can see which model handled each turn." },
    { text: "Open that turn to see its tool calls and any thinking summary the harness shared.", picture: "usage", word: "turn" },
  ],
  dial: [
    { text: "Silicon Omni powers your agent with the models you connect.", picture: "models", word: "models", accent: "your agent" },
    { text: "Your agent starts a code review." },
    { text: "Halfway through, one account hits its limit.", picture: "limit", word: "limit" },
    { text: "Omni tries another account for the same model." },
    { text: "If needed, Omni tries your backup model next." },
    { text: "A match keeps the review in the same session." },
    { text: "New sessions rotate across equally ranked accounts." },
    { text: "Your dashboard shows the limits each provider reports.", picture: "usage", word: "dashboard" },
  ],
  current: [
    { text: "You build the agent.", accent: "agent." },
    { text: "Silicon Omni connects it to your models.", accent: "models." },
    { text: "Omni finds an account for each request." },
    { text: "A harness gives the model tools." },
    { text: "Connect yours with a plugin.", picture: "harness", word: "plugin" },
    { text: "Choose a model for each task." },
    { text: "One can read bug reports. Another can write fixes." },
    { text: "Change either model without rewriting your agent." },
  ],
  ask: [
    { text: "Already have an agent?", picture: "agent", word: "agent" },
    { text: "Silicon Omni lets you choose which models power it.", accent: "Silicon Omni" },
    { text: "Connect a subscription you already use." },
    { text: "Your agent can run on a server.", picture: "remote", word: "server" },
    { text: "Sign in from your browser." },
    { text: "See the limits your provider reports.", picture: "limit", word: "limits" },
    { text: "Reach a limit and Omni can switch accounts." },
    { text: "You pick the backup." },
  ],
}

export const initial = { inline: 2, lens: 0, dial: 3, current: 1, ask: 1 }
export const guide = "https://omni.teamofsilicons.com/docs"
export const question = "How could we use Silicon Omni with my subscriptions?"

export function storyFor(style: ReadingStyle) {
  let count = 0
  const sentences = stories[style].map(({ text, picture, word, accent }) => {
    const words = text.split(" ").map(token => {
      const match = token.match(/^(.+?)([.,?]?)$/)!
      const illustrated = word === match[1]
      const blue = accent && accent.split(" ").includes(token)
      return { token, blue, picture: illustrated ? picture : undefined, label: match[1], punctuation: match[2] }
    })
    count += words.length
    return { text, words, count }
  })
  // If a short first line needs a second sentence, always keep the pair.
  const lead = style === "inline" || style === "current" || style === "ask" ? 2 : 1
  return { sentences, lead, counts: sentences.slice(lead - 1).map(s => s.count) }
}

export type { Picture }
