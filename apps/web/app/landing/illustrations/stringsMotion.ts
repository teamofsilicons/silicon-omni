type Section = "harp" | "conductor" | "cello"

// Use the illustration's own coordinates so small screens get the same three
// generous targets. The baton and the score are both part of the conductor.
export function sectionAt(x: number, y: number): Section | undefined {
  if (x < 95 || x > 1110 || y < 16 || y > 462) return
  if (x < 432) return "harp"
  if (x < 730) return "conductor"
  return "cello"
}

// Both ends of each string stay attached as its vibration dies away.
export function pluck(a: Pick<DOMPointReadOnly, "x" | "y">, b: Pick<DOMPointReadOnly, "x" | "y">) {
  const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2
  const amplitude = Math.min(11, (b.y - a.y) * .08)
  return [0, 1, -.7, .45, -.28, .14, 0].map(k =>
    `M${a.x} ${a.y}Q${x + k * amplitude} ${y} ${b.x} ${b.y}`)
}

// SVG animations change only the presented value. The downloaded paths and
// the underlying five-unit print stay exactly where they were drawn.
function cue(parent: SVGElement, type: "rotate" | "translate" | "d", delay: number, duration: number, values: string[]) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", type === "d" ? "animate" : "animateTransform")
  el.setAttribute("data-hover", "")
  el.setAttribute("data-cue", "")
  el.setAttribute("attributeName", type === "d" ? "d" : "transform")
  if (type !== "d") el.setAttribute("type", type)
  el.setAttribute("begin", "indefinite")
  el.setAttribute("dur", duration + "ms")
  el.setAttribute("values", values.join(";"))
  el.setAttribute("calcMode", "spline")
  el.setAttribute("keyTimes", values.map((_, i) => i / (values.length - 1)).join(";"))
  el.setAttribute("keySplines", values.slice(1).map(() => ".36 0 .36 1").join(";"))
  el.addEventListener("endEvent", () => el.remove(), { once: true })
  parent.append(el)
  el.beginElementAt(delay / 1000)
}

export function bindStrings(art: HTMLElement, svg: SVGSVGElement, signal: AbortSignal) {
  const part = (name: string) => svg.querySelector<SVGGElement>(`[data-part="${name}"]`)!
  const strings = part("harp").querySelectorAll<SVGPathElement>(":scope > .focus-detail > path")
  const stop = () => svg.querySelectorAll("[data-cue]").forEach(el => el.remove())

  function conduct(section: Section) {
    stop()
    const all = section === "conductor"
    if (all) {
      cue(part("baton"), "rotate", 0, 470, [0, 13, -5, 3, 0].map(deg => deg + " 468 233"))
      cue(part("teal"), "translate", 80, 380, ["0 0", "0 -15", "0 0"])
    }
    if (all || section === "harp") {
      const start = all ? 130 : 0
      cue(part("finch"), "rotate", start, 350, ["0 340 146", "7 340 146", "-3 340 146", "0 340 146"])
      strings.forEach((path, i) => {
        const frames = pluck(path.getPointAtLength(0), path.getPointAtLength(path.getTotalLength()))
        cue(path, "d", start + 12 * i, 270, frames)
      })
      cue(part("rose"), "translate", start + 60, 360, ["0 0", "0 -15", "0 0"])
    }
    if (all || section === "cello") {
      const start = all ? 225 : 0
      cue(part("bow"), "translate", start, 430, ["0 0", "39 -17", "-16 7", "0 0"])
      cue(part("blue"), "translate", start + 50, 340, ["0 0", "0 -20", "0 0"])
      cue(part("violet"), "translate", start + 125, 330, ["0 0", "0 -15", "0 0"])
    }
  }

  art.addEventListener("click", event => {
    if (!art.hasAttribute("data-live")) return
    if (!event.detail) return conduct("conductor")
    const screen = svg.getScreenCTM()
    if (!screen) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(screen.inverse())
    const section = sectionAt(point.x, point.y)
    if (section) conduct(section)
  }, { signal })
  art.addEventListener("keydown", event => {
    if (!art.hasAttribute("data-live") || (event.key !== "Enter" && event.key !== " ")) return
    event.preventDefault()
    if (!event.repeat) conduct("conductor")
  }, { signal })

  function activate(live: boolean) {
    if (live) {
      art.setAttribute("role", "button")
      art.setAttribute("aria-label", "Conduct the string ensemble. " + svg.getAttribute("aria-label"))
      art.tabIndex = 0
    } else {
      art.removeAttribute("role")
      art.removeAttribute("aria-label")
      art.removeAttribute("tabindex")
      stop()
    }
  }
  signal.addEventListener("abort", () => activate(false), { once: true })
  return activate
}
