import { Dust, Glints, Spectrum, type Artwork } from "./SceneParts"

export function Orbit({ id, children }: Artwork) {
  const rings = [
    { angle: -11, rx: 536, ry: 126, color: "#1e68e7" },
    { angle: 14, rx: 416, ry: 134, color: "#645af1" },
    { angle: -31, rx: 321, ry: 99, color: "#f85538" },
  ]
  const path = (front: boolean) => rings.map(({ angle, rx, ry, color }, i) => {
    const start = front ? -rx : rx
    const d = "M" + start + " 0A" + rx + " " + ry + " 0 0 0 " + (-start) + " 0"
    return <g key={angle} transform={"translate(600 242) rotate(" + angle + ")"}>
      <path d={d} stroke={color} fill="none" strokeWidth={i ? 3 : 5} opacity={front ? .74 : .45}/>
      <path className="art-comet" d={d} stroke={color} strokeWidth="9" fill="none" strokeLinecap="round"
        pathLength="100" strokeDasharray="1 5 0.1 93.9" style={{ animationDelay: -i * 1.6 + "s" }}/>
    </g>
  })
  return <>
    <defs>
      {[
        ["#fff5a2","#ffb11d","#ff491e","#d40053","#471558"],
        ["#adfff0","#31ebdb","#08aaba","#046395","#241171"],
        ["#f2c4ff","#de6afc","#8334e8","#4620a5","#18065d"],
        ["#fffbb6","#ffc326","#fb8e06","#f2391d","#ae0634"],
      ].map((colors,i) => <radialGradient key={i} id={id + "orb" + i} cx=".28" cy=".23" r=".79">
        {colors.map((color,j) => <stop key={color} offset={j/4} stopColor={color}/>)}
      </radialGradient>)}
      <Spectrum id={id + "ring"} colors={["#f83a56","#ff6728","#ffe45a","#f9243d"]}/>
      <clipPath id={id + "bands"}><circle r="92"/></clipPath>
    </defs>
    <Dust points={[[301,226,445,315,"#ee4751"],[890,240,438,408,"#2652e7"],[596,240,470,385,"#49c4f5"]]}/>
    {path(false)}
    <g transform="translate(404 57) scale(1.63)"><g className="art-float">{children}</g></g>
    {path(true)}
    <g mask={"url(#" + id + "ink)"}>
      <g transform="translate(218 185) rotate(-19)">
        <g className="art-float">
          <ellipse rx="152" ry="30" stroke="#e62134" strokeWidth="12" fill="none"/>
          <circle r="92" fill={"url(#" + id + "orb0)"}/>
          <g clipPath={"url(#" + id + "bands)"} strokeWidth="11" fill="none">
            <path d="M-92-61Q-8-6 98-44M-112 5Q0 72 121 11" stroke="#820933" opacity=".42"/>
            <path d="M-103-39Q0 15 91-20M-109 25Q-4 104 104 38" stroke="#ffdc57" opacity=".85"/>
            <path d="M-100-20Q0 30 100-3" stroke="#ed2032" strokeWidth="7"/>
          </g>
          <path d="M-152 0A152 34 0 0 0 152 0" fill="none" stroke={"url(#" + id + "ring)"} strokeWidth="15"/>
          <path d="M-164 0A164 48 0 0 0 164 0" fill="none" stroke="#ff9321" strokeWidth="4"/>
        </g>
      </g>
      <g transform="translate(977 295)">
        <g className="art-float" style={{animationDelay:"-2s"}}>
          <circle r="81" fill={"url(#" + id + "orb1)"}/>
          <path d="M-52-51Q-2-14 76-26M-73-4Q-18 34 70 14M-63 34Q0 65 49 53" fill="none" stroke="#70fff2" strokeWidth="7" opacity=".62"/>
          <ellipse cx="16" cy="-12" rx="24" ry="12" fill="#1055b5"/>
          <ellipse cx="14" cy="-14" rx="18" ry="7" fill="#52efed"/>
        </g>
      </g>
      <circle cx="863" cy="89" r="44" fill={"url(#" + id + "orb2)"}/>
      <circle cx="387" cy="387" r="35" fill={"url(#" + id + "orb3)"}/>
      <circle cx="801" cy="419" r="17" fill={"url(#" + id + "orb0)"}/>
      <circle cx="1130" cy="148" r="14" fill={"url(#" + id + "orb3)"}/>
    </g>
    <Glints points={[[367,101,25,"#ffbd1c"],[115,278,13,"#ff7634"],[797,207,12,"#8960ff"],[1031,110,20,"#05c7ef"],[723,421,12,"#1ca0ff"],[476,49,9,"#c251fb"],[293,369,8,"#ff6248"]]}/>
  </>
}
