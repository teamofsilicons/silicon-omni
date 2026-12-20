// A separate collection so the existing hero links and review order stay intact.
export const reveals = [
  { id: "koi", name: "Koi", action: "Pass the pearl" },
  { id: "prism", name: "Prism", action: "Choose a beam" },
  { id: "pencil", name: "Six words", action: "Finish the story" },
  { id: "flock", name: "Flock", action: "Regroup the birds" },
  { id: "console", name: "Console", action: "Load a cartridge" },
  { id: "tide", name: "Tide", action: "Hit a limit at sea" },
  { id: "overprint", name: "Overprint", action: "Separate the inks" },
  { id: "orbit", name: "Orbit", action: "Move a planet" },
  { id: "frames", name: "Frames", action: "Step through a brief" },
  { id: "recall", name: "Recall", action: "Give Scout a word" },
] as const

export type Reveal = typeof reveals[number]["id"]
export const revealGallery = "/preview/reveals"
export const isReveal = (id: string): id is Reveal => reveals.some(item => item.id === id)
