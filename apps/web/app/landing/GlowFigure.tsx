// A silhouette on a 16 × 16 grid. The same shape supplies the luminous
// background and the smaller points of light on top of it.
const figures = {
  "claude-code": {
    color: ["#ffcc88", "#ff785d", "#ff536a"],
    outline: "M20 40h10v10h60V40h10v10h10v20h20V60h10v30h-10v10h-10v10h-10v20h-10v-20H80v20H70v-20H50v20H40v-20H30v20H20z",
    eyes: "M30 70h10v10H30zM60 70h10v10H60z",
  },
  codex: {
    color: ["#adf9ff", "#58bcff", "#437bff"],
    outline: "M70 10h20v10h-5v20h25v10h10v40h-10v10H90v10h10v10h10v10H90v-10H70v10H50v-10h10v-10h10v-10H50V90H40V50h10V40h25V20h-5z M30 90h10v20H30z M120 90h10v20h-10z",
    eyes: "M60 60h10v15H60zM90 60h10v15H90z",
  },
  antigravity: {
    color: ["#e5ff91", "#73efbc", "#14cca5"],
    outline: "M50 20h20v10h10v10h10V30h10V20h20v20h-10v10H90v10h20v10h10v10h10v40h-10v10H40v-10H30V80h10V70h10V60h30V50H60V40H50z",
    eyes: "M50 90h10v15H50zM90 90h10v15H90z",
  },
  opencode: {
    color: ["#f7dfff", "#c29aff", "#9a70fa"],
    outline: "M60 30h40v10h20v10h10v80h-10v-10h-20v10H90v-10H70v10H60v-10H40v10H30V50h10V40h20z",
    eyes: "M60 65h10v15H60zM100 65h10v15h-10z",
  },
  pi: {
    color: ["#fff3ad", "#ffc95e", "#ff913b"],
    outline: "M70 30h20v20h20v10h10v20h20v10h-20v20h-20v20H90v-20H70v20H60v-20H40V90H20V80h20V60h10V50h20z",
    eyes: "M60 70h10v10H60zM90 70h10v10H90z",
  },
  custom: {
    color: ["#d2e6ff", "#75a1ff", "#456bff"],
    outline: "M70 40h20v30h30v20H90v30H70V90H40V70h30z",
    eyes: "",
  },
}

export function GlowFigure({ id, prefix = "" }: { id: keyof typeof figures; prefix?: string }) {
  const { color, outline, eyes } = figures[id]
  const key = prefix + id
  const paint = "url(#paint-" + key + ")"
  return <svg className="glow-figure" viewBox="0 0 160 160" aria-hidden>
    <defs>
      <linearGradient id={"paint-" + key} x1=".25" y1="0" x2=".7" y2="1">
        {color.map((stop, i) => <stop key={stop} offset={i / 2} stopColor={stop} />)}
      </linearGradient>
      <pattern id={"led-" + key} width="5" height="5" patternUnits="userSpaceOnUse">
        <circle cx="2.5" cy="2.5" r="2.03" fill="white" />
      </pattern>
      <mask id={"screen-" + key}><rect width="160" height="160" fill={"url(#led-" + key + ")"} /></mask>
    </defs>
    <path className="bloom" fill={paint} d={outline} />
    <g mask={"url(#screen-" + key + ")"}>
      <path fill={paint} d={outline} />
      {eyes && <path className="eyes" fill="#141426" d={eyes} />}
    </g>
    {id === "custom" && <circle cx="80" cy="80" r="52" fill="none" stroke={paint} strokeWidth="3" strokeDasharray=".1 7" strokeLinecap="round" />}
  </svg>
}
