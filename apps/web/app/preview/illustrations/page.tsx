import type { Metadata } from "next"
import Link from "next/link"
import { ArrowUpRight, DownloadSimple } from "@phosphor-icons/react/dist/ssr"
import { Mark } from "../../mark"
import { heroPath } from "../../landing/heroes"
import { illustrations, imagePath } from "../../landing/illustrations"
import { openingNumber } from "../../landing/openings"
import "./gallery.css"

export const metadata: Metadata = {
  title: "Ten illustrations · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function IllustrationGallery() {
  return <main className="illustration-gallery">
    <header>
      <div><Mark h={12} /> Silicon Omni</div>
      <h1>One Silicon. <span>Many models.</span></h1>
      <p>Open an illustration to see it after the scroll. Use ← and → to compare.</p>
    </header>
    <ol>{illustrations.map(({ id, title, alt }, index) => <li key={id}>
      <Link className="art-preview" href={heroPath(id, "passage") + "#hero"} prefetch={false}>
        <img src={imagePath(id)} width={1983} height={793} alt={alt} />
        <h2><span>{openingNumber(index)}</span>{title}<ArrowUpRight size={17} aria-hidden /></h2>
      </Link>
      <a className="art-download" href={imagePath(id)} download aria-label={"Download " + title + " as WebP"} title="Download WebP">
        <DownloadSimple size={18} aria-hidden />
      </a>
    </li>)}</ol>
  </main>
}
