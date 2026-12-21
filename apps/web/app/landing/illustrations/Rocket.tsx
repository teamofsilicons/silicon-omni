import { Dust, Glints, Spectrum, type Artwork } from "./SceneParts"

const trails = [
  ["#ffb30c","M559 325C395 333 392 59 136 85Q304 97 359 224Q437 351 559 325Z"],
  ["#fb4c1b","M560 317C367 306 389 98 87 137Q267 124 344 250T560 333Z"],
  ["#ef085d","M559 319C375 338 318 107 48 223Q211 179 349 290Q457 368 559 331Z"],
  ["#7326dc","M558 325C397 380 246 173 76 302Q191 252 318 320Q468 390 558 334Z"],
  ["#1844cb","M558 321C376 442 302 234 127 366Q243 327 353 377T558 334Z"],
  ["#03b3db","M553 329C404 467 305 302 191 428Q252 385 359 422Q471 449 553 329Z"],
]

export function Rocket({ id, children }: Artwork) {
  const paint = (name: string) => "url(#" + id + name + ")"
  return <>
    <defs>
      <Spectrum id={id + "red"} colors={["#ffcb46","#ff5314","#f41334","#bf0739","#610e58"]}/>
      <Spectrum id={id + "hull"} colors={["#84cfff","#f1ffff","#c2edff","#6aa0fa","#2432a3"]}/>
      <Spectrum id={id + "fin"} x={.25} colors={["#ff9030","#ff2842","#a00443","#310d74"]}/>
      <Spectrum id={id + "jet"} x={1} y={0} colors={["#ff2339","#ff8b06","#ffed44","#fffcf0"]}/>
      <Spectrum id={id + "dome"} x={.75} colors={["#c4fffe","#e1faff","#4fcbff","#1d32b7"]}/>
      <clipPath id={id + "cockpit"}><path d="M637 202V16H934V183Q809 155 637 184Z"/></clipPath>
    </defs>
    <Dust points={[[224,127,287,135,"#fb541c"],[158,309,279,189,"#5b43fa"],[413,369,337,135,"#3555dd"],[1004,226,316,330,"#da2753"]]}/>
    <g mask={paint("ink")}>
      {trails.map(([color, d]) => <path key={color} fill={color} d={d}/>)}
      <g className="art-thrust">
        <path d="M575 293Q516 274 441 297L489 310Q380 281 292 228Q368 314 488 330Q417 351 346 329Q438 396 581 343Z" fill={paint("jet")}/>
        <path d="M569 308 485 299 517 322 449 325 528 337 491 354 585 334Z" fill="#fffaae"/>
      </g>
    </g>
    <g transform="rotate(-15 790 245)">
      <g mask={paint("ink")}>
        <path d="M694 224Q669 123 472 134L571 225Z" fill={paint("red")}/>
        <path d="M518 150Q624 167 651 222H603Z" fill="#ffcc41"/>
        <path d="M707 298Q651 395 477 367L570 281Z" fill={paint("fin")}/>
        <path d="M511 359 574 307 633 313Q581 349 511 359Z" fill="#ff7125"/>
        <path d="M637 215C621-22 919-21 934 207Z" fill={paint("dome")} stroke="#2e77d8" strokeWidth="7"/>
        <path d="M652 159Q670 28 817 40Q672 18 652 159Z" fill="white"/>
      </g>
      <g clipPath={paint("cockpit")}>
        <g transform="translate(679 28) scale(.87)">{children}</g>
      </g>
      <g mask={paint("ink")}>
        <path d="M674 124Q701 62 766 60M843 76Q884 95 895 142" stroke="white" opacity=".8" strokeWidth="8" strokeLinecap="round" fill="none"/>
        <path d="M534 212Q512 246 534 291L617 279V222Z" fill={paint("hull")} stroke="#1d1b79" strokeWidth="6"/>
        <path d="M593 189Q960 123 1126 251Q971 390 593 314Q564 253 593 189Z" fill={paint("red")}/>
        <path d="M653 180Q839 156 986 192Q1023 242 986 313Q839 352 653 324Q611 259 653 180Z" fill={paint("hull")}/>
        <path d="M976 188Q1015 244 977 317" fill="none" stroke="#ffaf0e" strokeWidth="16"/>
        <path d="M1019 210Q1067 221 1099 244Q1048 229 1022 227Z" fill="#ffd557"/>
        <path d="M619 187Q584 250 619 320M644 183Q610 249 644 324" fill="none" stroke="#ffc434" strokeWidth="9"/>
        <path d="M671 204Q801 183 948 203" stroke="white" strokeWidth="9" strokeLinecap="round" fill="none"/>
        <path d="M692 308Q822 322 942 302" stroke="#3945c1" strokeWidth="6" strokeDasharray="6 12" fill="none"/>
        <path d="M779 250Q673 215 499 260Q703 284 779 250Z" fill={paint("fin")}/>
        <path d="M765 250Q677 230 556 257Z" fill="#ffb022"/>
        {["#42cdf7","#ffb628","#ff6827","#161e73"].map((color,i) =>
          <circle key={i} cx={836 + i * 26} cy="253" r="19" fill={color}/>)}
      </g>
    </g>
    <Glints points={[[394,101,19,"#ff9f15"],[156,255,11,"#ed1c58"],[509,55,10,"#fd5522"],[1039,65,22,"#2385ea"],[934,373,20,"#1b63ff"],[1065,280,12,"#ffb400"]]}/>
  </>
}
