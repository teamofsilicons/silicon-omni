import { useId } from "react"
import { FocusMatrix } from "./FocusMatrix"
import { ExchangePatterns, Exchange, Unveil } from "./MatrixLayers"
import { SiliconEyes } from "./Silicon"
import { sceneSelection, type PrintId } from "./scenes"
import { downbeat } from "./prints/downbeat"
import { songbirds } from "./prints/songbirds"
import { confluence } from "./prints/confluence"
import { leaf } from "./prints/leaf"
import { rhapsody } from "./prints/rhapsody"
import "./focus.css"

const draw = { downbeat, songbirds, confluence, leaf, rhapsody }

export function PrintArt({ scene }: { scene: PrintId }) {
  const id = useId()
  const { plate, left, right, pose, details } = draw[scene]()
  return <svg className="silicon-art" viewBox="0 0 1200 480" data-scene={scene} role="img"
    focusable="false" aria-label={sceneSelection(scene).alt} data-matrix="">
    <defs>
      <ExchangePatterns id={id}/>
      <clipPath id={id+"left"} data-hover=""><path d={left} transform="translate(-2.5 -2.5) scale(5)"/></clipPath>
      <clipPath id={id+"right"} data-hover=""><path d={right} transform="translate(-2.5 -2.5) scale(5)"/></clipPath>
    </defs>
    <FocusMatrix plate={plate} illustrated/>
    <Exchange id={id} clip="left" color="blue"/>
    <Exchange id={id} clip="right" color="red"/>
    <g transform={pose}><SiliconEyes color="#081445"/></g>
    <g className="focus-detail" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {details.map((path, i) => <path key={i} {...path}/>)}
    </g>
    <Unveil/>
  </svg>
}
