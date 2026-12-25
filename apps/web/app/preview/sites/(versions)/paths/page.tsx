import { Fragment } from "react"
import { sitemap } from "../../facts"
import { Paths } from "./Paths"
import "./paths.css"

export default function PathsPage() {
  return <div className="site-paths">
    <Paths />
    <footer>
      <p>If the defaults already suit you, the <a href="/power-users">power users’ field guide</a> shows how to change them.</p>
      <nav aria-label="Site">{sitemap.map(({ title, links }, i) => <Fragment key={title}>
        {["Go straight to the ", " Look up how to ", " Developers can open the "][i]}
        {links.map(([label, href], n) => <Fragment key={href}>
          {n > 0 && (n === links.length - 1 ? " or " : ", ")}<a href={href}>{i === 1 ? label[0].toLowerCase() + label.slice(1) : label}</a>
        </Fragment>)}.
      </Fragment>)}</nav>
    </footer>
  </div>
}
