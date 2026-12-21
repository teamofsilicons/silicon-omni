"use client"

import { DownloadSimple } from "@phosphor-icons/react"
import { sceneSelection, type SceneId } from "./scenes"

// Export the very same paths and local paint servers used by the preview.
// Keep the resting artwork independent of the pointer's last position.
export function SceneDownload({ scene }: { scene: SceneId }) {
  function download() {
    const original = document.querySelector<SVGSVGElement>('svg[data-scene="' + scene + '"]')!
    const svg = original.cloneNode(true) as SVGSVGElement
    svg.setAttribute("width", String(original.viewBox.baseVal.width))
    svg.setAttribute("height", String(original.viewBox.baseVal.height))
    svg.querySelector(".loom-gaze")?.removeAttribute("transform")
    svg.querySelectorAll("[data-hover]").forEach(layer => layer.remove())
    const file = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" })
    const link = document.createElement("a")
    link.href = URL.createObjectURL(file)
    link.download = "Silicon-" + scene + ".svg"
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }

  return <button type="button" className="art-download" onClick={download}
    aria-label={"Download " + sceneSelection(scene).name + " as SVG"} title="Download SVG">
    <DownloadSimple size={18} aria-hidden />
  </button>
}
