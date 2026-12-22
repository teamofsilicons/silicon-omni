export const bodyPath = "M80 60H160V70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H50V160H40V100H50V80H60V70H80Z"
export const leavesPath = "M110 60V50H90V40H80V20H100V30H110V40H120V30H130V20H150V40H140V50H120V60Z"

export function SiliconEyes({ color = "#091454" }: { color?: string }) {
  return <g className="loom-gaze">
    <g className="loom-eyes">
      <path fill={color} d="M80 110H100V140H80ZM130 110H150V140H130Z"/>
      <path fill="white" d="M80 110H85V115H80ZM130 110H135V115H130Z"/>
    </g>
  </g>
}

// Use the same 240-unit grid and stepped outline as the small agent in Passage.
export function Silicon({ id, sash = false }: { id: string; sash?: boolean }) {
  return <g>
    <defs>
      <path id={id + "body"} d={bodyPath}/>
      <path id={id + "leaves"} d={leavesPath}/>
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
      {sash && <clipPath id={id + "cut"}><use href={"#" + id + "body"}/></clipPath>}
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
      {sash && <g clipPath={"url(#" + id + "cut)"}>
        <path d="M40 130Q120 172 200 130V154Q120 198 40 154Z" fill={"url(#" + id + "silk)"}/>
        <path d="M40 130Q120 172 200 130M40 154Q120 198 200 154" fill="none" stroke="#ffc145" strokeWidth="2.5"/>
        {[[60,151,22],[90,160,11],[120,164,0],[150,160,-11],[180,151,-22]].map(([x,y,angle], i) =>
          <use key={x} href={"#" + id + "diamond"} transform={"translate(" + x + " " + y + ") rotate(" + angle + ") scale(.53)"}
            color={i % 2 ? "#ffdc60" : "#56f6ff"} />)}
      </g>}
      <path fill="#b4faff" d="M60 135H75V140H60ZM155 135H170V140H155Z"/>
      <SiliconEyes/>
    </g>
  </g>
}

export function DotMask({ id }: { id: string }) {
  return <defs>
    <pattern id={id + "dots"} width="5" height="5" patternUnits="userSpaceOnUse">
      <circle cx="2.5" cy="2.5" r="2.48" fill="white"/>
    </pattern>
    <mask id={id + "ink"} maskUnits="userSpaceOnUse" x="0" y="0" width="1200" height="480">
      <rect width="1200" height="480" fill="white" opacity=".14"/>
      <rect width="1200" height="480" fill={"url(#" + id + "dots)"}/>
    </mask>
  </defs>
}
