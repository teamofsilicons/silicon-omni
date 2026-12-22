import { useId } from "react"
import { DotMask, Silicon } from "./Silicon"
import { allScenes, isPrint, type SceneId } from "./scenes"
import { PrintArt } from "./PrintArt"
import { Wings } from "./Wings"
import { Prism } from "./Prism"
import { FocusArt } from "./FocusArt"
import { Aurora, Relay, Halo, Portal } from "./PrismStudies"
import { Wave } from "./Wave"
import { Orbit } from "./Orbit"
import { Rocket } from "./Rocket"
import "./scenes.css"

const art = {
  wings: Wings, prism: Prism, wave: Wave, orbit: Orbit, rocket: Rocket,
  aurora: Aurora, relay: Relay, halo: Halo, portal: Portal,
}

export function SiliconArt({ scene }: { scene: SceneId }) {
  const id = useId()
  if (scene === "focus") return <FocusArt />
  if (isPrint(scene)) return <PrintArt scene={scene} />
  const Scene = art[scene]
  return <svg className="silicon-art" viewBox="0 0 1200 480" role="img" focusable="false"
    data-scene={scene} aria-label={allScenes.find(item => item.id === scene)!.alt}>
    <DotMask id={id}/>
    <Scene id={id}><Silicon id={id}/></Scene>
  </svg>
}
