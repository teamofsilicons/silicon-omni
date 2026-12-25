import type { Metadata } from "next"
import Link from "next/link"
import { Mark } from "../../mark"
import { Mosaic } from "./Mosaic"
import { ideaPath, ideas, sets } from "./ideas"
import "../illustrations/gallery.css"
import "./ideas.css"

export const metadata: Metadata = {
  title: "Hero ideas · Silicon Omni",
  robots: { index: false, follow: false },
}

export default function IdeaGallery() {
  return <main className="illustration-gallery idea-gallery">
    <header>
      <div><Mark h={12} ramp /> Silicon Omni</div>
      <h1>{ideas.length} ideas <span>for the hero.</span></h1>
      <p>Move your pointer over a picture to play with it. Click to see it on the homepage.</p>
      <ul className="idea-key" aria-label="What the marks mean">
        <li><svg viewBox="0 0 12 12" aria-hidden><circle cx="6" cy="6" r="5" fill="#ff5a26" /></svg>Dots are people</li>
        <li><svg viewBox="0 0 12 12" aria-hidden><path d="M1 1h10v10H1z" fill="#1f55ef" /></svg>Squares are agents and apps</li>
        <li><svg viewBox="0 0 34 12" aria-hidden>
          <path d="M6 1l5.5 10H.5z" fill="#e0246e" /><path d="M15 1h4v10h-4z" fill="#0d9a6c" /><path d="M28 0l6 6-6 6-6-6z" fill="#7a3cf0" />
        </svg>Triangles, bars and diamonds are models</li>
      </ul>
    </header>
    {sets.map(set => <section key={set.title}>
      <header><h2>{set.title}</h2><p>{set.note}</p></header>
      <ol>{set.ideas.map(({ id, name, headline, hover, alt }) => <li key={id} id={id}>
        <Link className="art-preview" href={ideaPath(id)} prefetch={false} aria-label={"Open " + name + " on the homepage"}>
          <Mosaic id={id} alt={alt} />
          <h3><span>{ideas.findIndex(idea => idea.id === id) + 1}</span>{name}</h3>
        </Link>
        <p>{headline.join(" ")}</p>
        <small>{hover}</small>
      </li>)}</ol>
    </section>)}
  </main>
}
