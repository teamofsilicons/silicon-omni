"use client"

import { List, X } from "@phosphor-icons/react"
import { useEffect, useRef, type ReactNode } from "react"

export function MobileMenu({ children }: { children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    // WebKit may blur a summary before a touch on its links becomes a click.
    // Dismiss only when focus or a pointer really moves outside the menu.
    function dismiss(event: Event) {
      const panel = menu.current
      if (panel?.open && event.target instanceof Node && !panel.contains(event.target)) panel.open = false
    }
    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("focusin", dismiss)
    return () => {
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("focusin", dismiss)
    }
  }, [])
  return <details ref={menu} onKeyDown={event => {
    if (event.key === "Escape") {
      event.currentTarget.open = false
      event.currentTarget.querySelector("summary")?.focus()
    }
  }}>
    <summary aria-label="Navigation menu"><List size={20} /><X size={20} /></summary>
    <nav aria-label="Mobile" onClick={() => menu.current?.removeAttribute("open")}>{children}</nav>
  </details>
}
