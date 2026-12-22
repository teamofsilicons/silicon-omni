"use client"

import { createContext, useContext } from "react"
import { Copy } from "../Copy"
import { question, guide } from "../readings/stories"
import type { Placement } from "./index"

export const AskPlacement = createContext<Placement | null>(null)

export function AskAction() {
  const where = useContext(AskPlacement)
  const message = question + " " + guide
  return <div className="ask-action" data-place={where}>
    <span id="dial-request" tabIndex={-1}>{question}{" "}<span>{guide}</span></span>
    <Copy compact={where === "header"} target="dial-request" text={message}
      label="Ask your agent" copiedLabel="Prompt copied" title={"Copy to paste in your agent’s chat — " + message} />
  </div>
}
