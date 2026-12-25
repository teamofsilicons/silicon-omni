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
import { overture } from "./prints/overture"
import { keys } from "./prints/keys"
import { strings } from "./prints/strings"
import { chorus } from "./prints/chorus"
import { jazz } from "./prints/jazz"
import "./focus.css"

const draw = { downbeat, songbirds, confluence, leaf, rhapsody, overture, keys, strings, chorus, jazz }

type Drawing = ReturnType<typeof strings>

export function PrintArt({ scene }: { scene: PrintId }) {
  return <Print scene={scene} alt={sceneSelection(scene).alt} drawing={draw[scene]()} />
}

export function Print({ scene, alt, drawing }: { scene: string; alt: string; drawing: Drawing }) {
  const id = useId()
  const { plate, left, right, pose, details, parts } = drawing
  return <svg className="silicon-art" viewBox="0 0 1200 480" data-scene={scene} role="img"
    focusable="false" aria-label={alt} data-matrix="">
    <defs>
      <ExchangePatterns id={id}/>
      <clipPath id={id+"left"} data-hover=""><path d={left} transform="translate(-2.5 -2.5) scale(5)"/></clipPath>
      <clipPath id={id+"right"} data-hover=""><path d={right} transform="translate(-2.5 -2.5) scale(5)"/></clipPath>
    </defs>
    <FocusMatrix plate={plate} illustrated/>
    <Exchange id={id} clip="left" color="blue"/>
    <Exchange id={id} clip="right" color="red"/>
    {pose && <g transform={pose}><SiliconEyes color="#081445"/></g>}
    <g className="focus-detail" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {details.map((path, i) => <path key={i} {...path}/>)}
    </g>
    {parts.map(part => <g key={part.name} data-part={part.name}>
      <FocusMatrix plate={part.plate} illustrated/>
      {part.details.length > 0 && <g className="focus-detail" fill="none" strokeLinecap="round" strokeLinejoin="round">
        {part.details.map((path, i) => <path key={i} {...path}/>)}
      </g>}
    </g>)}
    <Unveil/>
  </svg>
}
