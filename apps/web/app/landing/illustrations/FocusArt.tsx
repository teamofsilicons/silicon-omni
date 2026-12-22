import { useId } from "react"
import { bodyPath, SiliconEyes } from "./Silicon"
import { FocusMatrix } from "./FocusMatrix"
import { bands, beam, depth, front, leaves, pose, side } from "./focusInk"
import { crystal, spectrum, sprout } from "./focusPlates"
import { sceneSelection } from "./scenes"
import { ExchangePatterns, Exchange, Ripple, Unveil } from "./MatrixLayers"
import "./focus.css"

const glass = crystal(), rays = spectrum(), silicon = sprout()

function Screens({ id }: { id: string }) {
  return <defs>
    <clipPath id={id+"input"} data-hover="">
      {bands.map(band => <path key={band.shape} d={band.shape}/>)}
    </clipPath>
    <clipPath id={id+"glass"} data-hover="">
      <path d={front}/><path d={side}/><path d={beam}/>
    </clipPath>
    <clipPath id={id+"body"} data-hover="">
      {[bodyPath, depth, ...leaves].map(d => <path key={d} d={d} transform={pose}/>)}
    </clipPath>
    <ExchangePatterns id={id}/>
  </defs>
}

export function FocusArt() {
  const id = useId()
  return <svg className="silicon-art" viewBox="0 0 1200 480" data-scene="focus" role="img"
    focusable="false" aria-label={sceneSelection("focus").alt} data-matrix="">
    <Screens id={id}/>
    <FocusMatrix plate={glass}/>
    <Exchange id={id} clip="glass" color="blue"/>
    <FocusMatrix plate={rays}/>
    <Exchange id={id} clip="input" color="blue"/>
    <g className="focus-silicon">
      <FocusMatrix plate={silicon}/>
      <Exchange id={id} clip="body" color="red"/>
      <Ripple/>
      <g transform={pose}><SiliconEyes/></g>
    </g>
    <Unveil/>
  </svg>
}
