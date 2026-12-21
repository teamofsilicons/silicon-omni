import { Spectrum } from "./SceneParts"

export const spectrum = ["#e31060", "#ff5124", "#ffb20c", "#03cd90", "#00a5f4", "#5030da"]

// Each SVG carries its own palette and geometry, even when all five share a page.
export function Glass({ id, wedge = false }: { id: string; wedge?: boolean }) {
  const fill = (name: string) => "url(#" + id + name + ")"
  return <defs>
    <Spectrum id={id + "ice"} x={.22} colors={["#04bdff", "#75f6ff", "#e9ffff", "#93daff", "#6861f7", "#190aa3"]}/>
    <Spectrum id={id + "rim"} x={.7} y={.85} colors={["#5121d5", "#0e5bef", "#86feff", "#feffff", "#00a1fa", "#4924ce"]}/>
    <Spectrum id={id + "iris"} x={.88} y={.3} colors={["#eb146f", "#ff7f38", "#ffe084", "#4bffeb", "#488dfc", "#9432ed"]}/>
    <Spectrum id={id + "edge"} x={.1} colors={["#f498ff", "#9032ef", "#141195", "#02bcff", "#0335bc", "#18087c"]}/>
    <Spectrum id={id + "beam"} colors={["#7334fe","#08a8ff","#76feff","#ffffff","#8bffff","#1387ff","#4521d7"]}/>
    <radialGradient id={id + "shine"}>
      <stop stopColor="white"/><stop offset=".22" stopColor="#efffff"/>
      <stop offset=".55" stopColor="#56f9ff" stopOpacity=".5"/><stop offset="1" stopColor="#2c78ff" stopOpacity="0"/>
    </radialGradient>
    {/* The center of the front face is the optical axis. */}
    {wedge && <g id={id + "wedge"} strokeLinejoin="round">
      <path d="M-182 140 0-178 68-204 242 91 182 140Z" fill={fill("ice")}/>
      <path d="M0-178 68-204 242 91 182 140Z" fill={fill("edge")}/>
      <path d="M3-176 66-198 164-22 83-52Z" fill={fill("iris")}/>
      <path d="M75-58 218 63 183 134Z" fill="#01deff" opacity=".58"/>
      <path d="M-181 139-103 83 240 90 181 140Z" fill={fill("edge")}/>
      <path d="M-181 139-43 96 179 139Z" fill={fill("iris")} opacity=".83"/>
      <path d="M-180 138 0-178 182 138Z" fill={fill("ice")} opacity=".56"/>
      <path d="M-148 116 1-148-74 62Z" fill="#fdffff" opacity=".67"/>
      <path d="M6-159 163 115 68 75Z" fill="#2520cb" opacity=".48"/>
      <path d="M-164 129-79 23 45 125Z" fill={fill("iris")} opacity=".48"/>
      <path d="M-182 140 0-178 68-204 242 91 182 140Z" stroke={fill("rim")} fill="none" strokeWidth="10"/>
      <path d="M-179 137 0-175 180 137ZM-179 137-108 85 240 91M-108 85 68-202" stroke="white" strokeWidth="3.5" opacity=".88" fill="none"/>
      <path d="M-169 130 1-163 169 130Z" stroke="#41f7ff" strokeWidth="4" opacity=".7" fill="none"/>
      <path d="M-175 141H180L239 92" fill="none" stroke="#3613ad" strokeWidth="7"/>
      <path d="M-115 36-26-121M80-170 126-95M71 134H151" stroke="white" strokeWidth="6" fill="none"/>
    </g>}
  </defs>
}

export function Flare({ id, x, y, size = 1 }: { id: string; x: number; y: number; size?: number }) {
  return <g transform={"translate(" + x + " " + y + ") scale(" + size + ")"}>
    <g className="prism-flare">
      <circle r="100" fill={"url(#" + id + "shine)"}/>
      <path d="M0-83Q5-14 13-10T122 0Q18 4 11 10T0 79Q-4 14-11 10T-122 0Q-14-4-10-11T0-83Z" fill="white"/>
      <path d="M-34-35 0-8 39-38 9 0 33 33 0 8-35 35-8 0Z" fill="white" opacity=".8"/>
    </g>
  </g>
}

export function Pulse({ d, index = 0 }: { d: string; index?: number }) {
  return <path d={d} className="art-ray" fill="none" pathLength="100" stroke="white" strokeWidth="5"
    strokeDasharray="7 112" strokeDashoffset="9" strokeLinecap="round" style={{ animationDelay: -index * .42 + "s" }}/>
}

export function Beam({ id, from, to, y }: { id: string; from: number; to: number; y: number }) {
  return <g transform={"translate(" + from + " " + y + ") scale(" + (to - from) / 250 + " 1)"}>
    <path d="M0-6 250-26V26L0 6Z" fill={"url(#" + id + "beam)"}/>
    <path d="M0 0 250-7V7Z" fill="white"/>
    <Pulse d={to < from ? "M250-16 0-5" : "M0-5 250-16"}/>
  </g>
}
