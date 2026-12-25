import { ArrowRight, ArrowUpRight } from "@phosphor-icons/react/dist/ssr"
import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Copy } from "@/app/landing/Copy"
import { CATEGORIES_REVISION } from "@/lib/omni-data"
import { categories, sitemap } from "../../facts"
import { groups, readers, type Row } from "./rows"
import { Reach } from "./Reach"
import "./specsheet.css"

const total = groups.reduce((sum, { rows }) => sum + rows.length, 0)
const ranks = Math.max(...categories.map(({ models }) => models.length))

function Line({ row, id }: { row: Row; id: string }) {
  const { name, value, detail, command, link, note, mono } = row
  return <tr data-for={row.for.join(" ")}>
    <th scope="row">{name}</th>
    <td className={mono ? "mono" : undefined}>{value}{note && <sup><a href={"#spec-note-" + note} aria-label={"Note " + note}>{note}</a></sup>}</td>
    <td>{detail}</td>
    <td>
      {command && <span className="run"><code id={id} tabIndex={-1}>{command}</code><Copy text={command} name={"Copy the command for " + name.toLowerCase()} target={id} /></span>}
      {link && <a href={link[1]}>{link[0]} <ArrowRight aria-hidden size={12} /></a>}
    </td>
  </tr>
}

export default function Specsheet() {
  return <div className="site-specsheet">
    <header>
      <h2>Silicon Omni<br />Datasheet</h2>
      <dl>
        <div><dt>What it is</dt><dd>The layer between your agents and the accounts that run them</dd></div>
        <div><dt>Runs on</dt><dd>Your machine or your server</dd></div>
        <div><dt>Work lists</dt><dd>Revision {CATEGORIES_REVISION}</dd></div>
        <div><dt>Contents</dt><dd>{groups.length} groups, {total} rows</dd></div>
      </dl>
      <ButtonLink href="#get-started" size="sm">Get started</ButtonLink>
    </header>

    <div className="bar">
      <fieldset>
        <legend>Highlight rows for</legend>
        <label><input type="radio" name="spec-reader" id="spec-all" defaultChecked />All</label>
        {readers.map(([id, label]) => <label key={id}><input type="radio" name="spec-reader" id={"spec-" + id} />{label}</label>)}
      </fieldset>
      <nav aria-label="Groups">{groups.map(({ id, title }) => <a key={id} href={"#spec-group-" + id}>{title}</a>)}</nav>
    </div>

    {groups.map(({ id, title, rows }) => <section key={id} id={"spec-group-" + id} aria-labelledby={"spec-title-" + id}>
      <h3 id={"spec-title-" + id}>{title}<span>{rows.length}</span></h3>
      <table className="rows">
        <colgroup><col /><col /><col /><col /></colgroup>
        <thead><tr><th scope="col">Property</th><th scope="col">Value</th><th scope="col">Detail</th><th scope="col">Command or link</th></tr></thead>
        <tbody>{rows.map((row, i) => <Line key={row.name} row={row} id={`spec-${id}-${i}`} />)}</tbody>
      </table>
      {id === "routing" && <div className="scroll" tabIndex={0} role="region" aria-label="Model order by kind of work"><table className="grid ladder">
        <caption>Default order by kind of work. Omni takes the first one your accounts can run.</caption>
        <thead><tr><th scope="col">Work</th>{Array.from({ length: ranks }, (_, i) => <th key={i} scope="col">{["1st", "2nd", "3rd"][i] ?? i + 1 + "th"}</th>)}</tr></thead>
        <tbody>{categories.map(({ id, label, models }) => <tr key={id}>
          <th scope="row">{label}</th>
          {Array.from({ length: ranks }, (_, i) => {
            const [family, name, , effort, fast] = models[i]?.split("/") ?? []
            return <td key={i} data-family={family}>{name ? <>{name === "glm" ? "GLM" : name}<small>{effort}{fast && ", fast"}</small></> : <span aria-hidden>–</span>}</td>
          })}
        </tr>)}</tbody>
      </table></div>}
      {id === "plugins" && <div className="scroll" tabIndex={0} role="region" aria-label="Model families by plugin"><Reach /></div>}
    </section>)}

    <ol className="notes">
      <li id="spec-note-1">Plugins report the plan. You can correct any of them with <code>omni route tier</code>.</li>
      <li id="spec-note-2">Files stay on the machine. Prompts still go to the providers in your route.</li>
      <li id="spec-note-3">Removing someone stops new downloads. It doesn’t delete copies they already have.</li>
    </ol>

    <footer>
      <h3>See also</h3>
      {sitemap.map(({ title, links }) => <nav key={title} aria-label={title}>
        <strong>{title}</strong>
        {links.map(([label, href]) => <a key={href} href={href}>{label}{href.startsWith("http") && <ArrowUpRight aria-hidden size={11} />}</a>)}
      </nav>)}
    </footer>
  </div>
}
