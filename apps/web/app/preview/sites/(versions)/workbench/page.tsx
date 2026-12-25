import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { sitemap } from "../../facts"
import { Workbench } from "./Workbench"
import "./workbench.css"

export default function WorkbenchPage() {
  return <div className="site-workbench">
    <header>
      <h2>Look around before you install.</h2>
      <p>This is an example of Omni on one computer. The switches work.</p>
      <div>
        <ButtonLink href="#get-started" size="sm">Get started</ButtonLink>
        <ButtonLink href="/docs" size="sm" variant="secondary">Read the docs</ButtonLink>
      </div>
    </header>
    <Workbench />
    <footer>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
        {links.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
      </nav>)}
    </footer>
  </div>
}
