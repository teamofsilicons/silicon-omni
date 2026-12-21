import { Dust, Glints, Spectrum, type Artwork } from "./SceneParts"

// Flight feathers overlap from the trailing edge up to the tip. Each colored
// vane has a separate underside and a narrow highlight along its shaft.
const primaries = [
  [256, 386, 307], [304, 371, 303], [354, 352, 289], [397, 320, 282],
  [447, 279, 263], [492, 231, 245], [524, 176, 223], [551, 106, 204], [562, 20, 188],
]

function Wing({ id, warm }: { id: string; warm: boolean }) {
  const root = id + (warm ? "sun" : "sky")
  const shadow = warm ? "#8b0b40" : "#0c1d88"
  const tip = warm ? "#ffa418" : "#10dbef"
  const gleam = warm ? "#fff099" : "#93ffff"
  return <g transform={warm ? "translate(600) scale(-1 1)" : "translate(600)"}>
    <defs>
      <Spectrum id={root} x={1} y={.1} colors={warm
        ? ["#9b0047", "#fc2441", "#ffb016", "#ff5810", "#d20830", "#700934"]
        : ["#690fdc", "#253ada", "#08e5e8", "#078be4", "#224cd5", "#041a78"]}/>
      <Spectrum id={root + "down"} x={.18} colors={warm
        ? ["#ffe89e", "#ff9517", "#ff3825", "#bf034c"] : ["#9afffb", "#00cbdc", "#165cef", "#471ac3"]}/>
    </defs>
    <g className="art-wing">
      <path d="M72 252Q132 164 252 163Q410 144 538 58Q488 228 351 317Q212 401 72 308Z" fill={shadow}/>
      {primaries.map(([x,y,bend],i) => <g key={x}>
        <path d={"M61 267C170 165 " + (x-180) + " " + bend + " " + x + " " + y +
          "C" + (x-40) + " " + (y+92) + " " + (x-166) + " " + (bend+67) + " 98 328Z"}
          fill={"url(#" + root + ")"} stroke={shadow} strokeWidth="3"/>
        <path d={"M129 254Q" + (x-112) + " " + (bend+20) + " " + (x-9) + " " + (y+12) +
          "Q" + (x-88) + " " + (bend+46) + " 129 296Z"} fill={i % 3 ? shadow : tip} opacity=".48"/>
        <path d={"M150 260Q" + (x-105) + " " + (bend+22) + " " + (x-26) + " " + (y+25)}
          stroke={gleam} strokeWidth="3.5" fill="none" opacity=".68"/>
      </g>)}
      <path d="M75 262C161 111 258 189 411 103Q343 181 225 222Q150 225 122 313Z" fill={"url(#" + root + "down)"}/>
      {Array.from({ length: 8 }, (_, i) => <g key={i} transform={"translate(" + (119 + 5 * i) + " " + (280 - 12 * i) + ") rotate(" + (36 - i * 8) + ") scale(" + (.56 + i * .07) + ")"}>
        <path d="M0 0Q82-45 205-21Q162 34 0 48Z" fill={"url(#" + root + "down)"} stroke={shadow} strokeWidth="2"/>
        <path d="M46 6Q106-24 179-16Q123-13 70 6Z" fill={gleam} opacity=".76"/>
      </g>)}
      <path d="M75 266Q135 155 284 157Q218 175 194 229Q167 309 99 310Z" fill={"url(#" + root + "down)"}/>
      <path d="M114 238Q159 173 250 166" stroke={gleam} strokeWidth="8" fill="none" strokeDasharray="27 8 6 11"/>
    </g>
  </g>
}

export function Wings({ id, children }: Artwork) {
  return <>
    <Dust points={[[140,171,250,283,"#f14822"],[1040,179,271,265,"#2460fa"],[398,371,135,114,"#f78124"],[792,374,136,108,"#237bff"]]}/>
    <g mask={"url(#" + id + "ink)"}>
      <Wing id={id} warm/><Wing id={id} warm={false}/>
    </g>
    <g transform="translate(406 83) scale(1.62)">
      <g className="art-float">{children}</g>
    </g>
    <Glints points={[[363,89,21,"#ff8019"],[458,143,9,"#fc3d42"],[761,108,19,"#126ded"],[838,65,8,"#15c2e8"],[327,401,12,"#ffbe19"],[891,393,14,"#0059ec"]]}/>
  </>
}
