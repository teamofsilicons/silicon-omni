import type { CSSProperties, ReactNode } from "react"
import { FocusMatrix } from "@/app/landing/illustrations/FocusMatrix"
import { specimen, type Species } from "./birds"

// A part, where it is on the bird, where its line ends and what it tells you.
export type Callout = { part: string; text: string; from: [number, number]; to: [number, number] }
type Props = { id: Species | "yours"; box: [number, number, number, number]; alt: string; callouts: Callout[]; children: ReactNode }

function Bird({ id }: { id: Species }) {
  const { plate, details } = specimen(id)
  return <>
    <g fill="none" strokeLinecap="round">{details.map((path, i) => <path key={i} {...path} />)}</g>
    <FocusMatrix plate={plate} illustrated />
  </>
}

function Outline() {
  return <g fill="none" stroke="#3460f0" strokeWidth="3" strokeDasharray=".1 6" strokeLinecap="round" transform="translate(590 440) scale(2.2)">
    <path d="M-56-67C-38-90-45-135-2-152C45-172 77-140 70-91Q80-30 21-20Q-20-13-45-26" />
    <path d="M-56-67Q-78-28-130 2L-114 6L-123 19Q-78 12-45-26" /><path d="M68-122L102-107L67-92" />
    <path d="M-1-97C-37-127-59-75-105-46" /><path d="M-90 4Q0-3 100 5" />
  </g>
}

export function Specimen({ id, box: [x, y, w, h], alt, callouts, children }: Props) {
  return <article className="plate" id={"plate-" + id} data-species={id}>
    <div className="figure" style={{ aspectRatio: `${w} / ${h}` }}>
      <svg viewBox={`${x} ${y} ${w} ${h}`} role="img" aria-label={alt}>
        {id === "yours" ? <Outline /> : <Bird id={id} />}
        <g className="leaders" fill="none" stroke="#3c3a33" strokeWidth="1.5">
          {callouts.map(({ part, from, to }, i) => <g key={part}>
            <path d={`M${from.join(" ")}L${to.join(" ")}`} /><circle cx={from[0]} cy={from[1]} r="4" fill="#3c3a33" stroke="#fbf8ef" />
            <text x={to[0]} y={to[1]} dx={to[0] < from[0] ? -16 : 8} dy="8">{"abc"[i]}</text>
          </g>)}
        </g>
      </svg>
      <dl className="labels">{callouts.map(({ part, text, from, to }, i) =>
        <div key={part} data-side={to[0] < from[0] ? "left" : "right"} style={{ "--x": (to[0] - x) / w, "--y": (to[1] - y) / h } as CSSProperties}>
          <dt><i>{"abc"[i]}</i>{part}</dt><dd>{text}</dd>
        </div>)}</dl>
    </div>
    <div className="caption">{children}</div>
  </article>
}
