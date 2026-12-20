import { Mark } from "../../mark"

/** The pictures sit on the type baseline and are part of the sentence. */
// A split glass brain. The two halves open slightly around the spark on hover.
export function Brain() {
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

export function ModelStack() {
  return <span className="mini model-stack" aria-hidden>
    <img className="gemini" src="/landing/gemini.svg" alt="" draggable={false} />
    <img className="chatgpt" src="/landing/chatgpt.svg" alt="" draggable={false} />
    <img className="claude" src="/landing/claude.svg" alt="" draggable={false} />
  </span>
}

export function Silicon() {
  return <span className="mini little-silicon" aria-hidden>
    <img src="/landing/silicon.svg" width="240" height="240" alt="" draggable={false} />
  </span>
}

export function Subscriptions() {
  return <span className="mini passes" aria-hidden>
    <svg viewBox="0 0 80 64" fill="none">
      <defs>
        <linearGradient id="pass-gold" x2=".25" y2="1">
          <stop stopColor="#ffe187" /><stop offset="1" stopColor="#ff772e" />
        </linearGradient>
        <linearGradient id="pass-blue" x2=".3" y2="1">
          <stop stopColor="#6dcaff" /><stop offset=".5" stopColor="#4484ff" /><stop offset="1" stopColor="#3545dd" />
        </linearGradient>
      </defs>
      <g transform="rotate(-13 35 27)">
        <rect x="5" y="5" width="60" height="43" rx="9" fill="url(#pass-gold)" />
        <path d="M13 13h28" stroke="#fffc" strokeWidth="3.5" strokeLinecap="round" />
      </g>
      <g transform="rotate(9 45 37)">
        <rect x="15" y="16" width="60" height="43" rx="9" fill="url(#pass-blue)" stroke="white" strokeWidth="2" />
        <circle cx="33" cy="37" r="10" fill="white" />
        <path d="m28 37 3.5 3.5 6-7" stroke="#3460f0" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M50 33h15M50 41h9" stroke="white" strokeWidth="3.5" strokeLinecap="round" />
      </g>
    </svg>
  </span>
}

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
        <path d="M2 5l-5-4M26-6v-7M50 5l5-4M-1 20h-5m59 0h5" />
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
