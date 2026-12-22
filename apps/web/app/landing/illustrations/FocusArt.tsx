import { useId } from "react"
import { bodyPath, SiliconEyes } from "./Silicon"
import { FocusMatrix } from "./FocusMatrix"
import { bands, beam, depth, front, leaves, pose, side } from "./focusInk"
import { crystal, spectrum, sprout } from "./focusPlates"
import { sceneSelection } from "./scenes"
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
    <pattern id={id+"blue"} data-hover="" x="-2.5" y="-2.5" width="35" height="30" patternUnits="userSpaceOnUse">
      <path fill="#1946ff" d="M0 5h5v5H0zM20 0h5v5h-5zM15 15h5v5h-5zM30 25h5v5h-5z"/>
      <path fill="#97f8ff" d="M25 10h5v5h-5zM5 20h5v5H5z"/>
    </pattern>
    <pattern id={id+"red"} data-hover="" x="-2.5" y="-2.5" width="35" height="30" patternUnits="userSpaceOnUse">
      <path fill="none" strokeLinecap="round" strokeWidth="5" stroke="#ff5021" d="M2.5 7.5h.01M22.5 2.5h.01M17.5 17.5h.01M32.5 27.5h.01"/>
      <path fill="none" strokeLinecap="round" strokeWidth="5" stroke="#ffba26" d="M27.5 12.5h.01M7.5 22.5h.01"/>
    </pattern>
  </defs>
}

// The pattern stays registered to the paper. Only the small area revealing it moves.
function Exchange({ id, clip, color }: { id: string; clip: string; color: string }) {
  return <g data-hover="" className="focus-brush" opacity="0" clipPath={"url(#"+id+clip+")"} fill={"url(#"+id+color+")"}>
    <circle r="86" opacity=".22"/><circle r="63" opacity=".46"/><circle r="36" opacity=".84"/>
  </g>
}

export function FocusArt() {
  const id = useId()
  return <svg className="silicon-art" viewBox="0 0 1200 480" data-scene="focus" role="img"
    focusable="false" aria-label={sceneSelection("focus").alt}>
    <Screens id={id}/>
    <FocusMatrix plate={glass}/>
    <Exchange id={id} clip="glass" color="blue"/>
    <FocusMatrix plate={rays}/>
    <Exchange id={id} clip="input" color="blue"/>
    <g className="focus-silicon">
      <FocusMatrix plate={silicon}/>
      <Exchange id={id} clip="body" color="red"/>
      <g transform={pose}><SiliconEyes/></g>
    </g>
    <g className="focus-unveil" data-hover="" fill="none" stroke="white" shapeRendering="crispEdges"
      transform="translate(-2.5 0) scale(5)"/>
  </svg>
}
