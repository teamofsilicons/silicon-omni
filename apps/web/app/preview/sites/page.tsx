import type { Metadata } from "next"
import Link from "next/link"
import { versionPath, versions } from "./versions"
import "./sites.css"

export const metadata: Metadata = {
  title: "Twenty sites for Omni · Silicon Omni", robots: { index: false, follow: false },
}

export default function SitesPage() {
  return <main className="edition sites-gallery">
    <h1>Twenty sites below one hero</h1>
    <p>Open any version, then use the arrow keys to move to the next.</p>
    <ol>{versions.map(({ id, name, idea }, i) => <li key={id}>
      <Link prefetch={false} href={versionPath(id) + "#site"}>
        <img src={`/preview-sites/${id}.webp`} alt="" width="800" height="500" loading="lazy" />
        <h2><b>{i + 1}</b>{name}</h2><p>{idea}</p>
      </Link>
    </li>)}</ol>
  </main>
}
