import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight, DownloadSimple, Play } from "@phosphor-icons/react/dist/ssr"
import { Mark } from "../../mark"
import { heroPath } from "../../landing/heroes"
import { imagePath, printSets, type Illustration } from "../../landing/illustrations"
import { openingNumber } from "../../landing/openings"
import "./gallery.css"

export const metadata: Metadata = {
  title: "Omni in motion · Silicon Omni",
  robots: { index: false, follow: false },
}

function Prints({ prints }: { prints: typeof printSets[number]["prints"] }) {
  return <ol>{prints.map(({ id, title, alt }, index) => <li key={id}>
    <Link className="art-preview" href={heroPath(id, "passage") + "#play"} prefetch={false} aria-label={"Play " + title}>
      <img src={imagePath(id)} width={1983} height={793} alt={alt} loading={index < 2 && prints === printSets[0].prints ? "eager" : "lazy"} />
      <h2><span>{openingNumber(index)}</span>{title}<Play size={14} weight="fill" aria-hidden /></h2>
    </Link>
    <a className="art-download" href={imagePath(id)} download aria-label={"Download " + title + " as WebP"} title="Download WebP">
      <DownloadSimple size={18} aria-hidden />
    </a>
  </li>)}</ol>
}

function Compare({ href, refs }: { href: string; refs: [Illustration, string][] }) {
  return <nav aria-label="Compare with earlier illustrations">
    <a href={href}>Previous ten ↓</a>
    {refs.map(([id, label]) =>
      <Link key={id} prefetch={false} href={heroPath(id, "passage") + "#play"}>
        {label} <ArrowUpRight size={13} aria-hidden />
      </Link>)}
  </nav>
}

export default function IllustrationGallery() {
  return <main id="top" className="illustration-gallery">
    <header>
      <div><Mark h={12} /> Silicon Omni</div>
      <h1>One Silicon. <span>Many models.</span></h1>
      <p>Choose a scene to play its reveal. Scroll back through it, or use ← and → to compare.</p>
      <Compare href="#motion" refs={[["cuttlefish", "Ripple"], ["flying-dragon", "Glider"], ["flying-loom", "Manta"]]} />
    </header>
    <Prints prints={printSets[0].prints} />
    {printSets.slice(1).map(({ anchor, title, prints }) => <section key={anchor} id={anchor}>
      <header>
        <h2>{title}</h2>
        <a href="#top">Back to the new scenes ↑</a>
        {anchor === "motion" && <Compare href="#originals" refs={[["mechanical-diver", "Diver"], ["weaver", "Loom"], ["chameleon", "Lizard"]]} />}
      </header>
      <Prints prints={prints} />
    </section>)}
  </main>
}
