import { Mark } from "../../mark"

/** The pictures sit on the type baseline and are part of the sentence. */
export function Idea() {
  return <span className="mini filament" aria-hidden>
    <svg viewBox="0 0 52 60" fill="none" focusable="false">
      <defs>
        <radialGradient id="glass" cx="38%" cy="29%" r="70%">
          <stop stopColor="#fff9dc" /><stop offset=".42" stopColor="#ffe054" /><stop offset=".74" stopColor="#ffae17" /><stop offset="1" stopColor="#fd7714" />
        </radialGradient>
        <linearGradient id="chrome">
          <stop stopColor="#646879" /><stop offset=".45" stopColor="#f5f4f0" /><stop offset=".74" stopColor="#bcbec7" /><stop offset="1" stopColor="#596079" />
        </linearGradient>
      </defs>
      <g className="lit">
        <path fill="#343342" d="M19 49h14c0 11-14 11-14 0Z" />
        <path d="M16 40c-1-8-10-9-10-20a20 20 0 1 1 40 0c0 11-9 13-10 20l-2 5H18Z" fill="url(#glass)" />
        <path d="m22 42-3-17q3-4 7 3 4-7 7-3l-3 17" stroke="#a55e13" strokeWidth="2" />
        <path d="M11 21q0-12 12-15" stroke="white" strokeOpacity=".9" strokeWidth="4.2" strokeLinecap="round" />
        {[0, 1, 2].map(i => <rect key={i} x={15.5 + i} y={39 + i*4} width={21 - i*2} height={5.5} rx={2.5} stroke="#85550e" strokeOpacity=".36" fill="url(#chrome)" />)}
      </g>
      <g className="spark" stroke="#ffac0a" strokeWidth="3" strokeLinecap="round">
        <path d="m-5 1-5-4m34-6v-7m32 20 6-3M-4 20h-8m68 4 7 2" />
      </g>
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
      <path d="m17 17 12 10-12 10" stroke="white" strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round" />
      <path className="cursor" d="M36 38h17" stroke="#8dffa9" strokeWidth="4" strokeLinecap="round" />
    </svg>
  </span>
}

export function Token() {
  return <span className="mini token" aria-hidden><Mark h={18} ramp /></span>
}
