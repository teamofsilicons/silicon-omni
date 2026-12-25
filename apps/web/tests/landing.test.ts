import test from "node:test"
import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import HomePage from "../app/page"
import { plugins } from "../app/landing/product"
import { GET as getAgentGuide } from "../app/llms.txt/route"
import { sdkCheckout, sdkInstall } from "../lib/omni-setup"
import { DOC_SECTIONS } from "../app/docs/content"
import { Landing } from "../app/landing/Landing"
import { defaults, designs, isDesign, previewURL, readSettings } from "../app/landing/designs"
import { openingNumber, openingPath, openings } from "../app/landing/openings"
import { collection, heroes, heroPath } from "../app/landing/heroes"
import { dials, dialPath, placementFor, placements } from "../app/landing/dials"
import FinishesPage from "../app/preview/finishes/page"
import { finishPath, finishes, getFinish } from "../app/landing/finishes"
import DialGallery from "../app/preview/dials/page"
import DialPage, { generateStaticParams as dialParams, generateMetadata as dialMetadata } from "../app/preview/dials/[dial]/page"
import { readings, readingPath } from "../app/landing/readings"
import { guide, initial, question, storyFor } from "../app/landing/readings/stories"
import ReadingGallery from "../app/preview/readings/page"
import ReadingPage, { generateStaticParams as readingParams, generateMetadata as readingMetadata } from "../app/preview/readings/[reading]/page"
import HeroGallery from "../app/preview/heroes/page"
import { illustrationGallery, allPrints, imagePath, printSets, printSetFor } from "../app/landing/illustrations"
import { portalFrame } from "../app/landing/illustrations/portal"
import { bloomFrame, bloomRows } from "../app/landing/illustrations/focusBloom"
import { shimmerFrame, shimmerMarks } from "../app/landing/illustrations/focusShimmer"
import { pluck, sectionAt } from "../app/landing/illustrations/stringsMotion"
import { FocusArt } from "../app/landing/illustrations/FocusArt"
import { bands } from "../app/landing/illustrations/focusInk"
import { crystal, sprout } from "../app/landing/illustrations/focusPlates"
import { scenes, prisms, prints, encore, sceneLinks, scenePath, sceneSelection } from "../app/landing/illustrations/scenes"
import EncoreGallery from "../app/preview/encore/page"
import EncorePreview, { generateStaticParams as encoreParams } from "../app/preview/encore/[scene]/page"
import PrintGallery from "../app/preview/prints/page"
import PrintPreview, { generateStaticParams as printParams } from "../app/preview/prints/[scene]/page"
import PrismGallery from "../app/preview/prisms/page"
import PrismPreview, { generateStaticParams as prismParams } from "../app/preview/prisms/[scene]/page"
import SceneGallery from "../app/preview/silicons/page"
import ScenePreview, { generateStaticParams as sceneParams } from "../app/preview/silicons/[scene]/page"
import IllustrationGallery from "../app/preview/illustrations/page"
import IllustrationPage from "../app/preview/illustrations/[...variant]/page"
import HeroPage, { generateStaticParams as heroParams, generateMetadata as heroMetadata } from "../app/preview/heroes/[...variant]/page"
import Gallery from "../app/preview/openings/page"
import OpeningPage, { generateMetadata, generateStaticParams } from "../app/preview/openings/[opening]/page"
import PowerUsersPage from "../app/power-users/page"
import EnterprisePage from "../app/enterprise/page"

// tsx uses the classic JSX transform for this project's jsx:preserve.
Object.assign(globalThis, { React })

function render(page: React.ComponentType) {
  const html = renderToStaticMarkup(React.createElement(page))
  const ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]))
  assert.equal(ids.size, [...html.matchAll(/ id="([^"]+)"/g)].length, "Duplicate IDs")
  for (const [, anchor] of html.matchAll(/ href="#([^"]+)"/g)) {
    assert.ok(ids.has(anchor), `Missing target for #${anchor} with scripts disabled`)
  }
  for (const [, target] of html.matchAll(/ for="([^"]+)"/g)) {
    assert.ok(ids.has(target), `Missing form control for ${target}`)
  }
  for (const [, id] of html.matchAll(/ aria-describedby="([^"]+)"/g)) {
    assert.ok(ids.has(id), `Missing description #${id}`)
  }
  return html
}

test("the setup prompt and a fresh installation path are available in the original HTML", () => {
  const html = render(HomePage)
  assert.match(html, /href="\/power-users"/)
  assert.match(html, /id="agent-prompt"[^>]*>[^<]+https:\/\/omni\.teamofsilicons\.com\/#get-started/)
  assert.match(html, /omni search[\s\S]+omni add codex[\s\S]+omni account create work --plugin codex[\s\S]+omni auth login work[\s\S]+omni daemon/)
  assert.match(html, /omni plugin list --json/)
  assert.match(html, /omni search --json/)
})

test("remote login and workflows link to practical instructions without scripts", () => {
  const home = render(HomePage)
  const preview = render(() => React.createElement(Landing, { design: "passage" }))
  const power = render(PowerUsersPage)
  for (const id of ["remote-login", "fallback", "integrations"]) {
    assert.ok(home.includes(`href="/power-users#${id}"`))
  }
  for (const id of ["create", "remote-login", "accounts", "categories", "fork", "integrations"]) {
    assert.ok(preview.includes(`href="/power-users#${id}"`))
    assert.ok(power.includes(`id="${id}"`))
  }
  for (const html of [preview, power]) assert.ok(html.includes("omni auth login devbox --slot openai --method device_code"))
  for (const example of ["omni auth status devbox", "omni route resolve research", "omni limits studio", "omni.listModels()", "/docs#remote-auth"]) {
    assert.ok(power.includes(example), example)
  }
})

test("advanced examples and initial fallback order render without client execution", () => {
  const html = render(PowerUsersPage)
  assert.match(html, /Account A[\s\S]+Active[\s\S]+Account B[\s\S]+Standby[\s\S]+Codex Pro[\s\S]+Standby/)
  for (const example of ["omni route resolve", "omni models work", "omni session fork", "omni route replace remove", "omni init my-plugin"]) {
    assert.ok(html.includes(example), example)
  }
  for (const href of ["/", "/routing", "/docs/plugins#publish"]) assert.ok(html.includes(`href="${href}"`))
})

test("compact marketplace and labeled guide commands share selectable fallback text", async () => {
  const { CopyCommand } = await import("../app/components/CopyCommand")
  for (const label of ["Example", undefined]) {
    const html = render(() => React.createElement(CopyCommand, { text: "omni add pi", label }))
    assert.match(html, /href="#command-/)
    assert.match(html, /<code[^>]*tabindex="-1"[^>]*>omni add pi<\/code>/i)
  }
})

test("the first Power users recipe covers the plugin lifecycle", () => {
  const html = render(PowerUsersPage)
  assert.match(html, /class="recipe-links"><h2>Field guide<\/h2><a href="#create">Create your plugin/)
  const guide = html.split('id="create"')[1].split("</section>")[0]
  for (const example of ["Create your plugin", "omni init my-plugin", "def respond(prompt, history, api_key)",
    "./my-plugin/omni-plugin --test", "omni plugin install ./my-plugin", "omni models demo",
    "omni publish ./my-plugin", "--private", "--org", 'href="/docs/plugins"', 'href="/plugins#publish"']) {
    assert.ok(guide.includes(example), example)
  }
})

test("design links keep the current section and only carry changed settings", () => {
  const page = new URL("https://example.org/?from=review#remote-login")
  const settings = { space: 70, type: 120, art: 90, motion: false }
  const next = previewURL(page, "atlas", settings)
  assert.equal(next.pathname, "/preview/atlas")
  assert.deepEqual(readSettings(next.searchParams), settings)
  assert.equal(previewURL(next, "passage", defaults).href, "https://example.org/preview/passage?from=review#remote-login")
  assert.equal(page.pathname, "/")
  assert.deepEqual(readSettings(new URLSearchParams("type=0&space=141&art=78.5&motion=maybe")), defaults)
  assert.ok(!isDesign("unknown"))
})

test("the five preview routes render distinct, complete stories", () => {
  const markers = {
    passage: ["passage-text", "passage-stage", "passage-notes"],
    postcards: ["postcard-deck", "stamp-row", "mailing"],
    atlas: ["horizon", "atlas-login", "atlas-after"],
    score: ["threads", "standby", "directions"],
    garden: ["garden-bed", "field-guide", "garden-letter"],
  }
  assert.deepEqual(designs.map(d => d.value), Object.keys(markers))
  const headings = new Set<string>()
  for (const { value } of designs) {
    const html = render(() => React.createElement(Landing, { design: value }))
    assert.ok(html.includes('data-design="' + value + '"'))
    assert.equal(html.match(/<h1>/g)?.length, 1)
    const title = html.match(/<h1>(.*?)<\/h1>/)![1]
    headings.add(title)
    for (const [name, classes] of Object.entries(markers)) {
      for (const cls of classes) {
        assert.equal(html.includes('class="' + cls + '"'), name === value, cls)
      }
    }
    for (const [, src] of html.matchAll(/<img[^>]* src="(\/prints\/[^"]+)"/g)) {
      assert.ok(existsSync("public" + src), src)
    }
    for (const href of ["/power-users#remote-login", "/power-users#create", "/plugins", "/docs", "/routing", "#get-started", "#for-agents"]) {
      assert.ok(html.includes('href="' + href + '"'), href)
    }
  }
  assert.equal(headings.size, 5)
  assert.match(render(HomePage), /data-design="passage"/)
  for (const asset of ["wing.webp", "meridian.webp", "land.png", "score.svg"]) {
    assert.ok(existsSync("public/prints/" + asset), asset)
  }
  assert.ok(render(PowerUsersPage).includes('src="/landing/silicon.svg"'))
  assert.ok(existsSync("public/landing/silicon.svg"))
})

test("the homepage reveals Strings as a vector and keeps the original Flying Loom preview", async () => {
  const home = render(HomePage)
  assert.match(home, /data-home="true"/)
  assert.match(home, /--text-scale:1;--picture-scale:1\.2;--spacing:1/)
  assert.equal(home.match(/<h1>/g)?.length, 1)
  assert.match(home, /class="passage-text".*id="hero".*class="duet-track"/)
  assert.doesNotMatch(home, /passage-session|passage-notes|<footer/)
  assert.match(home, /Build with the models.*you already pay for\..*Silicon Omni SDK routes requests from your agents and apps across your AI subscriptions\./)
  const art = home.split('class="duet-art">')[1].split("</div>")[0]
  assert.match(art, /<svg class="silicon-art".*data-scene="strings".*role="img".*aria-label="A little bird sings/)
  assert.match(art, /class="loom-eyes"/)
  assert.doesNotMatch(art, /pixel-ripple|loom-gaze|data-cue/)
  assert.deepEqual([...art.matchAll(/data-part="(\w+)"/g)].map(m => m[1]),
    ["harp", "finch", "bow", "baton", "rose", "teal", "blue", "violet"])
  assert.doesNotMatch(art, /<(mask|filter)\b/)
  assert.equal(art.match(/class="focus-brush" opacity="0" clip-path=/g)?.length, 2)
  assert.doesNotMatch(art, /focus-light|focus-flare|focus-glint|stroke-dasharray/)
  assert.doesNotMatch(art, /loom-frame|loom-stitch|<foreignObject/)
  assert.doesNotMatch(art, /<(img|image|canvas)\b|data:image|\.webp|\.png/)
  assert.equal(home.match(/<path style="--i:/g)?.length, 8)
  assert.doesNotMatch(home, /sample-tools|reading-window|opening-picker|passage-reveal|href="\/preview\//)
  const chosen = await IllustrationPage({ params: Promise.resolve({ variant: ["flying-loom", "passage"] }) })
  const preview = render(() => chosen)
  assert.match(preview, /src="\/illustrations\/flying-loom\.webp".*alt="Colored threads .*woven manta ray\."/)
  assert.match(preview, /class="reading-window"/)
  assert.doesNotMatch(preview, /data-home=/)
})

test("Strings draws whole dots and tiles in the resting SVG, with no repeating texture over the outlines", () => {
  const art = render(HomePage).split('class="duet-art">')[1].split("</div>")[0]
  for (const shape of ["round", "square"]) {
    const layers = [...art.matchAll(new RegExp('<g class="focus-' + shape + '" stroke-linecap="' + shape + '"[^>]*>(.*?)</g>', "g"))]
    const ink = layers.map(match => match[1]).join("")
    assert.ok((ink.match(/M\d+ \d+h\.01/g) ?? []).length > 2000)
    assert.doesNotMatch(ink, /data-hover/)
  }
  assert.doesNotMatch(art, /<text\b|<pattern (?![^>]*data-hover)/)
  assert.match(art, /class="focus-unveil" data-hover=""/)
})

test("the six bands meet at the center of the print", () => {
  const art = render(FocusArt)
  assert.match(art, /class="focus-silicon".*class="loom-eyes"/)
  assert.equal(art.match(/class="focus-brush" opacity="0" clip-path=/g)?.length, 3)
  const box = art.match(/viewBox="([^"]+)" data-scene="focus"/)
  assert.ok(box)
  const [left, top, width, height] = box[1].split(" ").map(Number)
  for (const band of bands) {
    const join = band.shape.match(/L(\d+) (\d+)V(\d+)/)
    assert.ok(join)
    const [, x, y1, y2] = join.map(Number)
    assert.equal(x, left + width / 2)
    assert.ok(y1 < y2 && Math.abs((y1 + y2) / 2 - (top + height / 2)) < 16)
  }
})

test("the refracted light fades before it touches the Silicon", () => {
  function columns(plate: ReturnType<typeof crystal>) {
    const ink = [...plate.round.values(), ...plate.square.values()].join("")
    return [...ink.matchAll(/M(\d+) (\d+)h/g)]
      .filter(([, , y]) => Number(y) >= 43 && Number(y) <= 53)
      .map(([, x]) => Number(x))
  }
  const ray = columns(crystal()), face = columns(sprout())
  assert.ok(ray.length && face.length)
  assert.ok(Math.max(...ray) + 1 < Math.min(...face))
})

test("the idle shimmer changes both cells and symbols independently of the pointer", () => {
  const art = render(HomePage).split('class="duet-art">')[1].split("</div>")[0]
  const layers = [...art.matchAll(/<g data-hover="" data-cells="([^"]+)"/g)]
  assert.equal(layers.length, 2) // Light and dark ink on the fixed part of the print.
  for (const [, cells] of layers) {
    const slots = cells.split(" ").map(Number)
    assert.ok(slots.every(slot => Number.isInteger(slot) && slot >= 0 && slot < 240 * 96))
    const marks = shimmerMarks(slots)
    const start = shimmerFrame(marks, 0)
    assert.deepEqual(shimmerFrame(shimmerMarks(slots), 0), start)
    for (const time of [.08, .48, 4]) {
      const next = shimmerFrame(marks, time)
      assert.notDeepEqual(next.slice(0, 2), start.slice(0, 2))
      assert.notDeepEqual(next.slice(2), start.slice(2))
    }
  }
})

test("the reveal lights each cell once, from the center out, and reverses with scroll", () => {
  const rows = bloomRows()
  assert.deepEqual(rows, bloomRows())
  const cells = new Map<number, number>()
  for (const [phase, d] of rows.entries()) {
    for (const [, x, y, width] of d.matchAll(/M(\d+) (\d+)h(\d+)/g)) {
      for (let col = Number(x); col < Number(x) + Number(width); col++) {
        const slot = Number(y) * 240 + col
        assert.ok(!cells.has(slot))
        cells.set(slot, phase)
      }
    }
  }
  assert.equal(cells.size, 240 * 96)
  const center = cells.get(48 * 240 + 120)!
  const face = cells.get(48 * 240 + 185)!
  const early = bloomFrame(.3)
  assert.ok(early.cover(center) < .1 && early.cover(face) > .99)
  assert.equal(early.detail, 0)
  assert.ok(bloomFrame(.85).detail > 0 && bloomFrame(.85).detail < 1)
  assert.equal(bloomFrame(1).detail, 1)
  for (const i of rows.keys()) {
    assert.ok(early.cover(i) >= bloomFrame(.7).cover(i))
    assert.equal(bloomFrame(1).cover(i), 0)
    assert.equal(bloomFrame(.3).cover(i), early.cover(i))
  }
})

test("the color exchange follows the same six band outlines as the print", () => {
  const art = render(FocusArt)
  const clip = art.match(/<clipPath [^>]*input"[^>]*>(.*?)<\/clipPath>/)?.[1]
  assert.equal(bands.length, 6)
  assert.ok(clip)
  assert.deepEqual([...clip.matchAll(/ d="([^"]+)"/g)].map(m => m[1]), bands.map(band => band.shape))
})

test("the soft edges reuse the ink paths and remain self-contained in a static export", () => {
  const art = render(HomePage).split('class="duet-art">')[1].split("</div>")[0]
  const ink = new Set([...art.matchAll(/<g id="([^"]+)"><path stroke=/g)].map(m => m[1]))
  const edges = [...art.matchAll(/<use href="#([^"]+)"/g)].map(m => m[1])
  assert.ok(edges.length > 0)
  assert.deepEqual(new Set(edges), ink)
})

test("the three players have distinct targets and the harp strings stay anchored", () => {
  assert.equal(sectionAt(340, 116), "harp")
  assert.equal(sectionAt(450, 91), "conductor")
  assert.equal(sectionAt(592, 245), "conductor")
  assert.equal(sectionAt(932, 294), "cello")
  assert.equal(sectionAt(1190, 205), undefined)
  const frames = pluck({ x: 202, y: 115 }, { x: 196, y: 375 })
  assert.equal(frames[0], "M202 115Q199 245 196 375")
  assert.ok(frames.every(d => d.startsWith("M202 115Q") && d.endsWith(" 245 196 375")))
  assert.notEqual(frames[1], frames[0])
  assert.equal(frames.at(-1), frames[0])
})

for (const group of [
  { title: "The Silicon gallery", gallery: SceneGallery, items: scenes, params: sceneParams, preview: ScenePreview },
  { title: "The Prism gallery", gallery: PrismGallery, items: prisms, params: prismParams, preview: PrismPreview },
  { title: "The dot matrix gallery", gallery: PrintGallery, items: prints, params: printParams, preview: PrintPreview },
  { title: "The bird orchestra", gallery: EncoreGallery, items: encore, params: encoreParams, preview: EncorePreview },
]) {
  test(group.title + " supplies five standalone SVGs that cycle in both directions", async () => {
    const gallery = render(group.gallery)
    assert.equal(group.items.length, 5)
    assert.deepEqual(group.params(), group.items.map(({ id }) => ({ scene: id })))
    assert.equal(gallery.match(/<svg class="silicon-art"/g)?.length, 5)
    assert.equal(gallery.match(/class="art-download"/g)?.length, 5)
    assert.doesNotMatch(gallery, /<(img|image|canvas|foreignObject)\b|data:image|\.webp|\.png/i)
    for (const [index, { id, alt }] of group.items.entries()) {
      assert.ok(gallery.includes('href="' + scenePath(id) + '"'))
      const { next, previous } = sceneSelection(id)
      assert.equal(group.items[(index + 1) % 5], next)
      assert.equal(group.items[(index + 4) % 5], previous)
      const preview = await group.preview({ params: Promise.resolve({ scene: id }) })
      const html = render(() => preview)
      assert.match(html, /data-home="true".*Build with the models.*you already pay for/)
      assert.doesNotMatch(html, /loom-gaze|agent-gaze/)
      const svg = html.split('class="duet-art">')[1].split("</div>")[0]
      assert.ok(svg.includes('data-scene="' + id + '"') && svg.includes(alt))
      assert.match(svg, /class="loom-eyes"/)
      assert.doesNotMatch(svg, /pixel-ripple/)
      assert.doesNotMatch(svg, /<(img|image|canvas|foreignObject)\b|data:|href="[^#]|url\([^#]/i)
      for (const [, ref] of svg.matchAll(/(?:href="#|url\(#)([^)"]+)/g)) {
        assert.ok(svg.includes('id="' + ref + '"'), "Missing local SVG definition " + ref)
      }
    }
  })
}

for (const [page, items, route] of [[PrintGallery, prints, "/preview/prints"], [EncoreGallery, encore, "/preview/encore"]] as const) {
  test(route + " uses the pixel reveal and keeps navigation within the five scenes", () => {
    const gallery = render(page)
    const ids = [...gallery.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])
    assert.equal(new Set(ids).size, ids.length)
    for (const { id } of items) {
      const svg = gallery.split('data-scene="' + id + '"')[1].split("</svg>")[0]
      assert.match(svg, /data-matrix=""/)
      assert.match(svg, /class="focus-unveil"/)
      assert.match(svg, /data-cells="\d+/)
      assert.equal(svg.match(/class="focus-brush"/g)?.length, 2)
      assert.doesNotMatch(svg, /NaN|undefined|<mask|<filter|stroke-dasharray/)
      const links = sceneLinks(id, "?art=100&motion=off", true)
      assert.equal(links.selection.gallery, route)
      assert.equal(links.compare, undefined)
      for (const url of [links.next, links.previous]) {
        assert.ok(url.startsWith(route + "/"))
        assert.match(url.slice(route.length), /^\/\w+\?art=100&motion=off&controls=off#hero$/)
      }
    }
  })
}

test("comparing to Prism keeps the study, settings and hidden controls", () => {
  for (const { id } of prisms) {
    const links = sceneLinks(id, "?art=100&motion=off", true)
    assert.equal(links.compare, "/preview/silicons/prism?art=100&motion=off&controls=off&compare=" + id + "#hero")
    const original = sceneLinks("prism", new URL(links.compare, "https://example.org").search, true)
    assert.equal(original.compare, scenePath(id, "?art=100&motion=off&controls=off"))
    assert.equal(original.next, links.next)
    assert.equal(original.previous, links.previous)
    assert.equal(original.selection.gallery, "/preview/prisms")
  }
  assert.equal(sceneLinks("prism", "?compare=unknown").compare, undefined)
  assert.equal(sceneLinks("orbit", "?compare=focus").selection.gallery, "/preview/silicons")
})

test("scrolling parts the ribbons, reveals the artwork and then brings the navbar back", () => {
  const start = portalFrame(0)
  assert.equal(start.story, 1)
  assert.equal(start.split, 0)
  assert.equal(start.cover, 0)
  const middle = portalFrame(.45)
  assert.equal(middle.story, 0)
  assert.equal(middle.cover, 1)
  assert.ok(middle.bloom > start.bloom && middle.bloom < portalFrame(1).bloom)
  assert.equal(middle.first, 0)
  const heading = portalFrame(.75)
  assert.ok(heading.first > heading.second && heading.second > 0)
  assert.equal(heading.caption, 0)
  const end = portalFrame(1)
  assert.equal(end.cover, 0)
  assert.equal(end.raised, 0)
  assert.equal(end.caption, 1)
  assert.deepEqual(portalFrame(.45), middle)
})

test("the homepage header offers the agent prompt directly with a selectable fallback", () => {
  const header = render(HomePage).split("</header>")[0]
  assert.match(header, /class="edition-logo".*class="mark over"/)
  assert.match(header, /href="#get-started"/)
  assert.match(header, /href="#dial-request".*Ask your agent/)
  assert.match(header, /data-label="Ask your agent" data-copied="Prompt copied".*aria-live="polite">Ask your agent</)
  assert.doesNotMatch(header, />For agents</)
  assert.equal(question + " " + guide, "How could we use Silicon Omni? https://omni.teamofsilicons.com/")
  assert.ok(header.includes(question + " <span>" + guide + "</span>"))
})

test("the gallery plays three independent sets of ten prints after Passage", async () => {
  const gallery = render(IllustrationGallery)
  assert.equal(new Set(allPrints.map(art => art.id)).size, 30)
  assert.deepEqual(printSets.map(set => set.prints.length), [10, 10, 10])
  for (const { anchor, prints: set } of printSets) for (const [index, { id, alt }] of set.entries()) {
    assert.equal(printSetFor(id)?.anchor, anchor)
    assert.ok(gallery.includes('id="' + anchor + '"'))
    assert.ok(existsSync("public" + imagePath(id)))
    assert.ok(gallery.includes('href="' + heroPath(id, "passage") + '#play"'))
    const page = await IllustrationPage({ params: Promise.resolve({ variant: [id, "passage"] }) })
    const html = render(() => page)
    assert.ok(html.includes('class="passage-text"'))
    assert.ok(html.includes('data-hero="' + id + '"'))
    assert.ok(html.includes('alt="' + alt + '"'))
    assert.ok(html.includes('class="print-stage"'))
    assert.ok(html.includes("One Silicon.") && html.includes("Many models."))
    const { gallery: path, next } = collection({ kind: "hero", id, intro: "passage" })
    assert.equal(path, illustrationGallery)
    assert.equal(next.path, heroPath(set[(index + 1) % 10].id, "passage"))
  }
})

test("setup and agent handoff work in the original HTML for every design", () => {
  for (const { value } of designs) {
    const html = render(() => React.createElement(Landing, { design: value }))
    for (const { id, name } of plugins) {
      assert.ok(html.includes('for="setup-' + id + '"'))
      assert.ok(html.includes('href="/plugins/' + id + '">' + name + '</a>'))
      const input = html.match(new RegExp('<input[^>]*id="setup-' + id + '"[^>]*>'))![0]
      assert.match(input, /type="radio"/)
      assert.equal(input.includes("checked"), id === "claude-code")
      assert.ok(html.includes(["omni add " + id, "omni plugin list", "omni account create work --plugin " + id, "omni auth methods " + id].join("\n")))
    }
    assert.match(html, /<a href="\/plugins">Any plugin /)
    assert.match(html, /Omni starts with no plugins/)
    assert.match(html, /omni search --json/)
    assert.match(html, /omni plugin list --json/)
    assert.match(html, /id="agent-prompt"/)
  }
})

test("every story explains the agent, dashboard and app before the setup dialogs", () => {
  const guide = render(PowerUsersPage)
  for (const { value } of designs) {
    const html = render(() => React.createElement(Landing, { design: value }))
    const article = html.split("<article")[1].split("</article>")[0]
    const copy = article.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")
    for (const fact of [/agent/i, /Silicon/, /round-robin/i, /limit/i, /harness/i, /dashboard/i, /thinking/i, /usage/i, /own subscription/i, /session/i]) {
      assert.match(copy, fact, value)
    }
    for (const section of ["activity", "remote-login", "create", "subscription"]) {
      assert.ok(article.includes('href="/power-users#' + section + '"'), value + " is missing " + section)
    }
    for (const [, id] of html.matchAll(/href="\/power-users#([^"]+)"/g)) {
      assert.ok(guide.includes('id="' + id + '"'), value + " links to missing recipe " + id)
    }
    assert.match(html, /href="\/llms\.txt"/)
    assert.match(html, /omni route resolve code/)
  }
})

test("the plain-text path works without the website and points to real recipes", async () => {
  const response = getAgentGuide()
  assert.match(response.headers.get("Content-Type") ?? "", /text\/plain/)
  const text = await response.text()
  for (const example of ["omni plugin list --json", "omni search --json", "omni add codex",
    "omni auth methods codex", "omni auth login work", "omni route resolve code", "ACP", "OmniClient"]) {
    assert.ok(text.includes(example), example)
  }
  const guide = render(PowerUsersPage)
  for (const [, recipe] of text.matchAll(/\/power-users#([a-z-]+)/g)) {
    assert.ok(guide.includes('id="' + recipe + '"'), recipe)
  }
  const docs = DOC_SECTIONS.find(s => s.id === "typescript-sdk")!
  for (const command of [sdkCheckout, sdkInstall]) {
    assert.ok(docs.blocks.some(block => block.text === command))
    assert.ok(guide.includes(command.split("\n")[0]))
  }
  for (const method of ["onSessionUpdate", "setModel", "authMethods", "authStart", "completeOAuthStep"]) {
    assert.ok(guide.includes("omni." + method + "("), method)
  }
})

test("the interactive stories have meaningful first states and real destinations", () => {
  const passage = render(() => React.createElement(Landing, { design: "passage" }))
  assert.match(passage, /class="model-path".*Scout.*Omni.*Opus.*via Claude Code/)
  assert.match(passage, /Thinking summary.*Read Footer.tsx.*Switch to Astra/)
  const garden = render(() => React.createElement(Landing, { design: "garden" }))
  for (const { id, name } of plugins) {
    assert.ok(garden.includes('for="plant-' + id + '"'))
    assert.ok(garden.includes('aria-label="Show ' + name + ' in the field guide"'))
    assert.ok(garden.includes('href="#pick-' + id + '"'))
  }
  const score = render(() => React.createElement(Landing, { design: "score" }))
  assert.match(score, /Explore Claude Code/)
  assert.match(score, /Claude Max A.*claude\/opus.*Active.*Claude Max B.*claude\/opus.*Ready.*gpt\/astra.*Ready.*gemini\/neon.*Ready/)
  assert.match(score, /New session.*Simulate a limit.*Session 1 starts on Claude Max A/)
  const cards = render(() => React.createElement(Landing, { design: "postcards" }))
  assert.match(cards, /Turn 1 of 3/)
  assert.match(cards, /noon\.webp.*dusk\.webp.*night\.webp/)
})

test("the opening introduces subscriptions and the SDK in two selectable paragraphs", () => {
  const story = render(HomePage).split('class="passage-text">')[1].split("</div>")[0]
  const paragraphs = Array.from(story.matchAll(/<p>(.*?)<\/p>/g), m => m[1].replace(/<[^>]*>/g, ""))
  assert.deepEqual(paragraphs, [
    "Most of us are already subscribed to the frontier models; products and agents should be able to leverage that inference instead of having to depend on expensive API calls.",
    "Silicon Omni provides a reliable SDK that can be used with agents and agentic products to use existing subscriptions, provider APIs, on-device models and/or custom models. With a suite of inference engines, Omni offers a powerful way to manage multiple accounts, balance usage with smart routing, and defining model clusters that perform best for your product.",
  ])
  const [lead, detail] = story.split("</p>")
  assert.equal(lead.split("<span data-ink=")[0].replace(/<[^>]*>/g, "").trim(), "Most of us are already subscribed to the frontier models;")
  assert.match(lead, /data-ink="">products<\/span>.*data-ink="">agents.*data-ink="">calls\.<\/span>/)
  assert.match(detail, /data-ink=/)
})

test("Passage illustrations leave the original words in selectable text without extra prompts", () => {
  const intro = render(HomePage).split('id="hero"')[0]
  assert.equal(intro.match(/class="mini-holder"/g)?.length, 5)
  for (const term of ["frontier models", "agents", "Silicon Omni", "subscriptions", "smart routing"]) {
    assert.ok(intro.includes('>' + term + '<span class="passage-link">'), term)
  }
  assert.ok(intro.includes('aria-label="Claude, Gemini and ChatGPT"'))
  assert.doesNotMatch(intro, /ecosystem-link|tos-mark\.svg|Visit Team of Silicons/)
  const icons = Array.from(intro.matchAll(/<img[^>]+src="(\/landing\/[^"]+)"/g), m => m[1])
  assert.deepEqual(icons, ["/landing/gemini.svg", "/landing/chatgpt.svg", "/landing/claude.svg"])
  assert.match(intro, /silicon\.svg#agent-body.*silicon\.svg#agent-eyes.*class="agent-smile"/)
  assert.doesNotMatch(intro, /<img[^>]+src="\/landing\/silicon\.svg"/)
  for (const src of icons) assert.ok(existsSync("public" + src))
  assert.match(intro, /smart routing.*class="mini routing"/)
  assert.doesNotMatch(intro, /little-brain|scout\.webp/)
  assert.doesNotMatch(intro, /restore the sentence|show an example|data-example|aria-pressed/)
})

test("the gallery and circular navigator cover the same ten openings", () => {
  const html = render(Gallery)
  assert.equal(openings.length, 10)
  assert.equal(new Set(openings.map(o => o.id)).size, 10)
  assert.deepEqual(generateStaticParams(), openings.map(o => ({ opening: o.id })))
  for (const [i, { id, name, action }] of openings.entries()) {
    const thumbnail = "/openings/" + id + ".webp"
    assert.ok(existsSync("public" + thumbnail), thumbnail)
    const link = html.split('href="' + openingPath(id) + '"')[1]?.split("</a>")[0]
    for (const part of [thumbnail, name, action, openingNumber(i)]) assert.ok(link?.includes(part), part)
    const { next, previous } = collection({ kind: "opening", id })
    assert.equal(next.id, openings[(i + 1) % openings.length].id)
    assert.equal(previous.id, openings.at(i - 1)!.id)
  }
})

test("only the opening changes, with one readable first state and the same Passage below", async () => {
  const markers = {
    bloom: "bloom-head", letter: "letter-stamp", verse: "constellation", compose: "ink-name", hours: "hours-dial",
    margins: "specimen-print", fork: "fork-path", reel: "reel-step", thread: "paper-fly", zoom: "zoom-control",
  }
  const after = (html: string) => html.split('class="passage-reveal"')[1].split("</article>")[0]
  const passage = after(render(() => React.createElement(Landing, { design: "passage" })))
  for (const { id, name } of openings) {
    const props = { params: Promise.resolve({ opening: id }) }
    const page = await OpeningPage(props)
    const html = render(() => page)
    const intro = html.split('data-opening="' + id + '"')[1].split("</section>")[0]
    assert.match(intro, /<button/)
    assert.ok(!html.includes('class="passage-text"'))
    for (const [other, marker] of Object.entries(markers)) {
      assert.equal(intro.includes(marker), id === other, id + " / " + marker)
    }
    for (const [, src] of intro.matchAll(/<img[^>]* src="(\/prints\/[^"]+)"/g)) {
      assert.ok(existsSync("public" + src), src)
    }
    assert.ok(String((await generateMetadata(props)).title).includes(name))
    assert.equal(html.match(/<h1>/g)?.length, 1)
    assert.ok(after(html) === passage, id + " must keep the rest of Passage intact")
    assert.match(html, /id="agent-prompt"/)
  }
  await assert.rejects(OpeningPage({ params: Promise.resolve({ opening: "missing" }) }), /404/)
})

const heroProps = (...variant: string[]) => ({ params: Promise.resolve({ variant }) })

test("ten different interactive heroes have previews and wrap in both directions", async () => {
  const gallery = render(HeroGallery)
  assert.equal(heroes.length, 10)
  assert.equal(new Set(heroes.map(h => h.id)).size, 10)
  assert.deepEqual(heroParams(), heroes.map(({ id }) => ({ variant: [id] })))
  const titles = new Set()
  for (const [i, { id, name, action }] of heroes.entries()) {
    const href = heroPath(id)
    const card = gallery.split('href="' + href + '"')[1]?.split("</a>")[0]
    const thumbnail = "/heroes/" + id + ".webp"
    assert.ok(existsSync("public" + thumbnail), thumbnail)
    for (const part of [name, action, openingNumber(i), thumbnail]) assert.ok(card?.includes(part), part)
    const props = heroProps(id)
    const meta = await heroMetadata(props)
    assert.deepEqual(meta.robots, { index: false, follow: false })
    assert.ok(String(meta.title).includes(name))
    const page = await HeroPage(props)
    const html = render(() => page)
    const body = html.split('data-hero="' + id + '"')[1]?.split('class="passage-session"')[0]
    assert.match(body, /<button/)
    assert.doesNotMatch(html, /class="passage-text"|data-opening=|class="passage-reveal"/)
    assert.equal(html.match(/<h1>/g)?.length, 1)
    titles.add(body.match(/<h1>(.*?)<\/h1>/)![1])
    for (const [, src] of body.matchAll(/<img[^>]* src="(\/[^"]+)"/g)) assert.ok(existsSync("public" + src), src)
    const nav = collection({ kind: "hero", id })
    assert.equal(nav.current.path, href)
    assert.equal(nav.previous.id, heroes.at(i - 1)!.id)
    assert.equal(nav.next.id, heroes[(i+1) % heroes.length].id)
  }
  assert.equal(titles.size, 10)
  for (const path of [["missing"], ["cabin", "missing"], ["index", "bloom", "extra"]]) {
    await assert.rejects(HeroPage(heroProps(...path)), /404/)
  }
})

test("each opening can precede each hero without changing the session, setup or agent instructions", async () => {
  const after = (html: string) => html.split('class="passage-session"')[1].split("</footer>")[0]
  const tail = after(render(() => React.createElement(Landing, { design: "passage" })))
  assert.ok(tail.includes('id="agent-prompt"'))
  for (const { id } of heroes) {
    for (const intro of ["passage" as const, ...openings.map(o => o.id)]) {
      const page = await HeroPage(heroProps(id, intro))
      const html = render(() => page)
      const [before, body] = html.split('data-hero="' + id + '"')
      assert.ok(body && before.includes(intro === "passage" ? 'class="passage-text"' : 'data-opening="' + intro + '"'))
      assert.equal(html.match(/<h1>/g)?.length, 1)
      assert.ok(after(html) === tail, id + " after " + intro)
      const { next, previous } = collection({ kind:"hero", id, intro })
      assert.ok([previous,next].every(item => item.path.endsWith("/" + intro)))
    }
  }
})

test("the five adjustable openings have direct links, a circular picker and working first states", async () => {
  const gallery = render(ReadingGallery)
  assert.equal(readings.length, 5)
  assert.deepEqual(readingParams(), readings.map(({ id }) => ({ reading: id })))
  for (const [i, { id, name, action }] of readings.entries()) {
    const href = readingPath(id)
    const card = gallery.split('href="' + href + '"')[1]?.split("</a>")[0]
    const thumbnail = "/readings/" + id + ".webp"
    assert.ok(existsSync("public" + thumbnail))
    for (const part of [thumbnail, name, action, openingNumber(i)]) assert.ok(card?.includes(part), part)
    const nav = collection({ kind: "reading", id })
    assert.equal(nav.current.path, href)
    assert.equal(nav.previous.id, readings.at(i - 1)!.id)
    assert.equal(nav.next.id, readings[(i + 1) % readings.length].id)
    const props = { params: Promise.resolve({ reading: id }) }
    assert.deepEqual((await readingMetadata(props)).robots, { index: false, follow: false })
    const page = await ReadingPage(props)
    const html = render(() => page)
    const opening = html.split('data-reading-style="' + id + '"')[1]?.split("</section>")[0]
    const words = storyFor(id).counts[initial[id]]
    assert.ok(opening.includes('aria-valuetext="' + words + ' words"'))
    assert.match(opening, /role="slider"/)
    assert.match(opening, /mini-holder/)
    assert.equal(opening.includes('id="zoom-question"'), id === "ask")
    if (id === "ask") {
      assert.ok(opening.includes(question))
      assert.ok(opening.includes('href="' + guide + '"'))
      assert.ok(opening.includes('href="#zoom-question"'))
    }
  }
  await assert.rejects(ReadingPage({ params: Promise.resolve({ reading: "missing" }) }), /404/)
})

test("every length keeps all previous words, counts the actual copy and ends at a complete sentence", () => {
  for (const { id } of readings) {
    const { sentences, lead, counts } = storyFor(id)
    for (const { words } of sentences) {
      assert.ok(words.filter(word => word.picture).length <= 1)
      assert.ok(words.every(word => !("alternate" in word)))
    }
    const shortest = sentences.slice(0, lead).map(s => s.text).join(" ")
    assert.match(shortest, /Silicon Omni/)
    assert.match(shortest, /agent/)
    assert.match(shortest, /brain|models/)
    let prefix = ""
    for (const [i, count] of counts.entries()) {
      const visible = sentences.slice(0, i + lead)
      const text = visible.map(s => s.text).join(" ")
      assert.ok(text.startsWith(prefix) && text.length > prefix.length)
      assert.match(text, /[.?]$/)
      assert.equal(text.split(/\s+/).length, count)
      assert.equal(visible.flatMap(s => s.words.map(w => w.token)).join(" "), text)
      prefix = text
    }
  }
})

test("six dials use the same story and each offers one copy action in its own position", async () => {
  const gallery = render(DialGallery)
  assert.equal(dials.length, 6)
  assert.equal(new Set(dials.map(({ place }) => place)).size, 6)
  assert.deepEqual(dialParams(), dials.map(({ id }) => ({ dial: id })))
  const { counts } = storyFor("dial")
  for (const [i, { id, name, action, place }] of dials.entries()) {
    const href = dialPath(id)
    const card = gallery.split('href="' + href + '"')[1]?.split("</a>")[0]
    const thumbnail = "/dials/" + id + ".webp"
    assert.ok(existsSync("public" + thumbnail))
    for (const part of [thumbnail, name, action, openingNumber(i)]) assert.ok(card?.includes(part), part)
    const nav = collection({ kind: "dial", id })
    assert.equal(nav.current.path, href)
    assert.equal(nav.previous.id, dials.at(i - 1)!.id)
    assert.equal(nav.next.id, dials[(i + 1) % dials.length].id)
    const props = { params: Promise.resolve({ dial: id }) }
    assert.deepEqual((await dialMetadata(props)).robots, { index: false, follow: false })
    const page = await DialPage(props)
    const html = render(() => page)
    const opening = html.split('data-dial="' + id + '"')[1].split("</section>")[0]
    assert.ok(opening.includes('data-length="' + counts[initial.dial] + '"'))
    assert.ok(opening.includes('aria-valuetext="' + counts[initial.dial] + ' words"'))
    assert.match(opening, /role="slider"/)
    assert.equal(opening.match(/mini-holder/g)?.length, 2)
    assert.doesNotMatch(opening, /aria-haspopup="dialog"|role="dialog"|show an example|data-example|restore the sentence/)
    assert.equal(opening.match(/data-ink=""/g)?.length, counts[initial.dial] - counts[0])
    assert.equal(html.match(/id="dial-request"/g)?.length, 1)
    assert.equal(html.match(/href="#dial-request"/g)?.length, 1)
    assert.ok(html.includes('data-place="' + place + '"'))
    assert.ok(html.includes(question) && html.includes(guide))
    assert.equal(placementFor(id, "unknown"), place)
    for (const [override] of placements) assert.equal(placementFor(id, override), override || place)
  }
  await assert.rejects(DialPage({ params: Promise.resolve({ dial: "other" }) }), /404/)
})

test("Studio compares five working finishes on one count and keeps the original dial", () => {
  const gallery = render(FinishesPage)
  assert.equal(finishes.length, 5)
  assert.equal(new Set(finishes.map(f => f.id)).size, 5)
  assert.ok(gallery.includes('href="' + dialPath("studio") + '"'))
  assert.equal(gallery.match(/role="slider"/g)?.length, 5)
  assert.equal(gallery.match(/aria-valuetext="31 words"/g)?.length, 5)
  assert.equal(getFinish("unknown"), undefined)
  for (const { id, name } of finishes) {
    assert.ok(gallery.includes('href="' + finishPath(id) + '"'))
    assert.ok(gallery.includes('data-finish="' + id + '"'))
    assert.ok(gallery.includes(name))
    assert.equal(getFinish(id), id)
    assert.equal(finishPath(id, "?ask=under"), "/preview/dials/studio?ask=under&finish=" + id)
  }
})

test("the sections after the hero run in order and lead to pages and guides that exist", () => {
  const home = render(HomePage)
  const chapters = home.slice(home.indexOf('class="chapters"'))
  assert.deepEqual([...chapters.matchAll(/<section[^>]* id="([^"]+)"/g)].map(match => match[1]),
    ["accounts", "models", "work", "harnesses", "enterprise", "power-users"])
  assert.match(chapters.split('id="enterprise"')[1].split("</section>")[0], /href="\/enterprise"/)
  assert.match(chapters.split('id="power-users"')[1], /href="\/power-users"/)

  const enterprise = render(EnterprisePage)
  assert.equal(enterprise.match(/<h1/g)?.length, 1)
  const power = render(PowerUsersPage)
  for (const [, anchor] of (chapters + enterprise).matchAll(/href="\/power-users#([^"]+)"/g)) {
    assert.ok(power.includes(`id="${anchor}"`), anchor)
  }
})
