import { blue, cream, gold, ink, iris, note, pen, red, rose, teal, tone, trace } from "./engine"

export function downbeat() {
  const p = pen(1288)
  const varnish = ["#57112f", "#83102b", "#b91c22", "#e33c17", "#ff6614", "#ff9927", "#ffd060", "#fff1ae"]
  const indigo = ["#101233", "#131955", "#142277", "#193fbb", "#1466d2", "#1295e1", "#37d0f6", "#a8ffff"]
  const wood = (x: number, y: number, r: number) =>
    tone(varnish, 0.44 - 0.24 * Math.sin(x / 19) - 0.14 * Math.cos(y / 29) - x / 464, r)
  const enamel = (x: number, y: number, r: number) =>
    tone(indigo, 0.35 + (870 - x) / 620 + 0.16 * Math.sin(x / 43) + 0.12 * Math.cos(y / 25), r)
  // A carved cello with a maple belly, two sound holes and a fine horsehair bow.
  const c = p.place(271, 291, 17, 1.05)
  c.line(0, 88, 0, 151, 8, ink)
  c.paint(
    "M-24-142C-96-144-92-88-79-70Q-48-41-84-8C-136 56-98 128-4 126C82 128 115 61 68 2Q39-36 65-59C84-104 54-129 20-140Z",
    (x, y, r) => tone(red, 0.16 + (x + 85) / 695, r),
  )
  c.paint(
    "M-10-145C-66-142-87-111-71-74L-63-77Q-30-41-75-7L-80-14C-142 60-79 116 4 116C81 114 142 62 82-14L77-7Q33-35 66-77L72-74C93-119 52-145 18-143Z",
    wood,
  )
  c.paint(
    "M-5-130Q-64-132-64-88Q-52-106-36-105Q-51-90-36-52Q-21-16-64 1Q-113 41-69 75Q-78 38-48 18C-12-5-19-49-5-130Z",
    (x, y, r) => tone(red, 0.63 + (x + 50) / 214, r),
  )
  c.paint("M18-95Q56-142 67-85Q55-101 42-64Q42-41 25-48Z", red[2])
  c.paint("M54 0Q126 31 67 84Q97 47 54 0Z", gold[5])
  c.paint("M-13-181L-12-222H12L14-183L12-177L19-8H-19L-9-178Z", ink)
  c.paint("M-10-223H0L-1-26L-12-10Z", iris[1])
  for (const y of [-218, -195]) {
    c.line(-25, y, 24, y + 10, 5, ink)
    c.oval(-25, y, 9, 6, ink)
    c.oval(25, y + 10, 9, 6, ink)
  }
  c.oval(2, -236, 18, 18, wood)
  c.oval(2, -237, 10, 11, red[0])
  c.oval(2, -237, 5, 5, gold[4])
  c.paint("M-23 47H22L11 112H-10Z", ink)
  c.paint("M-17 52H-6L-9 90Z", iris[2])
  c.line(-26, 21, 26, 21, 9, gold[5])
  for (const s of [1, -1]) {
    c.oval(36 * s, -24, 5.5, 6, ink)
    c.oval(41 * s, 29, 6.5, 7, ink)
    trace(p, `M${s * 36}-24C${s * 60}-27 ${s * 17} 38 ${s * 41} 29`, ink, 5.1, 1, c.pose)
  }
  for (const x of [-9, -3, 3, 9]) trace(p, `M${x * 0.56}-193L${x} 49`, cream, 1.35, 0.92, c.pose)
  trace(p, "M-66 84Q-36 107-5 104M-60-91Q-58-119-20-128", cream, 3, 0.88, c.pose)
  trace(p, "M151 240Q259 288 431 348", ink, 6.5)
  trace(p, "M150 240L142 251L418 364L427 347", red[2], 3)
  trace(p, "M148 249L418 360", gold[5], 2.5)
  p.line(398, 346, 444, 365, 15, ink)

  // The piano is seen from the keyboard end. A band of gold catches the inside of the lid.
  p.paint("M744 305H772L771 407L758 418H750Z", enamel)
  p.paint("M908 330H940L931 435H916Z", enamel)
  p.paint("M1016 267H1042L1035 373H1024Z", enamel)
  for (const [x, y] of [
    [759, 414],
    [924, 435],
    [1030, 373],
  ])
    p.oval(x, y, 11, 8, gold[3])
  p.paint("M736 266L967 218Q1080 206 1053 277L947 350L729 323Z", enamel)
  p.paint("M944 326L1058 248Q1065 293 1044 304Q1003 316 937 363Z", (x, y, r) => tone(indigo, 0.2 + (x - 950) / 260, r))
  p.paint("M746 251L947 218Q1054 206 1058 247L945 300L738 275Z", (x, y, r) => tone(gold, 0.48 + Math.sin(x / 30) * 0.31, r))
  for (let i = 0; i < 6; i++) p.line(830 + i * 24, 268 + i * 3, 914 + i * 18, 230 + i * 1.5, 3, cream)
  p.paint("M769 97L947 40L952 56C1009 47 967 139 1033 181Q1068 208 1055 247Q968 204 818 230Z", enamel)
  p.paint("M779 117L935 62C967 81 947 158 1007 190Q1036 204 1043 229L816 211Z", (x, y, r) =>
    tone(indigo, 0.59 - (x - 814) / 455 - (y - 124) / 364, r),
  )
  p.paint("M771 94L945 34L958 45L784 109Z", (x, y, r) => tone(blue, 0.47 + (938 - x) / 394, r))
  p.paint("M771 100L790 108L867 246L849 249Z", ink)
  p.line(803, 146, 800, 262, 8, ink)
  p.line(815, 130, 817, 259, 7, gold[4])
  p.paint("M758 240L952 260V305L736 286Z", enamel)
  p.paint("M772 267L938 284L907 319L722 296Z", cream)
  p.paint("M722 294L907 315L909 332L723 308Z", "#9de1ef")
  for (let i = 1; i < 16; i++) {
    const x = 768 + i * 10.6,
      y = 267 + i * 1.13
    trace(p, `M${x} ${y}l${-43 + i * 0.69} ${29 + i * 0.12}v10`, ink, 1.8)
    if ([1, 2, 4, 5, 6].includes(i % 7)) trace(p, `M${x} ${y}l${-24 + i * 0.42} 17`, ink, 6)
  }
  p.paint("M703 303L907 329L908 355L703 329Z", enamel)
  p.paint("M907 312L960 273L952 318L908 356Z", indigo[1])
  p.line(707, 329, 909, 355, 5, gold[4])
  p.paint("M803 211L893 219L890 267L801 259Z", ink)
  p.paint("M797 204Q822 199 845 212Q854 204 886 212L892 259Q855 252 845 257Q828 248 800 250Z", cream)
  trace(p, "M844 212L846 254M806 218L833 220M805 228L834 230M854 225L880 228M854 235L880 238", ink, 2.3)

  // Rosy footlights and a miniature conductor in a bow tie.
  p.oval(560, 418, 116, 25, (x, y, r) => tone(rose, 0.28 + 0.14 * Math.sin(x / 37), r))
  p.line(445, 401, 445, 419, 7, rose[2])
  p.line(675, 401, 675, 419, 6, ink)
  p.oval(560, 403, 117, 24, (x, y, r) => tone(red, 0.43 + (410 - y) / 100 + (532 - x) / 500, r))
  p.oval(560, 402, 94, 14, ink)
  p.line(445, 302, 494, 316, 23, blue[2])
  p.line(653, 305, 674, 276, 19, blue[1])
  const pose = p.silicon(556, 311, 1.17, -3)
  p.paint("M556 359L527 345L530 373L556 364L577 374L580 345Z", rose[3])
  p.oval(554, 361, 8, 8, gold[4])
  p.oval(447, 302, 18, 16, blue[3])
  p.oval(441, 296, 13, 12, blue[5])
  trace(p, "M675 272L727 147", ink, 4.6)
  p.line(667, 283, 689, 243, 9, gold[3])
  p.oval(672, 277, 17, 18, blue[2])
  p.oval(670, 272, 12, 13, blue[5])
  p.oval(727, 145, 6, 6, gold[4])
  note(p, 405, 156, -13, 0.8, red)
  note(p, 489, 117, 14, 1.02, rose, true)
  note(p, 626, 129, -9, 1.08, teal)
  note(p, 710, 77, 12, 0.64, blue)
  note(p, 153, 184, -23, 0.72, gold, true)
  return p.finish(pose)
}
