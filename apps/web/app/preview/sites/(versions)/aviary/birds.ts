import { cream, gold, ink, iris, pen, red, rose, teal, tone, trace, type Pen } from "@/app/landing/illustrations/prints/engine"
import { azure, finch, flame, pearl } from "@/app/landing/illustrations/prints/ensemble"

// Each specimen is drawn alone on the shared dot grid, with its feet at the origin.
const twig = (p: Pen, x: number, y: number, from: number, to: number) => {
  trace(p, `M${x + from} ${y + 7}Q${x} ${y - 5} ${x + to} ${y + 9}`, "#5b3a2a", 13)
  trace(p, `M${x + to * .5} ${y + 3}Q${x + to * .66} ${y + 26} ${x + to * .82} ${y + 34}`, "#5b3a2a", 6)
}
const eye = (oval: Pen["oval"], x: number, y: number, r: number) => {
  oval(x, y, r, r, cream)
  oval(x + 1, y, r * .72, r * .75, ink)
  oval(x + r * .3, y - r * .26, r * .28, r * .3, "#ffffff")
}

function cardinal(p: Pen) {
  twig(p, 600, 446, -190, 200)
  finch(p, 590, 446, 2.28, false, flame, gold, true, -2)
}

function kingfisher(p: Pen) {
  twig(p, 600, 446, -200, 170)
  const { paint, oval, line } = p.place(610, 446, 0, 2.5, true)
  const blue = (x: number, y: number, r: number) => tone(azure, .5 + x / 300 - (y + 90) / 420, r)
  line(-8, -20, -6, 0, 7, "#d2442c")
  line(16, -20, 18, 0, 7, "#d2442c")
  paint("M-40-34L-86 20L-70 20L-62 30L-20-6Z", (x, y, r) => tone(azure, .3 + y / 200, r))
  paint("M-6-150L-42-160L-26-143L-52-136L-28-124L-44-112L-10-108Z", (x, y, r) => tone(azure, .34 + (y + 160) / 210, r))
  paint("M-38-22C-72-60-58-128-6-150C40-162 74-134 72-96C70-48 40-10 2-8C-18-7-30-11-38-22Z", blue)
  paint("M66-132L172-104L70-112Z", ink)
  paint("M68-113L172-104L70-97Z", red[4])
  paint("M14-92Q50-80 72-98L71-78Q40-62 4-78Z", "#fffdf0")
  paint("M8-74Q44-62 70-76C64-40 36-12 4-9C-10-20-8-52 8-74Z", (x, y, r) => tone(red, .5 + (x - 10) / 210 - (y + 40) / 150, r))
  paint("M-4-96C-42-104-70-60-74-8L-58-14L-54-2C-24-12 4-40 10-72Z", (x, y, r) => tone(azure, .24 - (y + 60) / 190 + x / 330, r))
  paint("M-10-84C-34-80-50-52-56-26C-30-36-10-52-10-84Z", azure[5])
  paint("M52-128L68-124L60-114Z", cream)
  eye(oval, 42, -122, 11)
}

function hummingbird(p: Pen) {
  const { paint, oval, line } = p.place(570, 352, 0, 1.16)
  trace(p, "M822 160Q880 290 846 452", "#1f6d50", 6)
  trace(p, "M860 330Q910 300 926 250Q880 268 860 330", "#1f6d50", 5)
  for (const [x, y] of [[212, -168], [198, -190], [222, -196], [234, -174], [220, -154]]) oval(x, y, 15, 15, (x, y, r) => tone(rose, .3 + (x - 190) / 90 - (y + 170) / 160, r))
  oval(214, -176, 8, 8, gold[5])
  paint("M12-94C-40-116-108-170-142-236C-74-240-6-196 32-128Z", (x, y, r) => tone(iris, .84 + x / 260 - (y + 170) / 420, r))
  paint("M-24 6L-92 66L-74 66L-76 86L-50 70L-44 90L-6 4Z", (x, y, r) => tone(teal, .2 + (x + 90) / 240, r))
  paint("M40-152C64-162 86-146 84-122C82-98 68-88 57-64C44-34 14-6-26 10C-18-30-12-60 3-92C11-118 18-142 40-152Z", (x, y, r) => tone(teal, .62 + x / 260 - (y + 80) / 380, r))
  paint("M58-72C46-40 20-12-18 4C-6-26 12-58 40-86Z", (x, y, r) => tone(pearl, .72 + x / 300 - y / 900, r))
  paint("M84-122C82-98 70-88 60-70C42-82 46-112 66-118Z", (x, y, r) => tone(rose, .3 + (x - 44) / 90, r))
  line(80, -130, 196, -166, 5, ink)
  paint("M22-88C-8-150-22-214 2-292C52-246 72-172 60-102Z", (x, y, r) => tone(iris, .3 + (x + 10) / 130 - (y + 190) / 460, r))
  paint("M28-98C16-150 12-196 20-240C44-200 52-150 48-106Z", iris[5])
  eye(oval, 60, -134, 8.5)
}

function parakeet(p: Pen) {
  twig(p, 600, 318, -170, 180)
  const { paint, oval, line } = p.place(590, 318, 4, 1.48, true)
  paint("M-16-22L-56 100L-40 94L-34 116L-14 72L24-6Z", (x, y, r) => tone(teal, .14 + (y + 20) / 210, r))
  paint("M-2-14L-22 92L-8 78L22-6Z", gold[4])
  paint("M-10-8C-46-40-50-110-22-162C-6-194 46-200 60-162C72-128 64-58 34-12C20 4 4 4-10-8Z", (x, y, r) => tone(teal, .66 + x / 230 - (y + 90) / 520, r))
  paint("M10-194C40-202 64-184 62-152C48-134 22-142 10-194Z", (x, y, r) => tone(gold, .55 + (x - 20) / 130 - (y + 165) / 180, r))
  paint("M58-174C88-178 92-146 70-128C74-146 66-154 56-152Z", (x, y, r) => tone(red, .32 + (x - 56) / 70, r))
  paint("M-28-140Q14-114 63-136L62-124Q14-102-33-126Z", rose[3])
  paint("M-10-116C-46-88-52-30-26 26C4 2 28-50 24-94C20-116 6-122-10-116Z", (x, y, r) => tone(teal, .26 + x / 210 - (y + 40) / 300, r))
  paint("M-4-86C-24-66-30-36-22-6C-4-24 10-52 8-78Z", teal[5])
  paint("M30-94Q58-84 62-104C62-66 50-34 32-14C24-40 24-70 30-94Z", (x, y, r) => tone(teal, .9 - (y + 60) / 400, r))
  line(-4, 2, 6, 8, 9, "#4b4b66")
  line(18, 2, 28, 8, 9, "#4b4b66")
  eye(oval, 38, -166, 8.5)
}

function owl(p: Pen) {
  twig(p, 600, 440, -190, 190)
  const { paint, oval, line } = p.place(600, 436, 0, 2.06)
  paint("M-62-22C-86-72-82-150-52-182L-62-210L-24-192Q0-198 24-192L62-210L52-182C82-150 86-72 62-22Q0 12-62-22Z", (x, y, r) => tone(iris, .62 - x / 260 - (y + 100) / 420, r))
  paint("M-40-104Q0-124 40-104Q50-48 0-10Q-50-48-40-104Z", (x, y, r) => tone(pearl, .76 - x / 260 - y / 900, r))
  for (const [x, y] of [[-20, -88], [0, -80], [20, -88], [-12, -62], [12, -62], [0, -44]]) {
    line(x - 7, y - 5, x, y + 3, 5, iris[2])
    line(x, y + 3, x + 7, y - 5, 5, iris[2])
  }
  paint("M-60-158Q-94-88-58-20Q-38-64-46-126Z", (x, y, r) => tone(iris, .24 - (y + 90) / 420, r))
  paint("M60-158Q94-88 58-20Q38-64 46-126Z", (x, y, r) => tone(iris, .12 - (y + 90) / 420, r))
  for (const x of [-27, 27]) {
    oval(x, -146, 30, 31, (_x, y, r) => tone(pearl, .92 - (y + 146) / 210, r))
    oval(x, -146, 18, 18, gold[4])
    oval(x, -146, 11, 12, ink)
    oval(x + 4, -151, 4, 4, "#ffffff")
  }
  paint("M-8-136H8L0-112Z", gold[2])
  for (const x of [-20, 20]) for (const d of [-7, 0, 7]) line(x + d, -10, x + d, 4, 6, gold[3])
}

const draw = { "claude-code": cardinal, codex: kingfisher, antigravity: hummingbird, opencode: parakeet, pi: owl }
export type Species = keyof typeof draw
export function specimen(id: Species) {
  const p = pen(40100 + id.length)
  draw[id](p)
  const { plate, details } = p.finish("")
  return { plate, details }
}
