"use client"

import { useEffect } from "react"
import { useMotion } from "@/app/landing/Edition"

// A line near the bottom opens past the edge of the screen, so bring its panel up.
export function Follow() {
  const animate = useMotion()
  useEffect(() => {
    let timer = 0
    function opened(event: Event) {
      const line = event.target as HTMLDetailsElement
      if (!line.matches(".site-index details[open]")) return
      clearTimeout(timer)
      timer = window.setTimeout(() => line.scrollIntoView({ block: "nearest", behavior: animate ? "smooth" : "auto" }), animate ? 340 : 0)
    }
    // Toggle events do not bubble.
    document.addEventListener("toggle", opened, true)
    return () => { document.removeEventListener("toggle", opened, true); clearTimeout(timer) }
  }, [animate])
  return null
}
