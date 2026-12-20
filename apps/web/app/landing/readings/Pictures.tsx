import { Illustration } from "../passage/Annotation"
import { Brain, Models, Terminal, Thoughts, Token } from "../passage/Minis"
import type { Picture } from "./stories"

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
export function PictureWord({ picture, word }: { picture: Picture; word: string }) {
  const Icon = icons[picture]
  const label = word.replace(/[.,?]$/, "")
  return <span className="with-mini">{label}<Illustration label={label}><Icon /></Illustration>{word.slice(label.length)}</span>
}
