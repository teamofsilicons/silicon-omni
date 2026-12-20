import { useState } from "react"
import { Terminal, Thoughts, Token } from "../passage/Minis"
import type { Picture } from "./stories"

// A split glass brain. The two halves open slightly around the spark on hover.
function Brain() {
  return <span className="mini little-brain" aria-hidden>
    <svg viewBox="0 0 80 68" fill="none">
      <defs>
        <radialGradient id="cortex" cx=".32" cy=".18" r=".82">
          <stop stopColor="#b2f2ff" /><stop offset=".36" stopColor="#629eff" /><stop offset=".73" stopColor="#4656ff" /><stop offset="1" stopColor="#4c1dc9" />
        </radialGradient>
        <linearGradient id="fold" x2=".5" y2="1">
          <stop stopColor="#fff" /><stop offset="1" stopColor="#90deff" />
        </linearGradient>
        <pattern id="senses" width="3" height="3" patternUnits="userSpaceOnUse">
          <circle cx="1.5" cy="1.5" r=".7" fill="#15156e" opacity=".45" />
        </pattern>
        <path id="side" d="M38 13C38 -1 19 -2 17 12Q6 13 7 25C-1 31 1 42 8 46Q7 57 20 58C25 69 38 67 38 55Z"/>
      </defs>
      {[false,true].map(flip => <g key={String(flip)} transform={flip ? "translate(80) scale(-1 1)" : undefined}>
        <g className="lobe">
          <use href="#side" fill="url(#cortex)" />
          <use href="#side" fill="url(#senses)" />
          <g stroke="url(#fold)" strokeWidth="2.55" strokeLinecap="round">
            <path d="M32 7Q23 4 23 14Q24 21 31 21M10 27Q14 19 21 23Q29 27 24 36Q21 39 16 37M8 40Q6 34 12 31M27 50Q24 41 32 38M15 45Q10 52 20 53M33 56Q30 62 25 58" />
          </g>
        </g>
      </g>)}
      <path className="sparkle" fill="#ffc739" stroke="#ff8720" strokeWidth=".7" d="m40 16 3 13 8 4-8 3-3 14-3-14-8-3 8-4Z" />
    </svg>
  </span>
}

function Models() {
  return <span className="mini little-models" aria-hidden>
    <svg viewBox="0 0 70 64">
      {["#4733de","#097dff","#fa6128"].map((ink, i) => <g key={ink} transform={"translate(0 " + (26 - i * 12) + ")"}>
        <defs><linearGradient id={"deck" + i} x1=".24" y1="0" x2=".75" y2=".9">
          <stop stopColor={["#8379ff","#6ce1ff","#ffd362"][i]} /><stop offset="1" stopColor={ink} />
        </linearGradient></defs>
        <path fill={ink} d="M3 16h64v5q0 2-5 5L42 36q-7 3-14 0L8 26q-5-2-5-5Z" />
        <path fill={"url(#deck" + i + ")"} stroke="#fffb" strokeWidth="1.3" d="M8 12 28 2q7-3 14 0l20 10q11 5 0 10L42 32q-7 3-14 0L8 22q-11-5 0-10" />
        <ellipse cx="35" cy="16" rx="8" ry="4" fill="#fff" />
      </g>)}
    </svg>
  </span>
}

function Limit() {
  return <span className="mini little-limit" aria-hidden>
    <svg viewBox="0 0 68 64" fill="none">
      <defs>
        <linearGradient id="speed" x2=".5" y2="1"><stop stopColor="#586683" /><stop offset="1" stopColor="#151729" /></linearGradient>
        <linearGradient id="steel"><stop stopColor="#b5b5cc" /><stop offset=".4" stopColor="#fff"/><stop offset="1" stopColor="#888b9e" /></linearGradient>
      </defs>
      <circle cx="34" cy="32" r="30" fill="url(#speed)" stroke="url(#steel)" strokeWidth="3" />
      <path d="M15 45a23 23 0 1 1 38 0" stroke="#ffd742" strokeWidth="6" pathLength="43" strokeDasharray="2 1" />
      <path d="M51 16q12 13 2 29" stroke="#ff6040" strokeWidth="6" pathLength="13" strokeDasharray="2 1" />
      <path className="needle" d="m31 29 27-12-21 19Z" fill="white" />
      <circle cx="34" cy="32" r="4.5" fill="white" />
      <path d="M27 49h14" stroke="#bdf5ff" strokeLinecap="round" strokeWidth="4" />
    </svg>
  </span>
}

function Usage() {
  return <span className="mini little-usage" aria-hidden>
    <svg viewBox="0 0 62 55">
      {["#84c6ff","#4a7fff","#3440d8","#ff9e1b"].map((fill,i) =>
        <rect key={fill} fill={fill} x={2 + i*15} y={30 - i*9} width="13" height={22 + i*9} rx="4" />)}
    </svg>
  </span>
}

function Agent() {
  return <img className="mini scout" src="/prints/scout.webp" width="432" height="432" alt="" />
}

const icons = {
  agent: Agent, brain: Brain, models: Models, limit: Limit, context: Thoughts,
  harness: Terminal, usage: Usage, remote: Terminal, omni: Token,
}
export function PictureWord({ picture, word, active, toggle }: {
  picture: Picture; word: string; active: boolean; toggle: () => void
}) {
  const Icon = icons[picture]
  const label = word.replace(/[.,?]$/, "")
  return <><button type="button" className="with-mini passage-link" aria-pressed={active}
    aria-label={label + (active ? " — restore the sentence" : " — show an example")}
    onClick={toggle} onKeyDown={e => { if (active && e.key === "Escape") toggle() }}>
    {label}<span className="mini-holder"><Icon /></span>
  </button>{word.slice(label.length)}</>
}

export function Endpoint({ picture, word, alternate }: { picture: Picture; word: string; alternate: string }) {
  const [active, set] = useState(false)
  return <PictureWord picture={picture} word={active ? alternate : word} active={active} toggle={() => set(!active)} />
}
