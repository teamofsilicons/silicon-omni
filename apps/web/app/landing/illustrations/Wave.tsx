import { Dust, Glints, Spectrum, type Artwork } from "./SceneParts"

const foam = [
  [197,196,20], [233,146,22], [273,113,32], [317,82,24], [359,65,33], [409,61,28],
  [451,73,26], [486,90,19], [508,111,14], [419,115,14], [388,121,19], [356,138,18],
  [332,164,12], [483,185,11], [530,156,8], [456,218,8], [497,253,5],
]

export function Wave({ id, children }: Artwork) {
  const paint = (name: string) => "url(#" + id + name + ")"
  return <>
    <defs>
      <Spectrum id={id + "sea"} colors={["#9dfaff","#0cdde5","#069de3","#144bdf","#161a81"]}/>
      <Spectrum id={id + "spray"} colors={["#97f7fe","#1adae6","#0091de","#1660ff"]} x={.84} y={.34}/>
      <Spectrum id={id + "sun"} colors={["#ffdc33","#ff8115","#fc393c","#e70c70"]}/>
      <Spectrum id={id + "board"} colors={["#fffda7","#ffbd1c","#ff5a1c","#ad0e54"]}/>
    </defs>
    <Dust points={[[346,106,354,168,"#22bded"],[152,280,180,201,"#126edf"],[1060,290,180,183,"#ff7714"]]}/>
    <g mask={paint("ink")}>
      <circle cx="924" cy="194" r="129" fill={paint("sun")}/>
      <path d="M777 216H1089M764 238H1025M811 256H1071M791 278H1030M815 298H1052M793 315H1042"
        stroke="white" strokeWidth="8"/>
      <path d="M842 162Q856 140 882 159Q895 137 913 145M1066 160Q1076 149 1089 157Q1096 144 1110 146M769 66Q783 52 798 64Q810 45 831 52"
        stroke="#1b287c" strokeWidth="7" strokeLinecap="round" fill="none"/>
      <path d="M78 343C186 305 187 66 361 53Q474 25 534 161C454 86 332 119 359 231C409 382 704 387 820 344Q970 290 1117 341L1020 380Q707 461 403 418Q147 391 78 343Z" fill={paint("sea")}/>
      <path d="M68 356C253 351 171 77 386 60C247 102 236 256 267 314Q290 398 539 421Q223 422 68 356Z" fill="#0b41c3"/>
      <path d="M78 330C242 271 164 113 347 73C158 171 285 325 78 351ZM245 367C161 178 412 64 424 90Q238 141 291 324Z" fill={paint("spray")}/>
      <path d="M171 337C313 299 183 168 379 98C263 170 194 329 446 395Q250 387 171 337Z" fill="#123b9c"/>
      <path d="M249 349C194 173 356 75 438 99C278 96 212 350 609 397Q265 377 249 349Z" fill={paint("spray")}/>
      <path d="M349 99C182 334 465 412 855 353C684 422 260 412 290 207Q298 137 349 99Z" fill="#0b64ca"/>
      <g stroke="#b3fdf8" fill="none" strokeWidth="6" strokeLinecap="round">
        <path d="M130 335Q208 314 222 213M163 350Q253 297 245 201M282 165C242 247 237 313 348 355M307 175C252 345 476 379 541 386M328 164Q272 343 573 373"/>
        <path d="M329 371C614 457 765 344 985 345M592 422Q805 410 1041 345M848 399 1021 363"/>
      </g>
      <path d="M190 202C255 43 441-41 527 142Q465 87 447 107Q490 125 485 186Q463 130 414 131Q465 171 442 215Q434 152 379 141Q357 142 328 192Q331 91 433 85Q300 60 190 202Z"
        fill="#8decfc"/>
      <g fill="#bdfaff" stroke="#27c8e9" strokeWidth="3">
        {foam.map(([x,y,r]) => <circle key={x} cx={x} cy={y} r={r}/>)}
      </g>
      <path d="M215 165Q264 88 321 87C339 23 462 21 494 120Q461 67 391 98Q368 126 349 117Q314 137 301 116Z" fill="#d9fffe"/>
      <path d="M371 291Q463 399 824 351Q954 299 1124 340Q978 321 880 373Q603 469 371 291Z" fill={paint("spray")}/>
      <path d="M419 322Q625 408 832 342Q906 315 984 327Q828 345 685 409Q541 405 419 322Z" fill="#77fbef"/>
      <path d="M207 414H366M435 446H766M839 429H913M761 442H823M935 405H1041" stroke="#287bde" strokeWidth="7"/>
    </g>
    <g className="art-surf">
      <g transform="translate(684 217) rotate(-8) scale(1.21) translate(-120 -103)">{children}</g>
      <g mask={paint("ink")}>
        <path d="M464 336C578 364 821 295 891 283Q844 363 554 374Q487 366 464 336Z" fill={paint("board")}/>
        <path d="M499 347Q687 357 854 301Q656 331 499 347Z" fill="#ff4517"/>
        <path d="M488 350Q432 294 393 303Q449 336 470 374Q537 395 667 363Q555 380 488 350Z" fill="#97fffc"/>
        <path d="M533 367Q427 351 388 283M790 344Q881 303 958 325M678 403Q807 341 904 347" stroke="white" strokeWidth="6" fill="none"/>
      </g>
    </g>
    <g className="art-spray" fill="#0fc2ec">
      {[[515,282,10],[484,266,6],[544,315,6],[429,265,11],[535,137,9],[556,161,6],[474,44,9],[326,19,5],[240,69,10],[865,282,8]].map(([x,y,r]) =>
        <circle key={x} cx={x} cy={y} r={r}/>)}
    </g>
    <Glints points={[[588,128,16,"#219cf7"],[1016,75,11,"#ff8020"],[188,113,17,"#19c8ec"],[811,217,11,"#ffc122"],[866,387,14,"#7ff8fc"]]}/>
  </>
}
