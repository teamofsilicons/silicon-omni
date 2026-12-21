import { useId } from "react"
import { bodyPath, leavesPath, SiliconEyes } from "./Silicon"
import { avatar, faceX, print, rayHeight, rayStarts } from "./focusInk"
import { sceneSelection } from "./scenes"
import "./focus.css"

function Strokes({ paths }: { paths: Map<string, string> }) {
  return <>{Array.from(paths, ([ink, d]) => <path key={ink} stroke={ink} d={d}/>)}</>
}

// A short stroked segment takes the shape of its end caps. This keeps the
// print editable without a separate SVG element for every dot and tile.
function Ink({ layer }: { layer: typeof avatar }) {
  return <g strokeWidth="5.82" strokeLinecap="round" fill="none">
    <Strokes paths={layer.dots}/>
    <g strokeLinecap="square"><Strokes paths={layer.tiles}/></g>
    <g strokeWidth=".78" strokeLinejoin="round" opacity=".81"><Strokes paths={layer.type}/></g>
  </g>
}

export function FocusArt() {
  const id = useId()
  const ref = (name: string) => "url(#" + id + name + ")"
  return <svg className="silicon-art" viewBox="0 0 1200 480" data-scene="focus" role="img"
    focusable="false" aria-label={sceneSelection("focus").alt}>
    <defs>
      <filter id={id + "soft"} x="-.1" y="-.1" width="1.2" height="1.2">
        <feGaussianBlur stdDeviation="4.4"/>
      </filter>
      <radialGradient id={id + "flare"}>
        <stop stopColor="white"/><stop offset=".18" stopColor="#fff" stopOpacity=".96"/>
        <stop offset=".49" stopColor="#acffff" stopOpacity=".59"/><stop offset="1" stopColor="#67dfff" stopOpacity="0"/>
      </radialGradient>
      <clipPath id={id + "silhouette"}>
        <path transform="scale(1.8) translate(-40 -20)" d={bodyPath + leavesPath}/>
      </clipPath>
      <g id={id + "glass"}><Ink layer={print}/></g>
      <g id={id + "silicon"} clipPath={ref("silhouette")}><Ink layer={avatar}/></g>
    </defs>
    <g fill="none" opacity=".49" strokeWidth="3.25" strokeLinecap="square">
      <Strokes paths={print.dust}/>
      <g strokeLinecap="round" strokeWidth=".8"><Strokes paths={print.muted}/></g>
    </g>
    <use href={"#" + id + "glass"} opacity=".38" filter={ref("soft")}/>
    <use href={"#" + id + "glass"}/>
    <g className="focus-light" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round">
      {rayStarts.map((x,i) => {
        const y = rayHeight(i)
        return <path key={x} d={"M" + x + " " + y + "H" + faceX(y) + "L558 267"} pathLength="100"
          strokeDasharray=".2 1.2 .5 1.2 1.4 102" strokeDashoffset="5" style={{ animationDelay: -i * .55 + "s" }}/>
      })}
      <path d="M561 267H839" pathLength="100" strokeDasharray="6 102" strokeDashoffset="8" strokeWidth="7"/>
    </g>
    <g transform="translate(558 267)">
      <g className="focus-flare">
        <circle r="80" fill={ref("flare")}/>
        <path d="M0-64Q4-13 11-9T101 0Q16 4 9 9T0 66Q-4 15-10 9T-90 0Q-15-4-10-9T0-64" fill="white"/>
      </g>
    </g>
    <g transform="translate(828 90)">
      <g className="focus-silicon">
        <use href={"#" + id + "silicon"} filter={ref("soft")} opacity=".44"/>
        <use href={"#" + id + "silicon"}/>
        <g transform="scale(1.8) translate(-40 -20)">
          <path fill="#befbff" d="M60 135H75V140H60ZM155 135H170V140H155Z"/>
          <SiliconEyes/>
        </g>
      </g>
    </g>
  </svg>
}
