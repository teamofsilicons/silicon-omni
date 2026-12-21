import { useId } from "react"
import { DotMask, Silicon } from "./Silicon"

// The warp, the loose silk and the embroidered hem share a palette. Each loose
// strand runs from the front beam to the point where it enters the weave.
const threads = [
  ["#ff9513", "M388 318C488 141 532 338 613 269Q691 202 742 270"],
  ["#ff5732", "M389 323C489 168 531 341 620 276Q688 225 742 280"],
  ["#ed1262", "M391 327C495 201 545 362 627 286Q684 240 742 289"],
  ["#b527a3", "M391 333C494 226 567 335 638 294Q697 266 742 298"],
  ["#0b88b9", "M391 338C500 252 579 258 654 306Q689 328 742 308"],
  ["#2738a6", "M387 344C510 256 585 267 655 317Q693 344 742 318"],
] as const

type Parts = { id: string }

function LoomDefs({ id }: Parts) {
  return <defs>
    <linearGradient id={id + "post"}>
      <stop stopColor="#621036" /><stop offset=".27" stopColor="#ad1e23" />
      <stop offset=".47" stopColor="#f56812" /><stop offset=".69" stopColor="#ffbf33" />
      <stop offset=".8" stopColor="#ffcd51" /><stop offset="1" stopColor="#d53c1e" />
    </linearGradient>
    <linearGradient id={id + "bar"} x2="0" y2="1">
      <stop stopColor="#e85014" /><stop offset=".2" stopColor="#ffc135" />
      <stop offset=".33" stopColor="#ffe38f" /><stop offset=".51" stopColor="#ff8925" />
      <stop offset=".76" stopColor="#ad1325" /><stop offset="1" stopColor="#601038" />
    </linearGradient>
    <radialGradient id={id + "cap"} cx=".71" cy=".17" r=".82">
      <stop stopColor="#fff6aa" /><stop offset=".34" stopColor="#ffac1e" />
      <stop offset=".64" stopColor="#ee4820" /><stop offset="1" stopColor="#831438" />
    </radialGradient>
    <linearGradient id={id + "silk"} x2=".92" y2=".35">
      <stop stopColor="#b61747" /><stop offset=".25" stopColor="#ff6524" />
      <stop offset=".53" stopColor="#d80961" /><stop offset=".8" stopColor="#74319d" />
      <stop offset="1" stopColor="#045d99" />
    </linearGradient>
    <g id={id + "knob"}>
      <circle r="17" fill={"url(#" + id + "cap)"} />
      <ellipse cx="7" cy="-8" rx="5" ry="3" fill="#fff7c3" />
      <path d="M-9 14H9L12 21H-12Z" fill={"url(#" + id + "bar)"} />
    </g>
    <g id={id + "foot"}>
      <path fill="#79122a" d="M-64 1V-17L-45-25 95 5V33L61 34 56 24-43 2-47 8H-64Z" />
      <path fill={"url(#" + id + "bar)"} d="M-64-17L-43-30 106 2 94 16Z"/>
      <path fill={"url(#" + id + "post)"} d="M78 10 97 9 108 2V29L95 34 78 30Z"/>
    </g>
    <g id={id + "diamond"} fill="none" strokeLinejoin="round">
      <path d="M-19 0 0-18 19 0 0 18Z" stroke="#480d5c" strokeWidth="7"/>
      <path d="M-19 0 0-18 19 0 0 18Z" stroke="currentColor" strokeWidth="5"/>
      <path d="M-9 0 0-9 9 0 0 9Z" fill="#ffdc58"/>
      <path d="M-4 0 0-4 4 0 0 4Z" fill="#dc0b55"/>
    </g>
  </defs>
}

function Loom({ id }: Parts) {
  const post = "url(#" + id + "post)", bar = "url(#" + id + "bar)"
  const warp = ["#ff8023", "#f64910", "#ffae16", "#ff6b16", "#df0c32", "#c7085c",
    "#ff492b", "#ffad17", "#993483", "#f11754", "#077eae", "#622b91", "#039ebf", "#bf135f"]
  return <g className="loom-frame">
    {/* Trestle, back rail and uprights. */}
    <path d="M104 377 337 357 370 374 144 394Z" fill={bar}/>
    <path d="M98 381 149 133H163L121 385ZM277 361 334 135H345L301 358Z" fill={post}/>
    <path d="M97 381 149 133M277 361 334 135" stroke="#8e1822" strokeWidth="6"/>
    <use href={"#" + id + "foot"} transform="translate(327 372) scale(.8 .95)" />
    <use href={"#" + id + "foot"} x="153" y="397" />
    {[159, 343].map((x, i) => <g key={x} transform={"translate(" + x + " " + (100 + 4 * i) + ")"}>
      <rect x="-11" y="18" width="22" height={284 - i * 33} fill={post} rx="4" />
      <use href={"#" + id + "knob"}/>
      <path d="M-10 45H10V61L-10 55ZM-10 106H10V115L-10 111Z" fill="#6b092f" opacity=".55"/>
    </g>)}
    <g transform="translate(0 -38) rotate(1 244 170)">
      <rect x="124" y="159" width="236" height="26" rx="10" fill={bar} />
      <path d="M150 159H338" stroke="#ffad31" strokeWidth="4"/>
    </g>
    <rect x="128" y="224" width="235" height="21" rx="10" fill={bar}/>
    <path d="M105 256H356L353 270H105Z" fill={bar}/>
    <circle cx="119" cy="266" r="15" fill={"url(#" + id + "cap)"} />
    <path d="M148 182V383M337 185V350" stroke="#6f1121" strokeWidth="6"/>
    <path d="M163 180V379M345 183V352" stroke="#ffb543" strokeWidth="6"/>
    {/* The warp folds over the beam and under the heddle. */}
    {warp.map((ink, i) => <g key={i} transform={"translate(" + (184 + i * 9.5) + " 0)"}>
      <path d="M0 138Q8 231 21 269L39 316" stroke={ink} strokeWidth="6" fill="none" />
      <path d="M0 150 13 241" stroke="#fff4ca" strokeWidth="2.5" strokeDasharray="5 4" opacity=".7"/>
      <rect x="-3" y="136" width="7" height="13" rx="2" fill={ink} />
    </g>)}
    <g transform="translate(262 216) rotate(-4)">
      <g className="loom-bobbin">
        <path fill={bar} d="M-58 0Q0-36 58 0Q0 32-58 0"/>
        <rect x="-30" y="-8" width="60" height="15" rx="7.5" fill="#781137"/>
        <rect x="-19" y="-6" width="38" height="11" rx="4" fill="#ffb742"/>
      </g>
    </g>
    <path d="M199 276H341L357 324H222Z" fill={"url(#" + id + "silk)"} opacity=".3"/>
    <path d="M189 371 376 353 378 373 189 393Z" fill={bar}/>
  </g>
}

function Roller({ id }: Parts) {
  const post = "url(#" + id + "post)", bar = "url(#" + id + "bar)"
  return <g transform="translate(178 348) rotate(-5)">
    <rect x="0" y="-13" width="220" height="28" rx="11" fill={bar}/>
    <rect x="29" y="-30" width="158" height="58" rx="13" fill={"url(#" + id + "silk)"}/>
    <path d="M33-21H182M33 21H182" stroke="#ffb83d" strokeWidth="4" strokeDasharray="6 4"/>
    <path d="M33-26H182M33 26H182" stroke="#b51044" strokeWidth="6"/>
    {["#ffbf19", "#ffdd60", "#ff8546", "#40e1ec"].map((color, i) =>
      <use key={color} href={"#" + id + "diamond"} x={45 + i * 39} color={color} />)}
    {[23, 193].map(x => <g key={x} transform={"translate(" + x + ")"}>
      <path d="M-10-14H9L16 56H-8Z" fill={post}/>
      <rect x="-12" y="-8" width="24" height="9" rx="4" fill="#a82224"/>
      <rect x="-13" y="-27" width="26" height="47" rx="11" fill={post}/>
      <rect x="-5" y="-25" width="9" height="32" rx="4" fill={bar}/>
    </g>)}
    <ellipse cx="211" rx="10" ry="20" fill={post}/>
    <path d="M0 0-22-32H-49" fill="none" stroke="#721334" strokeWidth="12" strokeLinejoin="round"/>
    <rect x="-55" y="-40" width="35" height="16" rx="8" fill={bar}/>
    <circle cx="0" r="11" fill={"url(#" + id + "cap)"} />
  </g>
}

function Silk() {
  return <g fill="none" strokeLinecap="round">
    {threads.map(([color, d], i) => <g key={color}>
      <path d={d} stroke={color} strokeWidth="8" />
      <path d={d} stroke="#fff2be" strokeOpacity=".45" strokeWidth="2.5" strokeDasharray="3 6" />
      <path className="loom-stitch" d={d} pathLength="100" stroke="#fffbd4" strokeWidth="6"
        strokeDasharray="2 104" strokeDashoffset="3" style={{ animationDelay: -i * .52 + "s" }} />
    </g>)}
  </g>
}

function Flecks() {
  return <>
    {[[110,266],[650,272],[1070,214]].map(([cx, cy], group) =>
      <g key={cx} fill={["#e54720", "#ee325c", "#2854fe"][group]}>
        {Array.from({ length: 31 }, (_, i) => {
          const x = cx + i * 79 % 133 - 64
          const y = cy + i * 157 % (group === 1 ? 123 : 345) - (group === 1 ? 53 : 173)
          const r = 1 + i % 4 * .47
          return group === 2
            ? <rect key={i} x={x} y={y} width={r * 2} height={r * 2} opacity={.3 + i % 5 * .12}/>
            : <circle key={i} cx={x} cy={y} r={r} opacity={.3 + i % 5 * .12}/>
        })}
      </g>)}
    {[[725,103,1,"#68ddfc"],[1072,115,1.36,"#3162ff"],[707,369,.84,"#8150fa"],[1101,317,.6,"#5fabff"]].map(([x,y,s,color], i) =>
      <g key={x} transform={"translate(" + x + " " + y + ") scale(" + s + ")"}>
        <path className="loom-spark" fill={String(color)} style={{ animationDelay: -i * .85 + "s" }}
          d="M-5-15H5V-5H15V5H5V15H-5V5H-15V-5H-5Z"/>
      </g>)}
  </>
}

export function SiliconLoom() {
  const id = useId()
  return <svg className="silicon-loom" viewBox="0 0 1200 480" role="img" focusable="false"
    aria-label="A wooden loom weaves colorful threads into a blue Silicon with a sprout on its head.">
    <LoomDefs id={id}/>
    <DotMask id={id}/>
    <Flecks />
    <g mask={"url(#" + id + "ink)"}>
      <Loom id={id} />
      <Silk />
      <Roller id={id} />
    </g>
    <g transform="translate(660 10) scale(2)"><Silicon id={id} sash /></g>
  </svg>
}
