import { useId } from "react"
import { bodyPath, SiliconEyes } from "./Silicon"
import { FocusMatrix, LooseMarks } from "./FocusMatrix"
import { bands, beam, front, pose, side } from "./focusInk"
import { sceneSelection } from "./scenes"
import "./focus.css"

const ink = "#142858"
const paper = "#fffef5"
const leaves = "M114 45Q76 51 72 14Q106 12 114 45ZM116 44Q115 9 160 13Q151 45 116 44Z"
const depth = "M80 60L97 51H177V61H197V71H207V91H217V151L207 156V161L197 166V171L180 180H177V191L160 200 140 180H117V191L100 200 74 177Z"

function Screens({ id }: { id: string }) {
  return <defs>
    <FocusMatrix id={id}/>
    <pattern id={id+"hatch"} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(31)">
      <path d="M2 0V6" fill="none" stroke={ink} strokeWidth="1.45"/>
    </pattern>
    <clipPath id={id+"input"} data-hover="">
      {bands.map(band => <path key={band.ink} d={band.shape}/>)}
    </clipPath>
    <clipPath id={id+"glass"} data-hover="">
      <path d={front}/><path d={side}/><path d={beam}/>
    </clipPath>
    <clipPath id={id+"body"} data-hover="">
      <path d={bodyPath} transform={pose}/><path d={depth} transform={pose}/><path d={leaves} transform={pose}/>
    </clipPath>
    <pattern id={id+"blue"} data-hover="" width="35" height="30" patternUnits="userSpaceOnUse">
      <path fill="#1946ff" d="M0 5h5v5H0zM20 0h5v5h-5zM15 15h5v5h-5zM30 25h5v5h-5z"/>
      <path fill="#97f8ff" d="M25 10h5v5h-5zM5 20h5v5H5z"/>
    </pattern>
    <pattern id={id+"red"} data-hover="" width="31" height="33" patternUnits="userSpaceOnUse" fill="#ff5329">
      <circle cx="5" cy="7" r="3.2"/><circle cx="23" cy="4" r="2.8"/><circle cx="17" cy="20" r="3.1"/>
      <circle cx="6" cy="28" r="2" fill="#ffa31c"/><circle cx="28" cy="13" r="2.4" fill="#ffb525"/>
    </pattern>
  </defs>
}

// The pattern stays registered to the paper. Only the small area revealing it moves.
function Exchange({ id, clip, color }: { id: string; clip: string; color: string }) {
  return <g data-hover="" className="focus-brush" opacity="0" clipPath={"url(#"+id+clip+")"} fill={"url(#"+id+color+")"}>
    <circle r="86" opacity=".22"/><circle r="63" opacity=".46"/><circle r="36" opacity=".84"/>
  </g>
}

function Prism({ id }: { id: string }) {
  const square = "url(#"+id+"square)"
  const hatch = "url(#"+id+"hatch)"
  return <>
    <path d="M305 420L374 376 823 370 746 414 614 421Z" fill="#c8deff"/>
    <path d="M321 424L415 387 841 371 738 417Z" fill={hatch} opacity=".68"/>
    <path d={side} fill="#8ebbf9"/>
    <path d="M515 65L589 32 682 188 619 242Z" fill="#b5e9fa"/>
    <path d="M590 33L790 369 777 376 568 43Z" fill={paper}/>
    <path d="M567 44L773 378 735 404 537 55Z" fill="#386acb" opacity=".18"/>
    <path d="M517 66L588 32 603 54 529 84Z" fill="#ffcf61"/>
    <path d="M514 65L586 34 589 41 517 73Z" fill={paper}/>
    <path d="M649 293L749 298 790 368 720 415Z" fill="#4560ce"/>
    <path d="M681 345L754 310 787 368 721 414Z" fill={hatch}/>
    <path d="M710 392L787 365 789 369 721 414Z" fill="#202e80"/>
    <path d="M515 65L568 43 730 297 749 298 790 368 722 415Z" fill={square} opacity=".86"/>
    <path d={front} fill="#dcf6f5"/>
    <path d="M514 69L597 207 412 385 309 415Z" fill="#b2e5f1"/>
    <path d="M310 415L399 365 584 45 588 50 420 371Z" fill="#79becd" opacity=".6"/>
    <path d={front} fill={"url(#"+id+"round)"} opacity=".52"/>
    <path d="M519 84L553 140 379 414 343 414Z" fill={paper}/>
    <path d="M557 149L563 160 404 411 394 414Z" fill="white"/>
    <path d="M608 225L721 414 430 413Z" fill="#a5c9ff"/>
    <path d="M632 266L722 414 467 413Z" fill="#4276d7" opacity=".2"/>
    <path d="M306 416L407 369 697 371 722 415Z" fill="#6788e6"/>
    <path d="M307 416L413 377 639 412Z" fill="#d2d9ff"/>
    <path d="M306 416L411 375 584 415Z" fill={hatch} opacity=".7"/>
    <path d="M455 412L676 383 706 412Z" fill="#3c51b7"/>
    <path d="M340 409L402 389 393 405Z" fill="#ffae53"/>
    <path d="M678 360L727 416 699 407Z" fill={ink}/>
    <path d="M608 225L721 414 430 413Z" fill={square} opacity=".76"/>
    <g stroke={ink} fill="none" strokeWidth="2.1" strokeLinejoin="round">
      <path d={side}/><path d={front} strokeWidth="2.9"/>
      <path d="M306 416L407 369Q604 371 791 369M407 369L589 32" strokeWidth="1.25"/>
      <path d="M516 65L582 175M588 31L661 155M670 349L708 410" strokeWidth="3.6"/>
      <path d="M315 420L720 418M736 411L776 385M599 60L639 125" strokeWidth="1.2"/>
    </g>
    <path d="M681 363L702 399 650 320M420 366L571 366 449 370M513 77L480 135 512 93 543 125Z" fill="white"/>
    <path d="M491 118L456 183M475 164L452 204M532 103L562 151M610 96L652 166" stroke="white" strokeWidth="4.6"/>
    <path d={beam} fill="#ffcf52"/>
    <path d="M558 267L851 273 851 289Z" fill="#42b5ea"/>
    <path d={beam} fill={square} opacity=".72"/>
    <path d="M558 267L851 257 852 279Z" fill={paper}/>
    <path d="M558 267L832 248M562 268L840 288" fill="none" stroke={ink} strokeWidth="1.7"/>
    <path d="M700 242L779 228M735 246L793 239M752 297L795 304" fill="none" stroke="#ee9015" strokeWidth="2.6"/>
    <Exchange id={id} clip="glass" color="red"/>
  </>
}

function Spectrum({ id }: { id: string }) {
  return <>
    {bands.map(band => <g key={band.ink}>
      <path d={band.shape} fill={band.ink}/>
      <path d={band.cut} fill={band.shade}/>
      <path d={band.shape} fill={"url(#"+id+"round)"}/>
    </g>)}
    <path d="M38 133L68 128M12 184L43 181M54 217L81 215M19 257L50 252M65 336L84 333M95 352L213 343"
      fill="none" stroke={ink} strokeWidth="1.7" strokeLinecap="round"/>
    <path d="M103 119L131 115 189 124M25 174L45 172M48 241L95 235M70 318L107 312M146 354L193 353"
      fill="none" stroke="#ec482f" strokeWidth="2.2" strokeLinecap="round"/>
    <path d="M20 299L49 290 38 297ZM76 277L144 266 129 270ZM49 340L67 336 57 340Z" fill="#3746df"/>
    <path d="M111 134C157 128 204 146 257 151M90 174L153 173M154 206L191 208M214 213L283 223M91 249L170 244M65 295L121 287M144 329L236 335"
      fill="none" stroke={paper} strokeWidth="2.2" strokeLinecap="round"/>
    <Exchange id={id} clip="input" color="blue"/>
    <path d="M458 160L338 366 361 349 463 172Z" fill="#fff" opacity=".6"/>
    <path d="M464 155L334 368M423 229L396 275M375 308L346 357" fill="none" stroke={ink} strokeWidth="1.7"/>
    <path d="M413 244L443 192M356 340L385 290" fill="none" stroke="white" strokeWidth="3.6"/>
    <g className="focus-light" opacity="0" fill="none" strokeLinecap="round" strokeWidth="4.4" stroke={paper}>
      {bands.map((band,i) => <path key={band.ink} d={band.spine} pathLength="100" strokeDasharray="6 100"
        strokeDashoffset="6" style={{ animationDelay: -i * .55 + "s" }}/>)}
    </g>
    <g transform="translate(558 267)">
      <g className="focus-flare">
        <path d="M-57-59L-16-21-8-88 4-17 53-43 18-6 101 0 14 10 54 51 5 19-7 87-15 25-65 55-29 12-82 5-27-7Z" fill="#ffa627"/>
        <path d="M-42-45L-8-18 0-91 9-14 40-37 17-5 94 0 13 8 40 37 7 17-3 77-13 14-48 43-19 6-88-1-16-9Z"
          stroke={ink} strokeWidth="2" strokeLinejoin="round" fill={paper}/>
      </g>
    </g>
    <path data-hover="" className="focus-glint" opacity="0" fill={paper} stroke={ink} strokeWidth="1.6"
      d="M558 243L563 262 582 267 563 272 558 291 553 272 534 267 553 262Z"/>
  </>
}

function Sprout({ id }: { id: string }) {
  const matrix = "url(#"+id+"face)"
  return <g className="focus-silicon">
    <g transform={pose} strokeLinejoin="round">
      <path d="M115 63L114 40M114 50L101 39M118 47L128 32" fill="none" stroke={ink} strokeWidth="4.4"/>
      <path d="M114 45Q76 51 72 14Q106 12 114 45Z" fill="#22cbb4" stroke={ink} strokeWidth="1.9"/>
      <path d="M110 43Q86 45 77 23Z" fill="#07878c"/>
      <path d="M116 44Q115 9 160 13Q151 45 116 44Z" fill="#a4dd64" stroke={ink} strokeWidth="1.9"/>
      <path d="M118 42Q145 42 154 18Z" fill="#05a982"/>
      <path d={leaves} fill={matrix}/>
      <path d="M115 46Q106 35 85 25M115 47Q125 33 147 20" fill="none" stroke={ink} strokeWidth="1.3"/>
      <path d={depth} fill="#2846c0" stroke={ink} strokeWidth="2.1"/>
      <path d={depth} fill={matrix}/>
      <path d="M80 60L97 51H177L160 60ZM160 70L177 61H197L180 70ZM180 80L197 71H207L190 80ZM190 100L207 91H217L200 100Z" fill="#80d9ff" stroke={ink} strokeWidth="1.45"/>
      <path d={bodyPath} fill="#4f91ff"/>
      <path d="M40 100H50V80H60V70H80V60H160V70H139V78H85V88H69V112H55V156H40Z" fill="#88e1ff"/>
      <path d="M141 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H50V160H40V148H55V160H76V166H142V151H164V139H181V97H165V83H141Z" fill="#2850ed"/>
      <path d="M164 70H180V80H190V100H200V160H190V170H180V180H160V200H140V180H100V200H80V180H60V170H147V164H170V149H187V105H178V91H164Z" fill="#2537aa"/>
      <path d={bodyPath} fill={matrix}/>
      <path d="M80 60H160V64H85V73H65V82H54V102H45V141H40V100H50V80H60V70H80Z" fill={paper}/>
      <path d="M89 93L119 93M77 98L87 98M53 117V127M69 79V83H77" fill="none" stroke={paper} strokeWidth="2.5" strokeLinecap="round"/>
      <path d={bodyPath} stroke={ink} strokeWidth="2.25" fill="none"/>
      <path d="M200 160L217 151M190 170L207 161M180 180L197 171" stroke={ink} strokeWidth="1.4" fill="none"/>
    </g>
    <Exchange id={id} clip="body" color="red"/>
    <g transform={pose}>
      <path d="M65 140L60 146M71 140L66 146M161 140L156 146M167 140L162 146" fill="none" stroke="#effffc" strokeWidth="2.6" strokeLinecap="round"/>
      <SiliconEyes/>
    </g>
  </g>
}

export function FocusArt() {
  const id = useId()
  return <svg className="silicon-art" viewBox="0 0 1200 480" data-scene="focus" role="img"
    focusable="false" aria-label={sceneSelection("focus").alt}>
    <Screens id={id}/>
    <LooseMarks/>
    <Prism id={id}/>
    <Spectrum id={id}/>
    <Sprout id={id}/>
    <path d="M840 128L861 149M867 110L879 137M1090 79L1071 108M1115 103L1084 122" stroke={ink} strokeLinecap="round" strokeWidth="3.5"/>
  </svg>
}
