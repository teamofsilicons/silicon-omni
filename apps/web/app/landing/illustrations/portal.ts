import { smooth, unit } from "../motion"
import { bindDuet } from "./duet"

/** The mark stretches, bows out at the waist, then parts to uncover the print. */
function silkSplit(bands: NodeListOf<SVGPathElement>, width: number, height: number, cy: number, t: number) {
  const dot = Math.max(7.2, Math.min(10.6, width * .0108))
  const stretch = smooth(t, 0, .478)
  const open = smooth(t, .233, .923)
  const length = dot * 1.08 + height * .82 * stretch ** 1.8
  const thickness = Math.min(length - dot * .2, dot * .74 + width * .206 * smooth(t, .014, .526) ** 1.53)
  const cap = dot * .15 + width * .52 * open ** 2
  const bow = width * .227 * smooth(t, .201, .726)
  const tilt = Math.sin(Math.PI * open) * width * .048

  // A single closed contour per color keeps both halves joined at every scale.
  function contour(u: number) {
    const radius = thickness * u + dot * .19
    const half = length - (1 - u) * thickness * (1 - stretch)
    const bend = bow * (1 - .31 * u)
    function side(sign: number) {
      const r = sign * radius
      const y = sign * (half - radius)
      const x = sign * bend
      return `c${r * .77} 0 ${r} ${r * .23} ${r} ${r}`
        + `c0 ${y * .44} ${x - sign * tilt} ${y * .47} ${x} ${y}`
        + `s${-x} ${y * .56} ${-x} ${y}`
        + `c0 ${r * .77} ${-r * .23} ${r} ${-r} ${r}h${-2 * sign * cap}`
    }
    return `M${width / 2 + cap} ${cy - half}${side(1)}${side(-1)}Z`
  }

  bands.forEach((band, index) => band.setAttribute("d", contour(1 - index / bands.length)))
  return contour(0)
}

// Timing shared with Accounts. Every layer is a function of scroll position,
// so a trackpad reversal retraces the reveal without a time delay.
export function portalFrame(entry: number) {
  const split = unit((entry - .043) / .784)
  return {
    split,
    story: 1 - smooth(entry, .157, .306),
    cover: smooth(entry, .211, .349) - smooth(entry, .822, .968),
    bloom: unit((split - .22) / .61),
    raised: 1 - smooth(entry, .495, .853),
    first: smooth(entry, .646, .849),
    second: smooth(entry, .681, .881),
    caption: smooth(entry, .822, .96),
  }
}

export function bindPortal(track: HTMLElement, story: HTMLElement) {
  const stage = track.querySelector<HTMLElement>(".duet-stage")!
  const bands = stage.querySelectorAll<SVGPathElement>(".duet-ribbons path")
  const hero = stage.querySelector<HTMLElement>(".duet-hero")!
  const content = hero.querySelector<HTMLElement>(".duet-content")!
  const art = content.querySelector<HTMLElement>(".duet-art")!
  const focus = art.querySelector('[data-scene="focus"]')
  const [first, second, caption] = content.querySelectorAll<HTMLElement>("h1 > span, p")
  const controller = new AbortController()
  const bloom = bindDuet(art, controller.signal)
  let origin = 0, offset = 0, travel = 1, lift = 0, last = -1
  let anchored = location.hash === "#hero"

  function measure() {
    origin = track.getBoundingClientRect().top + window.scrollY
    offset = Math.min(0, origin)
    travel = Math.max(1, track.offsetHeight - window.innerHeight + offset)
    lift = (content.offsetHeight - art.offsetHeight) / 2 - parseFloat(getComputedStyle(content).paddingBottom)
    // The focal point sits 27 units below the midpoint of the 480-unit print.
    if (focus) lift += art.offsetHeight * (27 / 480)
    last = -1
    if (anchored) window.scrollTo(0, origin - offset + travel)
    return Math.max(window.innerHeight * .1, origin - window.innerHeight * .12)
  }

  function reveal(entry: number, frame: ReturnType<typeof portalFrame>) {
    const { split, cover, raised } = frame
    const clear = split >= .84
    if (!clear) {
      // Follow the last line into the sticky stage, then settle at its center.
      const t = Math.min(1, entry / .2)
      const height = stage.clientHeight
      const cy = height / 2 + (height * .2 + offset) * (1 - t) ** 2 * (1 + .2 * t)
      const opening = silkSplit(bands, stage.clientWidth, height, cy, split)
      hero.style.clipPath = 'path("' + opening + '")'
    } else {
      hero.style.clipPath = ""
    }
    track.toggleAttribute("data-split", clear)
    story.style.opacity = entry === 1 ? "" : String(frame.story)
    stage.style.backgroundColor = cover ? "rgb(255 255 255 / " + cover + ")" : ""
    track.toggleAttribute("data-cover", cover >= .5)
    track.toggleAttribute("data-open", entry >= .968)

    // Keep every column of Focus in place as the print settles below the copy.
    const zoom = focus ? "" : " scale(" + (1 + .19 * raised) + ")"
    art.style.transform = raised ? "translateY(" + (-lift * raised) + "px)" + zoom : ""
    first.style.setProperty("--show", String(frame.first))
    second.style.setProperty("--show", String(frame.second))
    caption.style.setProperty("--show", String(frame.caption))
  }

  function paint(y: number) {
    const entry = unit((y - origin + offset) / travel)
    anchored = location.hash === "#hero" && Math.abs(y - origin + offset - travel) < 2
    const frame = portalFrame(entry)
    if (entry !== last) reveal(entry, frame)
    last = entry
    bloom(document.hidden ? -1 : frame.bloom)
  }

  function dispose() {
    controller.abort()
    bloom(-1)
    story.style.opacity = stage.style.backgroundColor = hero.style.clipPath = art.style.transform = ""
    for (const attr of ["data-split", "data-cover", "data-open"]) track.removeAttribute(attr)
  }

  return { content, measure, paint, dispose }
}
