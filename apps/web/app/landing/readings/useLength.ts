import { useLayoutEffect, useRef, useState } from "react"
import { useMotion } from "../Edition"

const curve = "cubic-bezier(.18,.78,.24,1)"
const units = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLElement>(".zoom-word"))

// Capture the actual painted positions, including a partially completed move.
// A fast drag can reverse at any point without jumping to a stale destination.
export function useLength(start: number, counts: number[]) {
  const motion = useMotion()
  const [value, setValue] = useState(start)
  const paper = useRef<HTMLDivElement>(null)
  const fading = useRef<HTMLDivElement>(null)
  const before = useRef<DOMRect[] | null>(null)
  const animations = useRef<Animation[]>([])
  const reset = () => {
    animations.current.forEach(a => a.cancel())
    animations.current = []
    fading.current?.replaceChildren()
  }

  function change(next: number) {
    if (next === value || !counts[next]) return
    if (motion && paper.current && fading.current) {
      const words = units(paper.current)
      const rects = words.map(word => word.getBoundingClientRect())
      const origin = fading.current.getBoundingClientRect()
      const removed = words.slice(counts[next]).map(el => getComputedStyle(el).fontSize)
      before.current = rects
      reset()
      // Only departing words leave the flow. Their brief afterimages are inert
      // and kept out of the reader's selection and the accessible paragraph.
      removed.forEach((size, i) => {
        const index = i + counts[next]
        const box = rects[index]
        const ghost = words[index].cloneNode(true) as HTMLElement
        ghost.style.cssText = "font-size:" + size + ";left:" + (box.left - origin.left) + "px;top:" + (box.top - origin.top) + "px"
        // Keep paint-server IDs unique even if a fast reversal revives the same icon.
        ghost.querySelectorAll("[id]").forEach(el => {
          const source = el.id
          el.id = "exit-" + source
          ghost.querySelectorAll("[fill],[stroke]").forEach(path => {
            for (const key of ["fill", "stroke"]) {
              if (path.getAttribute(key) === "url(#" + source + ")") path.setAttribute(key, "url(#" + el.id + ")")
            }
          })
        })
        fading.current!.appendChild(ghost)
        const animation = ghost.animate([{ opacity: .9 }, { opacity: 0, transform: "translateY(.35em) scale(.88)" }],
          { duration: 165, delay: Math.min(removed.length - i, 8) * 8, easing: curve, fill: "both" })
        animation.onfinish = () => ghost.remove()
        animations.current.push(animation)
      })
    }
    setValue(next)
  }

  useLayoutEffect(() => {
    const text = paper.current!.parentElement!
    const layout = text.parentElement!
    const edition = layout.closest(".edition")!
    // Fit the sentence before measuring its destination. On a tiny screen
    // honour a legible minimum and let the page scroll if it really needs to.
    const fit = () => {
      text.style.removeProperty("font-size")
      const budget = parseFloat(getComputedStyle(layout).minHeight)
      if (layout.offsetHeight <= budget + 1) return
      let high = parseFloat(getComputedStyle(text).fontSize)
      let low = Math.min(high, 16)
      for (let n = 0; n < 6 && high - low > .2; n++) {
        const mid = (high + low) / 2
        text.style.fontSize = mid + "px"
        if (layout.offsetHeight > budget + 1) high = mid
        else low = mid
      }
      text.style.fontSize = low + "px"
    }
    fit()
    const size = new ResizeObserver(fit)
    size.observe(layout)
    size.observe(edition)
    const settings = new MutationObserver(fit)
    settings.observe(edition, { attributes: true, attributeFilter: ["style"] })
    settings.observe(layout, { subtree: true, attributes: true, attributeFilter: ["data-example", "data-ask"] })
    document.fonts.addEventListener("loadingdone", fit)
    return () => {
      size.disconnect()
      settings.disconnect()
      document.fonts.removeEventListener("loadingdone", fit)
    }
  }, [value])

  useLayoutEffect(() => {
    const previous = before.current
    before.current = null
    if (!motion) { reset(); return }
    if (!paper.current || !previous) return
    const words = units(paper.current)
    const after = words.map(el => el.getBoundingClientRect())
    words.forEach((word, i) => {
      const from = previous[i]
      const to = after[i]
      if (!from) {
        animations.current.push(word.animate([
          { opacity: 0, transform: "translateY(.36em) scale(.88)" },
          { opacity: 1, transform: "translateY(-.04em) scale(1.015)", offset: .7 },
          { opacity: 1, transform: "none" },
        ], { duration: 325, delay: Math.min(i - previous.length, 14) * 16, easing: curve, fill: "backwards" }))
        return
      }
      const x = from.left - to.left
      const y = from.top - to.top
      const scale = from.width / to.width
      if (!to.width || Math.abs(x) + Math.abs(y) < .25 && Math.abs(scale - 1) < .001) return
      // When a word wraps all the way to the next line, let it settle there
      // rather than dragging it backwards through a whole row of other words.
      const wrap = Math.abs(x) > Math.max(125, to.width * 1.25) && Math.abs(y) > .45 * to.height
      const key = wrap ? { opacity: .08, transform: "translateY(" + Math.sign(y) * .35 + "em)" }
        : { opacity: 1, transform: "translate(" + x + "px," + y + "px) scale(" + scale + ")" }
      animations.current.push(word.animate([key, { opacity: 1, transform: "none" }], { duration: 365, easing: curve }))
    })
  }, [value, motion])
  useLayoutEffect(() => () => reset(), [])
  return { value, change, paper, fading }
}
