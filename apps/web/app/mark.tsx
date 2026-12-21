/**
 * The mark. Four circles of one size, overlapping.
 *
 * Forty across, twenty-seven apart, so each one sits thirteen inside the last.
 * Four separate things and one shape, which is the entire product and a good
 * deal shorter than this website's attempt to say it.
 *
 * The navigation and inline Omni mark share four stops of the same gradient.
 * Where the circles overlap, their colours overprint like ink on a press.
 */

import { sample } from "../lib/ramp"

const SPACING = 27
const R = 20
const FIRST = 60

const CIRCLES = [0, 1, 2, 3].map((i) => FIRST + i * SPACING)
const LEFT = FIRST - R
const RIGHT = CIRCLES[3] + R

export function Mark({
  h = 13,
  ramp = false,
  className,
}: {
  h?: number
  ramp?: boolean
  className?: string
}) {
  const w = (h * (RIGHT - LEFT)) / (R * 2)
  return (
    <svg
      className={`mark${ramp ? " over" : ""}${className ? ` ${className}` : ""}`}
      width={w}
      height={h}
      viewBox={`${LEFT} ${100 - R} ${RIGHT - LEFT} ${R * 2}`}
      aria-hidden
      focusable="false"
    >
      {CIRCLES.map((cx, i) => (
        <circle
          key={cx}
          cx={cx}
          cy={100}
          r={R}
          fill={ramp ? sample(i / (CIRCLES.length - 1)) : "currentColor"}
        />
      ))}
    </svg>
  )
}
