import Link from "next/link"
import { ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { Mark } from "../../mark"
import { SiliconArt } from "../../landing/illustrations/SiliconArt"
import { SceneDownload } from "../../landing/illustrations/SceneDownload"
import { encore, encoreGallery, prints, printGallery, prisms, prismGallery, scenes, scenePath } from "../../landing/illustrations/scenes"
import "../illustrations/gallery.css"
import "./silicons.css"

const collections = { scenes, prisms, prints, encore }

export function SceneGrid({ group = "scenes" }: { group?: keyof typeof collections }) {
  const collection = collections[group]
  return <main className="illustration-gallery scene-gallery">
    <header>
      <div><Mark h={12} ramp /> Silicon Omni</div>
      <h1>{group === "encore" ? <>The bird <span>orchestra.</span></>
        : group === "prints" ? <>Orchestra <span>&amp; river.</span></>
        : group === "prisms" ? <>Prism, <span>five ways.</span></> : <>Five ways to power <span>a Silicon.</span></>}</h1>
      {group === "prints" || group === "encore"
        ? <p>{group === "encore" ? <>Open <Link href={scenePath("strings")}>Strings</Link> and tap the conductor.</> : "Open a scene to preview the homepage."}{" "}
            <span className="scene-shortcuts">Use <kbd>←</kbd>&nbsp;<kbd>→</kbd> to switch and <kbd>Shift + H</kbd> to hide the controls. </span>
            {group === "prints" ? <Link href={encoreGallery}>The bird orchestra ↗</Link> : <Link href={printGallery}>Orchestra &amp; river ↗</Link>}
          </p>
        : group === "prisms"
        ? <p>Open a variation, then tap its name or press <kbd>O</kbd> to compare it with the <Link href={scenePath("prism")}>original Prism</Link>.</p>
        : <p>Open a scene to see it in motion. <Link href={prismGallery}>Explore five variations of Prism ↗</Link></p>}
    </header>
    <ol>{collection.map(({ id, name }, index) => <li key={id}>
      <Link className="art-preview" href={scenePath(id)} aria-label={"Preview " + name}>
        <SiliconArt scene={id} />
        <h2><span>0{index + 1}</span>{name}<ArrowUpRight size={17} aria-hidden /></h2>
      </Link>
      <SceneDownload scene={id} />
    </li>)}</ol>
  </main>
}
