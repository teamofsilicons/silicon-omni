import { gold, pen } from "@/app/landing/illustrations/prints/engine"
import { azure, finch } from "@/app/landing/illustrations/prints/ensemble"

// One bird, sized to sit on the top edge of the panel.
export function bird() {
  const p = pen(4107)
  p.part("bird", () => finch(p, 600, 474, 1.6, true, [...azure], [...gold], true, 0))
  return p.finish("")
}
