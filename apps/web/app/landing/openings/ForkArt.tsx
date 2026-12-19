/** A pair of miniature woodcuts for the two readings of the same first sentence. */
export function Headland() {
  return <svg aria-hidden viewBox="0 0 210 128" fill="none" className="little-coast">
    <defs>
      <linearGradient id="fork-sky" x2="0" y2="1">
        <stop stopColor="#ff8750"/><stop offset="1" stopColor="#ffe9a9"/>
      </linearGradient>
      <pattern id="fork-dots" width="3.4" height="3.4" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r=".75" fill="#e85b32"/>
      </pattern>
    </defs>
    <circle cx="82" cy="65" r="40" fill="url(#fork-sky)" />
    <circle cx="82" cy="65" r="40" fill="url(#fork-dots)" />
    <path d="M18 76q16-4 24-2l21-1 15 4 46-11 24 5 14 6 27 5v32H18Z" fill="#ffeddf"/>
    <path d="M19 85Q72 83 107 76T182 78V94H16Z" fill="#ffd590"/>
    <path d="M126 71l4-47h13l5 47Z" fill="#fffbeb" stroke="#242b69" strokeWidth="1.4"/>
    <path d="M128 53l.9-11h16l1 11ZM130 32l.4-6h12.8l.5 6Z" fill="#f24825"/>
    <path d="M138 25l1 42h8l-5-42Z" fill="#252456" opacity=".25"/>
    <path d="M124 24h25l-2 4h-21ZM128 15l9-7 9 7Z" fill="#223268"/>
    <path className="beacon" fill="#ffbf34" stroke="#27234a" strokeWidth="1.4" d="M131 16h12v8h-12z"/>
    <path d="M137 8V4m-3 13v7m-7-4h20m-9 15v5m1 17v5" stroke="#25275f" strokeWidth="1.8" />
    <path fill="#2b2e66" d="M41 111l24-13 25-5 13-19 41-10 28 7 23 22-9 20Z"/>
    <path fill="#e15e3c" d="M87 94l18-23 32-10 34 9 9 7-25-3-15 4-21-4-5 6-17 2Z"/>
    <path fill="#fca250" d="M136 62l-17 6-20 8 11-1 18-6 20 1 12-3Z"/>
    <path d="M99 85l-8 11m20-14-11 15m16-8-9 12m34-23-12 11m19 0-6 8m22-17 10 7" stroke="#908eba" strokeWidth="1.5"/>
    {[0,1,2].map((v) => <path key={v} d="M0 0q5-1 8 4Q11-2 16-2" transform={"translate(" + [24,56,73][v] + " " + [40,15,32][v] + ") scale("+ (1-v*.12) +")"} stroke="#293269" strokeWidth="2.5" strokeLinecap="round"/>)}
    <Water />
  </svg>
}

function Water() {
  return <g fill="none">
    <path fill="white" d="M10 103Q90 88 200 102v20H12Z"/>
    {[0,1,2,3,4].map(i => <path key={i} stroke={i % 2 ? "#548df8" : "#24327a"} strokeWidth={i === 0 ? 2 : 1.65}
      d="M12 0h14m7 0h22M65 0h9m7 0h44m7 0h21m6 0h27" transform={"translate(" + [3,-4,9,-2,8][i] + " " + (99+i*4.25) + ")"} />)}
    <path stroke="#90dbfa" strokeWidth="3" d="M45 106h21m48 5h30m-78 9h22"/>
  </g>
}

export function Moonrise() {
  return <svg aria-hidden viewBox="0 0 210 128" fill="none" className="little-moon">
    <defs>
      <linearGradient id="fork-night" x2="0" y2="1">
        <stop stopColor="#211957"/><stop offset=".55" stopColor="#3554cc"/><stop offset="1" stopColor="#819fed"/>
      </linearGradient>
      <clipPath id="round-night"><path d="M22 98a83 83 0 0 1 166 0Z" /></clipPath>
    </defs>
    <g clipPath="url(#round-night)">
      <path d="M0 0h210v110H0z" fill="url(#fork-night)"/>
      {Array.from({length:82},(_,i) => <circle key={i} cx={(i*23.074)%193} cy={(i*97.032+i*i)%94} r={.48+i%4*.14} fill="#c4dfff"/>)}
      <path fill="#ffedbb" d="M102 23a31 31 0 1 0 32 42A32 32 0 0 1 102 23"/>
      <path className="fork-comet" d="M123 44l13-12M120 46l1-1" stroke="white" strokeWidth="1.6"/>
      <path d="M0 97l31-36 11 11 7-4 18 18 20 6 37 1 18-11 15-19 10 6 17-2 18 28v18H5Z" fill="#1b2471"/>
      <path d="M0 94l40-11 4 4 13-1 25 10 16 1 54-9 25 4 16-9 31 27H0Z" fill="#151c55"/>
      <path d="M52 50l1.5 5 5 1.5L54 58l-2 6-1.6-6-5-1.5 5-1.5ZM145 55l1.8 4.5 4 .8-4 1.3L145 66l-1.4-4.4-5-1.3 5-.8Z" fill="#ffeaa1"/>
    </g>
    <Water />
    <g className="fork-boat">
      <path d="M106 74v31H88Z" fill="white" stroke="#25327f" strokeWidth=".9"/>
      <path d="M108 82v22h15Z" fill="#ff7245"/>
      <path d="M84 105h43l-8 6H92Z" fill="#141952"/>
    </g>
  </svg>
}
