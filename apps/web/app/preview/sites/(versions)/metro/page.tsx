import type { CSSProperties } from "react"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Mark } from "@/app/mark"
import { sitemap } from "../../facts"
import { Network } from "./Network"
import "./metro.css"

const colors = ["#e8412f", "#3460f0", "#0b8f78"]

export default function Metro() {
  return <div className="site-metro">
    <Network />
    <section className="platform">
      <h2>Start with one line.</h2>
      <p>Connect an account you already pay for. Add the rest when you need them.</p>
      <ButtonLink href="#get-started">Get started</ButtonLink>
    </section>
    <footer>
      <a className="home" href="#start"><Mark h={13} ramp /> Station index</a>
      {sitemap.map(({ title, links }, i) => <nav key={title} aria-label={title} style={{ "--line": colors[i] } as CSSProperties}>
        <strong>{title}</strong>
        <ul>{links.map(([label, href]) => <li key={href}><a href={href}>{label}</a></li>)}</ul>
      </nav>)}
    </footer>
  </div>
}
