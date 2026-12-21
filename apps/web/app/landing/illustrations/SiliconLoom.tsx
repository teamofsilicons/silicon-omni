import { useId } from "react"

// The warp, the loose silk and the embroidered hem share a palette. Each loose
// strand runs from the front beam to the point where it enters the weave.
const threads = [
  ["#ff9513", "M232 308C316 303 351 241 412 241S504 307 562 307C638 307 651 215 742 270"],
  ["#ff5732", "M247 311C320 313 359 260 419 259S504 321 566 317C638 312 665 235 742 280"],
  ["#ed1262", "M263 318C344 320 365 250 432 263S516 338 582 328S671 250 742 289"],
  ["#b527a3", "M291 325C349 323 371 277 440 278S532 311 602 301S687 268 742 298"],
  ["#0b88b9", "M325 327C385 289 396 274 453 276S557 302 613 305S687 277 742 308"],
  ["#2738a6", "M361 336C414 246 492 282 560 300S666 275 742 318"],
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
    <path d="M98 381 149 171H163L121 385ZM277 361 334 173H345L301 358Z" fill={post}/>
    <path d="M97 381 149 171M277 361 334 173" stroke="#8e1822" strokeWidth="6"/>
    <use href={"#" + id + "foot"} transform="translate(327 372) scale(.8 .95)" />
    <use href={"#" + id + "foot"} x="153" y="397" />
    {[159, 343].map((x, i) => <g key={x} transform={"translate(" + x + " " + (138 + 4 * i) + ")"}>
      <rect x="-11" y="18" width="22" height={246 - i * 33} fill={post} rx="4" />
      <use href={"#" + id + "knob"}/>
      <path d="M-10 45H10V61L-10 55ZM-10 106H10V115L-10 111Z" fill="#6b092f" opacity=".55"/>
    </g>)}
    <g transform="rotate(1 244 170)">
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
      <path d="M0 176Q8 231 21 269L39 316" stroke={ink} strokeWidth="6" fill="none" />
      <path d="M-1 188 13 241" stroke="#fff4ca" strokeWidth="2.5" strokeDasharray="5 4" opacity=".7"/>
      <rect x="-3" y="174" width="7" height="13" rx="2" fill={ink} />
    </g>)}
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

// Use the same 240-unit grid and stepped outline as the small agent in Passage.
// The hem is woven from the same repeating motif as the roller.
function Silicon({ id }: Parts) {
  return <g transform="translate(660 10) scale(2)">
    <defs>
      <path id={id + "body"} d="M80 60H160V70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H50V160H40V100H50V80H60V70H80Z"/>
      <path id={id + "leaves"} d="M110 60V50H90V40H80V20H100V30H110V40H120V30H130V20H150V40H140V50H120V60Z"/>
      <linearGradient id={id + "blue"} x1=".31" y1="0" x2=".61" y2="1">
        <stop stopColor="#59e6ff"/><stop offset=".25" stopColor="#209cff"/>
        <stop offset=".61" stopColor="#1645f9"/><stop offset=".86" stopColor="#3022ae"/>
        <stop offset="1" stopColor="#733df6"/>
      </linearGradient>
      <linearGradient id={id + "azure"} x2=".25" y2="1">
        <stop stopColor="#96f5ff"/><stop offset=".46" stopColor="#37c5ff"/><stop offset="1" stopColor="#2177fb"/>
      </linearGradient>
      <pattern id={id + "tiles"} width="5" height="5" patternUnits="userSpaceOnUse">
        <rect x=".17" y=".17" width="4.66" height="4.66" rx=".92" fill="white"/>
      </pattern>
      <mask id={id + "pixel"}>
        <rect width="240" height="240" fill={"url(#" + id + "tiles)"}/>
      </mask>
      <clipPath id={id + "cut"}><use href={"#" + id + "body"}/></clipPath>
      <filter id={id + "glow"} x="-.3" y="-.3" width="1.6" height="1.6">
        <feGaussianBlur stdDeviation="5"/>
      </filter>
      <g id={id + "face"}>
        <use href={"#" + id + "body"} fill={"url(#" + id + "blue)"}/>
        <use href={"#" + id + "leaves"} fill={"url(#" + id + "azure)"}/>
      </g>
    </defs>
    <use href={"#" + id + "face"} opacity=".38" filter={"url(#" + id + "glow)"}/>
    <g mask={"url(#" + id + "pixel)"}>
      <use href={"#" + id + "face"}/>
      <path fill="#b0fdff" opacity=".74" d="M80 20H90V30H80ZM130 20H150V30H130ZM80 60H110V70H80ZM120 60H130V70H120ZM60 70H80V80H60ZM50 80H60V100H50ZM40 100H50V115H40Z"/>
      <path fill="#72e9ff" opacity=".65" d="M90 30H100V40H90ZM100 70H115V80H100ZM70 80H90V90H70ZM60 100H70V110H60ZM100 90H110V100H100ZM145 80H155V90H145ZM50 115H60V125H50Z"/>
      <path fill="#13259d" opacity=".43" d="M130 40H140V50H130ZM160 70H180V80H160ZM180 85H190V100H180ZM175 100H185V110H175ZM190 100H200V160H190ZM80 185H90V200H80ZM150 180H160V200H150ZM155 95H165V100H155Z"/>
      <path fill="#afd6ff" opacity=".38" d="M125 80H130V90H125ZM170 90H175V95H170ZM65 95H70V100H65ZM90 190H100V200H90ZM140 190H150V200H140Z"/>
      <g clipPath={"url(#" + id + "cut)"}>
        <path d="M40 130Q120 172 200 130V154Q120 198 40 154Z" fill={"url(#" + id + "silk)"}/>
        <path d="M40 130Q120 172 200 130M40 154Q120 198 200 154" fill="none" stroke="#ffc145" strokeWidth="2.5"/>
        {[[60,151,22],[90,160,11],[120,164,0],[150,160,-11],[180,151,-22]].map(([x,y,angle], i) =>
          <use key={x} href={"#" + id + "diamond"} transform={"translate(" + x + " " + y + ") rotate(" + angle + ") scale(.53)"}
            color={i % 2 ? "#ffdc60" : "#56f6ff"} />)}
      </g>
      <path fill="#b4faff" d="M60 135H75V140H60ZM155 135H170V140H155Z"/>
      <g className="loom-gaze">
        <g className="loom-eyes">
          <path fill="#091454" d="M80 110H100V140H80ZM130 110H150V140H130Z"/>
          <path fill="white" d="M80 110H85V115H80ZM130 110H135V115H130Z"/>
        </g>
      </g>
    </g>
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
    <defs>
      <pattern id={id + "dots"} width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="2.5" cy="2.5" r="2.48" fill="white"/>
      </pattern>
      <mask id={id + "ink"} maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="480">
        <rect width="1200" height="480" fill="white" opacity=".14"/>
        <rect width="1200" height="480" fill={"url(#" + id + "dots)"}/>
      </mask>
    </defs>
    <Flecks />
    <g mask={"url(#" + id + "ink)"}>
      <Loom id={id} />
      <Silk />
      <Roller id={id} />
    </g>
    <Silicon id={id} />
  </svg>
}
