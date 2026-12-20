import { PaperPlaneTilt } from "@phosphor-icons/react"
import { Copy } from "../Copy"
import { guide, question } from "./stories"

export function Ask() {
  return <aside className="zoom-ask" aria-label="Ask your agent">
    <div>
      <strong><PaperPlaneTilt weight="fill" aria-hidden /> Ask your agent</strong>
      <p id="zoom-question" tabIndex={-1}>{question}{" "}<a href={guide}>{guide}</a></p>
    </div>
    <Copy text={question + " " + guide} label="Copy" target="zoom-question" />
  </aside>
}
