/** Keep the result of an explicit choice above the review controls on small screens. */
export function reveal(id: string) {
  requestAnimationFrame(async () => {
    const result = document.getElementById(id)
    if (!result) return
    // Wait for an expanding note to occupy its final space. A second click can cancel it.
    const expansion = result.getAnimations().find(a => "transitionProperty" in a && a.transitionProperty === "grid-template-rows")
    if (expansion) {
      try { await expansion.finished } catch { return }
    }
    if (result.isConnected && result.getAttribute("aria-hidden") !== "true") {
      const motion = result.closest('.edition[data-motion="on"]')
      result.scrollIntoView({ block: "nearest", inline: "nearest", behavior: motion ? "smooth" : "instant" })
    }
  })
}
