export const unit = (x: number) => Math.min(1, Math.max(0, x))

export function smooth(x: number, start: number, end: number) {
  const t = unit((x - start) / (end - start))
  return t * t * (3 - 2 * t)
}
