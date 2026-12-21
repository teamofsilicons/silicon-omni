import { useId } from "react"
import { DotMask, Silicon } from "./Silicon"
import { scenes, type SceneId } from "./scenes"
import { Wings } from "./Wings"
import { Prism } from "./Prism"
import { Wave } from "./Wave"
import { Orbit } from "./Orbit"
import { Rocket } from "./Rocket"
import "./scenes.css"

const art = { wings: Wings, prism: Prism, wave: Wave, orbit: Orbit, rocket: Rocket }

export function SiliconArt({ scene }: { scene: SceneId }) {
  const id = useId()
  const Scene = art[scene]
  return <svg className="silicon-art" viewBox="0 0 1200 480" role="img" focusable="false"
    data-scene={scene} aria-label={scenes.find(item => item.id === scene)!.alt}>
    <DotMask id={id}/>
    <Scene id={id}><Silicon id={id}/></Scene>
  </svg>
}
