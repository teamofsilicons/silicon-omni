"use client"

import { useEffect, useState, type MouseEvent } from "react"
import { flushSync } from "react-dom"
import { ArrowRight } from "@phosphor-icons/react"
import { useMotion } from "@/app/landing/Edition"
import { Copy } from "@/app/landing/Copy"
import { Bits } from "./Bits"
import { columns, paths, type ColumnId, type PathId } from "./content"

export function Paths() {
  // Until the script runs, all four paths are stacked and the choices are plain links to them.
  const [chosen, setChosen] = useState<PathId>()
  const [opened, setOpened] = useState<ColumnId>()
  const animate = useMotion()

  useEffect(() => {
    const read = () => setChosen(now => paths.find(({ id }) => location.hash === "#path-" + id)?.id ?? now ?? "agents")
    read()
    window.addEventListener("hashchange", read)
    return () => window.removeEventListener("hashchange", read)
  }, [])

  function rearrange(change: () => void) {
    if (animate && "startViewTransition" in document) document.startViewTransition(() => flushSync(change))
    else change()
  }
  function choose(event: MouseEvent, id: PathId) {
    event.preventDefault()
    window.history.replaceState(null, "", "#path-" + id)
    rearrange(() => { setChosen(id); setOpened(undefined) })
  }

  return <>
    <nav className="sentence" aria-label="What you are building" data-path={chosen ?? "agents"}>
      <h2>I’m building with</h2>
      <ul>{paths.map(({ id, phrase }) => <li key={id}>
        <a href={"#path-" + id} aria-current={chosen === id || undefined} onClick={event => choose(event, id)}>{phrase}</a>
      </li>)}</ul>
      <Bits of={chosen ?? "agents"} />
    </nav>
    {paths.map(({ id: path, phrase, order, commands, next }) => {
      const spare = opened && order.indexOf(opened) > 2 ? opened : undefined
      const shown: ColumnId[] = spare ? [order[0], order[1], spare, ...order.slice(2).filter(id => id !== spare)] : [...order]
      return <section key={path} id={"path-" + path} className="path" data-path={path} hidden={chosen !== undefined && chosen !== path} aria-label={"Building with " + phrase}>
        <div className="columns">{shown.map((id, i) => {
          const { label, title, body, link, demo } = columns[id]
          return <article key={id} data-column={id} data-size={i ? i < 3 ? "medium" : "narrow" : "large"}>
            {i < 3 ? <>
              <h3>{title}</h3>
              <p>{body[path] ?? body.any}</p>
              <div className="demo">{demo}</div>
              <a className="read-on" href={link[1]}>{link[0]} <ArrowRight aria-hidden size={16} /></a>
            </> : <button type="button" onClick={() => rearrange(() => setOpened(id))} aria-label={"Open " + label}><span>{label}</span></button>}
          </article>
        })}</div>
        <div className="run">
          <h3>Run these first</h3>
          <dl>{commands.map(([what, command], i) => <div key={command}>
            <dt>{what}</dt><dd><code id={`run-${path}-${i}`}>{command}</code><Copy text={command} name={"Copy: " + what} target={`run-${path}-${i}`} /></dd>
          </div>)}</dl>
        </div>
        <a className="next" href={next[1]}>{next[0]} <ArrowRight aria-hidden /></a>
      </section>
    })}
  </>
}
