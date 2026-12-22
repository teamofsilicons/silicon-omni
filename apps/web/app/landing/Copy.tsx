"use client"

import { ButtonLink } from "@teamofsilicons/silicon-ui/button-link"
import { Check, CopySimple } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"

export function Copy({ text, label = "Copy", copiedLabel = "Copied", name, target, title, compact }: {
  text: string
  label?: string
  copiedLabel?: string
  name?: string
  compact?: boolean
  title?: string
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
      setResult(copiedLabel)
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
  return <ButtonLink
    className="omni-copy"
    variant={compact ? "secondary" : name ? "ghost" : "primary"}
    size={name || compact ? "sm" : "lg"}
    href={"#" + target}
    onClick={copy}
    aria-label={name}
    title={title}
  >
    {result === copiedLabel ? <Check size={16} weight="bold" aria-hidden /> : <CopySimple size={16} aria-hidden />}
    <span className="copy-label" data-label={label} data-copied={compact ? copiedLabel : undefined}>
      <span aria-live="polite">{result || label}</span>
    </span>
  </ButtonLink>
}
