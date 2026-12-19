import { Mark } from "../../mark"

function Letters() {
  return <>
    <path fill="#123180" d="M-5 119 154 46v104H-5Z" />
    <g transform="rotate(-13 75 68)">
      <rect x="35" y="23" width="81" height="71" rx="3" fill="#ff6439" />
      <rect x="27" y="34" width="85" height="68" rx="2" fill="#ffbd5b" />
      <rect x="25" y="43" width="98" height="71" rx="3" fill="#fffae6" />
      <path fill="#bbdee7" d="m25 48 50 36 48-36v60H25Z" />
      <path fill="#fbecd4" d="M25 111V56l55 35 43-30v50Z" />
      <path fill="#fff8e5" d="M25 111V57l49 32 49-32v54Z" />
      <circle cx="74" cy="81" r="11" fill="#eb4c21" />
      <path d="M69 81h10m-5-5v10" stroke="white" strokeWidth="2" />
    </g>
  </>
}

function Compass() {
  return <>
    <circle cx="75" cy="19" r="11" fill="none" stroke="#ffe4a4" strokeWidth="5" />
    <circle cx="75" cy="83" r="55" fill="#993423" />
    <circle cx="75" cy="78" r="55" fill="#ffcc78" />
    <circle cx="75" cy="78" r="48" fill="#153188" />
    {Array.from({ length:32 }, (_,i) =>
      <path key={i} d={"M75 35v" + (i%4 ? 5 : 10)} transform={"rotate(" + (i*11.25) + " 75 78)"} stroke="#fffae8" strokeWidth={i%4 ? 1.5 : 3} />)}
    <g transform="rotate(32 75 78)">
      <path d="M75 38 60 80 75 119 90 80Z" fill="#fcf0cf" />
      <path d="M75 38 60 80H90Z" fill="#ff482c" />
      <path d="M75 38V119L90 80Z" fill="#351437" opacity=".28" />
      <circle cx="75" cy="79" r="7" fill="#ffb845" />
    </g>
  </>
}

function Signal() {
  return <>
    <circle cx="121" cy="26" r="10" fill="#fffbb8" />
    <path fill="#302189" d="M0 69 42 95 140 79 150 56V150H0Z" />
    <path fill="#ec796a" d="M0 105 70 89 119 111 150 78V150H0Z" />
    <path fill="#111963" d="M0 135 Q60 85 146 130V150H0Z" />
    <path d="m53 88-14 29h52L71 88" fill="#292a62" />
    <g transform="rotate(39 69 63)">
      <path d="M21 62Q22 102 68 102T117 62Z" fill="#a09cff" />
      <path d="m43 56 25-29 27 31" stroke="#fff" strokeWidth="3" fill="none" />
      <ellipse cx="69" cy="61" rx="48" ry="10" fill="#fff4e3" />
      <circle cx="68" cy="29" r="7" fill="#ff8743" />
      <path d="M52 19Q68 3 84 19M43 12Q68-12 93 12" stroke="#ffe689" strokeWidth="4" fill="none" />
    </g>
  </>
}

const art = [Letters, Compass, Signal]
export function Stamps({ index }: { index: number }) {
  const Drawing = art[index]
  return <div className={"stamp print-" + index} aria-hidden>
    <div><svg viewBox="0 0 150 150">
      <rect width="150" height="150" fill={["#3689ed", "#ee4425", "#7359ee"][index]} />
      <Drawing />
      <pattern id={"mesh-" + index} width="3" height="3" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".72" fill="white" opacity=".57" /></pattern>
      <rect width="150" height="150" fill={"url(#mesh-" + index + ")"} />
    </svg></div>
  </div>
}

export function Postmark() {
  return <div aria-hidden className="postmark">
    <svg viewBox="0 0 235 114">
      <defs><path d="M13 57a44 44 0 1 1 88 0a44 44 0 1 1-88 0" id="postseal" /></defs>
      <g fill="none" stroke="currentColor">
        <circle cx="57" cy="57" r="54" strokeWidth="2.5" />
        <circle cx="57" cy="57" r="34" />
        {[0,1,2,3,4].map(i => <path key={i} d={"M99 " + (30 + i*12) + "q21 13 44 0t44 0t42 0"} strokeWidth="2.5" />)}
      </g>
      <text fontSize="11.5" fontWeight="600" fill="currentColor" letterSpacing="2.5">
        <textPath href="#postseal" startOffset="2%" textLength="270">SILICON OMNI • SILICON OMNI •</textPath>
      </text>
    </svg>
    <Mark h={13} />
  </div>
}
