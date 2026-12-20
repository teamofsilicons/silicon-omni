export const readings = [
  { id: "inline", name: "Inline", action: "Grow the paragraph" },
  { id: "lens", name: "Lens", action: "Zoom out for detail" },
  { id: "dial", name: "Dial", action: "Turn the dial" },
  { id: "current", name: "Current", action: "Follow the request" },
  { id: "ask", name: "Ask", action: "Copy a question" },
] as const
export type ReadingStyle = typeof readings[number]["id"]
export const readingGallery = "/preview/readings"
export const readingPath = (id: ReadingStyle) => readingGallery + "/" + id
