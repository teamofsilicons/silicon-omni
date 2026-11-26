"use client"

import { Check, Copy } from "@phosphor-icons/react"
import { useState } from "react"

export function CopyCommand({ text, label }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      // ignore clipboard errors in restricted environments
    }
  }

  if (label) {
    return (
      <div className="code-block">
        <div className="code-block-head">
          <span>{label}</span>
          <button type="button" className="cmd-copy" onClick={onCopy}>
            {copied ? <Check size={13} weight="bold" /> : <Copy size={13} />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
        <pre>
          <code>{text}</code>
        </pre>
      </div>
    )
  }

  return (
    <div className="cmd-box">
      <pre>
        <code>{text}</code>
      </pre>
      <button type="button" className="cmd-copy" onClick={onCopy}>
        {copied ? <Check size={13} weight="bold" /> : <Copy size={13} />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  )
}
