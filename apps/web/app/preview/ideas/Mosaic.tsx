"use client"

import { useEffect, useRef } from "react"
import { useReducedMotion } from "../../landing/Edition"
import { bindMosaic } from "./print"

export function Mosaic({ id, alt, live = false }: { id: string; alt: string; live?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const calm = useReducedMotion() !== false
  useEffect(() => bindMosaic(canvas.current!, "/ideas/" + id + ".svg", live && !calm, calm), [id, live, calm])
  return <canvas ref={canvas} className="silicon-art" data-idea={id} width={1200} height={480} role="img" aria-label={alt} />
}
