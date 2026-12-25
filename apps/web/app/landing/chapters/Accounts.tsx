"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@teamofsilicons/silicon-ui/button"
import { useMotion } from "../Edition"
import { Unfold } from "./Unfold"

const accounts = [
  ["Claude Max", "Opus"], ["Claude Pro", "Opus"], ["ChatGPT Pro", "Astra"],
] as const
const updates = [
  "ChatGPT Pro is at its limit. Claude Max has reset and takes over.",
  "Claude Max is at its limit. Claude Pro can still run Opus.",
  "Claude Pro is at its limit. Astra is next on the list.",
]

export function Accounts({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [lit, setLit] = useState(0)
  const [held, setHeld] = useState(false)
  const animate = useMotion()

  // Pass the light along while the scene is on screen, until someone takes over.
  useEffect(() => {
    if (!animate || held) return
    let timer = 0
    const seen = new IntersectionObserver(([entry]) => {
      clearInterval(timer)
      if (entry.isIntersecting) timer = window.setInterval(() => setLit(i => (i + 1) % 3), 4200)
    }, { threshold: .6 })
    seen.observe(root.current!)
    return () => { seen.disconnect(); clearInterval(timer) }
  }, [animate, held])

  return <div ref={root} className="accounts" data-lit={lit}>
    <Unfold>{children}</Unfold>
    <div className="account-row" role="group" aria-label="Choose the account that is working">
      {accounts.map(([name, model], i) =>
        <Button key={name} type="button" variant="ghost" size="sm" aria-pressed={lit === i} onClick={() => {
          setHeld(true)
          setLit(lit === i ? (i + 1) % 3 : i)
        }}>{name} <span>{model}</span></Button>)}
    </div>
    <p className="account-update" aria-live={held ? "polite" : "off"}>{updates[lit]}</p>
  </div>
}
