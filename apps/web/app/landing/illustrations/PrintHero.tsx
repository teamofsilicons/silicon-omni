import { Scene } from "../heroes/Hero"
import type { Illustration } from "./index"
import { MovingPrint } from "./MovingPrint"
import "./hero.css"

type Props = { art: { id: Illustration; alt: string }; paired: boolean }

export function PrintHero({ art, paired }: Props) {
  return <Scene id={art.id}>
    <MovingPrint id={art.id} alt={art.alt} paired={paired} />
  </Scene>
}
