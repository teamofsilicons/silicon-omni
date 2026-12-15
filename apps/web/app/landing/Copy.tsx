"use client"

import { Check, CopySimple } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"

export function Copy({ text, label = "Copy", name, target }: {
  text: string
  label?: string
  name?: string
  target: string
}) {
  const [result, setResult] = useState("")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  async function copy(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
    event.preventDefault()
    clearTimeout(timer.current)
    try {
      await navigator.clipboard.writeText(text)
      setResult("Copied")
    } catch {
      const el = document.getElementById(target)
      if (el) {
        el.scrollIntoView({ block: "center" })
        el.focus({ preventScroll: true })
        const range = document.createRange()
        range.selectNodeContents(el)
        const selection = window.getSelection()
        selection?.removeAllRanges()
        selection?.addRange(range)
      }
      setResult("Select and copy")
    }
    timer.current = setTimeout(() => setResult(""), 2400)
  }
  // With scripts disabled the link goes directly to the selectable text.
  return <a className="omni-btn omni-copy" href={"#" + target} onClick={copy} aria-label={name || undefined}>
    {result === "Copied" ? <Check weight="bold" aria-hidden /> : <CopySimple aria-hidden />}
    <span aria-live="polite">{result || label}</span>
  </a>
}
