import { Endpoint } from "./Pictures"

// The length control opens up the two cables. Each endpoint is an in-place example.
function Cable({ level }: { level: number }) {
  return <svg viewBox="0 0 240 96" preserveAspectRatio="none" fill="none" strokeLinecap="round" aria-hidden>
    {["#ff9147","#fa527c","#985bfe","#345ff5","#46b9ff"].map((color, i) => {
      const amplitude = (i - 2) * (4 + level * 3.4)
      const d = "M1 48 C62 48 53 " + (48 + amplitude) + " 119 " + (48 + amplitude) +
        " S175 48 239 48"
      return <g key={color}>
        <path d={d} stroke={color} strokeWidth="1.65" opacity=".56" />
        <path d={d} stroke={color} pathLength="100" strokeDasharray="3 97" strokeWidth="4.8" style={{ animationDelay: (-i * .31) + "s" }} />
      </g>
    })}
  </svg>
}

export function Current({ level }: { level: number }) {
  return <div className="zoom-circuit" role="group" aria-label="Follow a request">
    <Endpoint word="Your agent" alternate="Sends work" picture="agent" />
    <Cable level={level} />
    <Endpoint word="Silicon Omni" alternate="Finds a match" picture="omni" />
    <Cable level={level} />
    <Endpoint word="Your models" alternate="Reply" picture="models" />
  </div>
}
