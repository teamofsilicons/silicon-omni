import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Mark } from "../../mark"
import { SiliconArt } from "../../landing/illustrations/SiliconArt"
import { SceneDownload } from "../../landing/illustrations/SceneDownload"
import { scenes, scenePath } from "../../landing/illustrations/scenes"
import "../illustrations/gallery.css"
import "./silicons.css"

export const metadata: Metadata = {
  title: "Five ways to power a Silicon · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function SceneGallery() {
  return <main className="illustration-gallery scene-gallery">
    <header>
      <div><Mark h={12} ramp /> Silicon Omni</div>
      <h1>Five ways to power <span>a Silicon.</span></h1>
      <p>Open a scene to see it in motion. Use the arrows to compare all five.</p>
    </header>
    <ol>{scenes.map(({ id, name }, index) => <li key={id}>
      <Link className="art-preview" href={scenePath(id)} aria-label={"Preview " + name}>
        <SiliconArt scene={id} />
        <h2><span>0{index + 1}</span>{name}<ArrowUpRight size={17} aria-hidden /></h2>
      </Link>
      <SceneDownload scene={id} />
    </li>)}</ol>
  </main>
}
