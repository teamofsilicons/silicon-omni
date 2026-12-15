import { Copy } from "./Copy"

export function Commands({ id, title, text }: { id: string; title: string; text: string }) {
  return <div className="omni-code">
    <div><span>{title}</span><Copy text={text} name={"Copy " + title} target={id} /></div>
    <pre><code tabIndex={-1} id={id}>{text}</code></pre>
  </div>
}
