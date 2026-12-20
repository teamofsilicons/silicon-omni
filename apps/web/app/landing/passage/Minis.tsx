import { Mark } from "../../mark"

/** The pictures sit on the type baseline and are part of the sentence. */
export function Models() {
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

export function Thoughts() {
  return <span className="mini thoughts" aria-hidden>
    <svg viewBox="0 0 76 52" fill="none" focusable="false">
      <defs>
        <linearGradient id="thought-1" x2=".48" y2="1">
          <stop stopColor="#ffdfae" /><stop offset=".4" stopColor="#ff9152" /><stop offset="1" stopColor="#f03533" />
        </linearGradient>
        <linearGradient id="thought-2" x2=".48" y2="1">
          <stop stopColor="#a7edff" /><stop offset=".4" stopColor="#517bff" /><stop offset="1" stopColor="#1435d4" />
        </linearGradient>
      </defs>
      <g>
        <path fill="url(#thought-1)" d="M25 1C12 1 1 9 1 20q0 10 12 16l-3 8 13-5c15 1 26-8 26-19C49 9 38 1 25 1" />
        <path d="M7 17Q9 7 23 5" stroke="#fff8" strokeWidth="3.4" strokeLinecap="round" />
      </g>
      <g>
        <path fill="url(#thought-2)" stroke="#fff" strokeWidth="1.2" d="M50 7C36 7 24 15 24 27c0 13 13 21 28 20l14 5-3-9q12-5 12-16C75 16 63 7 50 7Z" />
        <path d="M31 23q3-9 18-11" stroke="#fff7" strokeWidth="3" strokeLinecap="round" />
        {[0, 1, 2].map(i => <circle key={i} cx={39 + i * 11} cy="28" r="3.1" fill="white" />)}
      </g>
    </svg>
  </span>
}

export function Terminal() {
  return <span className="mini terminal" aria-hidden>
    <svg viewBox="0 0 72 55" fill="none">
      <defs>
        <linearGradient id="term" x2=".63" y2="1">
          <stop stopColor="#70737f" /><stop offset=".61" stopColor="#282932" /><stop offset="1" stopColor="#12131c" />
        </linearGradient>
        <linearGradient id="term-stroke" x2=".45" y2="1">
          <stop stopColor="#c4c5cc" /><stop offset=".48" stopColor="white" /><stop offset="1" stopColor="#a8a9aa" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="2" width="69" height="51" rx="11" fill="url(#term)" stroke="url(#term-stroke)" strokeWidth="3" />
      <path className="prompt" d="m17 17 12 10-12 10" stroke="white" strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round" />
      <path className="check" d="m21 28 9 9 20-21" pathLength="1" stroke="#91ffb5" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <path className="cursor" d="M36 38h17" stroke="#8dffa9" strokeWidth="4" strokeLinecap="round" />
    </svg>
  </span>
}

export function Token() {
  return <span className="mini token" aria-hidden><Mark h={18} ramp /></span>
}
