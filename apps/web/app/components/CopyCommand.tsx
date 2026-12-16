"use client"

import { useId } from "react"
import { Commands } from "../landing/Commands"
import { Copy } from "../landing/Copy"

export function CopyCommand({ text, label }: { text: string; label?: string }) {
  const id = "command-" + useId()
  if (label) return <Commands id={id} title={label} text={text} />

  return <div className="cmd-box">
    <pre><code id={id} tabIndex={-1}>{text}</code></pre>
    <Copy text={text} name={"Copy " + text} target={id} />
  </div>
}
