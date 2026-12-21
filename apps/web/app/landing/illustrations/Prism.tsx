import { Dust, Glints, Spectrum, type Artwork } from "./SceneParts"

const rays = ["#ef155b", "#ff5226", "#ffb000", "#1ad388", "#04b8ed", "#4233dd"]

export function Prism({ id, children }: Artwork) {
  const paint = (name: string) => "url(#" + id + name + ")"
  return <>
    <defs>
      <Spectrum id={id + "glass"} x={.25} colors={["#8efffb","#5fcaff","#6662f9","#2629c8","#15097b"]}/>
      <Spectrum id={id + "mirror"} x={.75} y={.4} colors={["#ff459e","#ffd297","#96f7ff","#3c6dff","#4c16d5"]}/>
      <Spectrum id={id + "beam"} colors={["#7860fa","#1fb6ff","#edffff","#21ddec","#3063ed"]}/>
      <radialGradient id={id + "lamp"}>
        <stop stopColor="white"/><stop offset=".34" stopColor="#bfffff" stopOpacity=".94"/>
        <stop offset="1" stopColor="#17cbff" stopOpacity="0"/>
      </radialGradient>
    </defs>
    <Dust points={[[174,109,252,132,"#fa5537"],[184,359,276,165,"#284bdb"],[545,393,360,110,"#7d53f1"],[1046,257,152,356,"#1679f5"]]}/>
    <g mask={paint("ink")}>
      {/* Parallel spectral bands narrow as they enter the crystal. */}
      {rays.map((color,i) => {
        const x = [84,125,62,104,55,93][i], y = 62 + i*70
        const d = "M" + x + " " + y + "L566 " + (215 + i*10)
        return <g key={color}>
          <path d={"M" + x + " " + (y-14) + "L566 " + (210 + i*10) + "V" + (220 + i*10) + "L" + x + " " + (y+14) + "Z"} fill={color}/>
          <path d={d} stroke="white" strokeWidth="4" strokeDasharray="4 25" opacity=".62"/>
          <path className="art-ray" d={d} pathLength="100" stroke="white" strokeWidth="6"
            strokeDasharray="7 112" strokeDashoffset="9" style={{ animationDelay: -i * .48 + "s" }}/>
          {[0,1,2].map(j => <rect key={j} x={x - 13 - j * 14} y={y - j * 7} width="9" height="9" fill={color} opacity={1 - j*.28}/>)}
        </g>
      })}
      <path d="M337 370 514 40 612 77 744 366 598 434Z" fill={paint("glass")} fillOpacity=".76"/>
      <path d="M514 40 612 77 744 366 598 434Z" fill={paint("mirror")}/>
      <path d="M337 370 598 434 744 366 532 321Z" fill="#3910bb" opacity=".86"/>
      <path d="M337 370 514 40 535 320Z" fill={paint("mirror")} opacity=".65"/>
      <path d="M379 348 512 68 478 231Z" fill="#caffff" opacity=".72"/>
      <path d="M598 434 688 211 612 77Z" fill="#012ace" opacity=".57"/>
      <path d="M353 359 534 321 598 434 479 369Z" fill="#ed5491" opacity=".59"/>
      <path d="M620 406 677 269 724 354Z" fill="#00dfff" opacity=".78"/>
      <path d="M337 370 514 40 612 77 744 366 598 434ZM514 40 598 434M338 370 534 321 744 366M534 321 612 77"
        fill="none" stroke="#bcffff" strokeWidth="6" strokeLinejoin="round"/>
      <path d="M337 370 598 434 744 366 612 77" stroke="#231597" opacity=".64" strokeWidth="6" fill="none"/>
      <path d="M430 213 580 227 682 237 579 255 407 253Z" fill="white" opacity=".66"/>
      <path d="M565 236 838 203V269L565 246Z" fill={paint("beam")}/>
      <path d="M569 242 838 232V246Z" fill="white"/>
    </g>
    <g className="art-light">
      <circle cx="567" cy="241" r="88" fill={paint("lamp")}/>
      <path d="M567 165 579 227 653 240 580 250 569 323 555 252 483 240 556 227Z" fill="white"/>
    </g>
    <g transform="translate(746 59) scale(1.65)"><g className="art-float">{children}</g></g>
    <Glints points={[[347,82,16,"#e45c49"],[695,112,17,"#3bccff"],[770,326,11,"#5a34e3"],[1059,107,22,"#3862fc"],[838,132,8,"#18cafa"],[1093,316,11,"#744aff"]]}/>
  </>
}
