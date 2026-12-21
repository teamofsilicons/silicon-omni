import { Dust, Glints, type Artwork } from "./SceneParts"
import { Beam, Flare, Glass, Pulse, spectrum } from "./PrismGlass"

export function Aurora({ id, children }: Artwork) {
  const paint = (name: string) => "url(#" + id + name + ")"
  return <>
    <Glass id={id}/>
    <Dust points={[[170,194,244,285,"#f36a35"],[349,355,262,170,"#5947ef"],[624,219,308,354,"#09afa9"],[1064,225,162,339,"#215cfc"]]}/>
    <g mask={paint("ink")}>
      {spectrum.map((color,i) => {
        const y = 162 + 48*i
        const curve = "M" + (43 + i*6) + " " + y + "C217 " + (i*21 - 60) + " 314 " + (352+i*48) + " 575 " + (216+5*i)
        return <g key={color}>
          <path d={curve + "C297 " + (389+i*44) + " 213 " + (i*21-21) + " " + (43+i*6) + " " + y + "Z"} fill={color}/>
          <path d={curve} stroke={color} strokeWidth="3" fill="none"/>
          <Pulse d={curve} index={i}/>
        </g>
      })}
      <g strokeLinejoin="round">
        <path d="M359 144 531 48 791 86 563 439Z" fill={paint("rim")} fillOpacity=".9"/>
        <path d="M359 144 531 48 791 86 568 169Z" fill={paint("iris")}/>
        <path d="M384 141 530 70 740 92 565 142Z" fill="#f4fffb" opacity=".63"/>
        <path d="M359 144 568 169 563 439Z" fill={paint("ice")} opacity=".63"/>
        <path d="M568 169 791 86 563 439Z" fill={paint("edge")}/>
        <path d="M568 169 760 110 609 283Z" fill="#33e9ed" opacity=".69"/>
        <path d="M563 439 471 219 568 166Z" fill="#b55ae1" opacity=".78"/>
        <path d="M559 407 585 203 644 247Z" fill={paint("iris")} opacity=".76"/>
        <path d="M363 145 533 49 790 86 563 439Z" fill="none" stroke={paint("rim")} strokeWidth="9"/>
        <path d="M366 143 567 168 789 86M567 168 563 432M434 152 535 66 670 131M384 167 560 407 749 124" fill="none" stroke="#dcffff" strokeWidth="4"/>
      </g>
      <path d="M449 274Q539 252 568 229Q742 58 916 246Q756 150 578 243L477 311Z" fill={paint("beam")}/>
      <path d="M451 277 569 229 465 296Z" fill="white" opacity=".75"/>
      <path d="M562 235Q721 97 916 242Q741 127 562 235" fill="white"/>
      <path d="M598 198Q752 50 934 239" fill="none" stroke="#65ddfb" strokeWidth="5" strokeDasharray="30 10 5 14"/>
      <Pulse d="M567 226Q733 98 905 241"/>
    </g>
    <Flare id={id} x={565} y={234} size={.87}/>
    <g transform="translate(802 91) scale(1.55)"><g className="art-float">{children}</g></g>
    <Glints points={[[144,54,11,"#fd575e"],[310,99,16,"#fe8531"],[417,380,11,"#7c49ec"],[845,79,19,"#4676fa"],[813,330,12,"#26c8fb"],[1085,122,17,"#4449fa"]]}/>
  </>
}

export function Relay({ id, children }: Artwork) {
  return <>
    <Glass id={id} wedge/>
    <Dust points={[[167,234,246,249,"#ee4445"],[476,203,271,273,"#e7a01d"],[704,310,292,242,"#6239db"],[1064,231,191,291,"#356afa"]]}/>
    <g mask={"url(#" + id + "ink)"}>
      <use href={"#" + id + "wedge"} transform="translate(246 212) scale(.82)"/>
      <use href={"#" + id + "wedge"} transform="translate(676 262) scale(-.82)"/>
      <Beam id={id} from={244} to={40} y={212}/>
      <Beam id={id} from={676} to={919} y={262}/>
      {spectrum.map((color,i) => {
        const y = 122 + i * 34
        const left = 246 + (y - 66) * .572
        const right = 676 - (408 - y - 66) * .572
        const ray = "M246 212L" + left + " " + y + " " + right + " " + (y+66) + " 676 262"
        return <g key={color}>
          <path d={ray + "L" + (right+14) + " " + (y+93) + " " + (left+14) + " " + (y+27) + "Z"} fill={color} opacity=".92"/>
          <path d={ray} fill="none" stroke={color} strokeWidth="3"/>
          <Pulse d={"M246 212L" + (left+7) + " " + (y+13) + " " + (right+7) + " " + (y+79) + " 676 262"} index={i}/>
        </g>
      })}
      <path d="M246 66 395 327M527 147 676 408" stroke="#e9ffff" strokeWidth="5" fill="none"/>
    </g>
    <Flare id={id} x={246} y={212} size={.78}/><Flare id={id} x={676} y={262} size={.8}/>
    <g transform="translate(840 98) scale(1.41)"><g className="art-float">{children}</g></g>
    <Glints points={[[88,142,14,"#ff8a19"],[438,81,17,"#f9478a"],[427,364,12,"#5449f2"],[781,71,12,"#36c8fd"],[843,317,17,"#1d8bfa"],[1107,136,17,"#245aff"]]}/>
  </>
}

export function Halo({ id, children }: Artwork) {
  const paint = (name: string) => "url(#" + id + name + ")"
  return <>
    <Glass id={id}/>
    <Dust points={[[150,241,204,336,"#ff6431"],[414,215,222,378,"#ffa320"],[794,216,200,394,"#387ffd"],[1052,236,232,360,"#1b77ff"]]}/>
    <g mask={paint("ink")}>
      <g transform="translate(600 240)" fill="none">
        <circle r="201" stroke={paint("iris")} strokeWidth="18" opacity=".72"/>
        <circle r="181" stroke="#5796ff" strokeWidth="4" strokeDasharray="3 16"/>
        <circle r="217" stroke={paint("rim")} strokeWidth="3"/>
        <g className="prism-halo">
          <path d="M-201 0A201 201 0 0 1 0-201M201 0A201 201 0 0 1 0 201" stroke="white" strokeWidth="8"/>
          <circle cy="-201" r="13" fill="#ff982a"/>
          <circle cy="201" r="13" fill="#3c55fc"/>
        </g>
      </g>
      {[false,true].map(cool => <g key={String(cool)} transform={cool ? "translate(1200) scale(-1 1)" : undefined}>
        {spectrum.slice(cool ? 3 : 0, cool ? 6 : 3).map((color, i) => {
          const y = 96 + 144*i
          const x = i === 1 ? 38 : 79
          return <g key={color}>
            <path d={"M" + x + " " + (y-19) + "L301 236V244L" + x + " " + (y+19) + "Z"} fill={color}/>
            <Pulse d={"M" + x + " " + y + "L301 240"} index={i}/>
            <path d={"M" + (x-11) + " " + (y-16) + "v14m0 5v10m-12-8v10"} stroke={color} strokeWidth="8" opacity=".68"/>
          </g>
        })}
        <path d="M212 73 278 115 412 240 278 366 212 407 173 240Z" fill={cool ? paint("edge") : paint("iris")}/>
        <path d="M212 73 278 115V366L212 407Z" fill={cool ? paint("rim") : paint("iris")}/>
        <path d="M212 73 412 240 212 407Z" fill={cool ? paint("ice") : paint("iris")} opacity=".84"/>
        <path d="M212 73 274 226 412 240Z" fill={cool ? "#4460ff" : "#ff135b"} opacity=".88"/>
        <path d="M212 407 274 254 412 240Z" fill={cool ? "#253fcf" : "#ff6b15"} opacity=".88"/>
        <path d="M211 75 277 116 411 240 277 364 211 405 174 240Z" fill="none"
          stroke={cool ? paint("rim") : "#ff9555"} strokeWidth="7" strokeLinejoin="round"/>
        <path d="M212 76 412 240 212 404ZM214 79 285 240 214 403M173 240H410M277 116V364" stroke="white" strokeWidth="4" fill="none"/>
        <Beam id={id} from={286} to={498} y={240}/>
      </g>)}
    </g>
    <Flare id={id} x={286} y={240} size={.72}/><Flare id={id} x={914} y={240} size={.72}/>
    <g transform="translate(423 79) scale(1.47)"><g className="art-float">{children}</g></g>
    <Glints points={[[130,204,12,"#ff8121"],[344,92,20,"#ffb719"],[404,373,10,"#fc4356"],[814,89,12,"#16cce9"],[864,372,19,"#5644e9"],[1096,281,11,"#0aaaea"]]}/>
  </>
}

export function Portal({ id, children }: Artwork) {
  const paint = (name: string) => "url(#" + id + name + ")"
  return <>
    <Glass id={id}/>
    <Dust points={[[190,235,264,315,"#ff7233"],[448,215,220,347,"#fe3357"],[799,218,426,364,"#086aea"],[1057,287,177,253,"#5f58ff"]]}/>
    <g mask={paint("ink")} strokeLinejoin="round">
      <path d="M245 383 521 77 703 33 1024 383 1086 436 364 436Z" fill={paint("ice")} opacity=".36"/>
      <path d="M245 383 521 77 703 33 364 436Z" fill={paint("iris")}/>
      <path d="M521 77 364 436 245 383Z" fill={paint("edge")} opacity=".65"/>
      <path d="M245 383 364 436 1086 436 916 375Z" fill={paint("rim")}/>
      <path d="M521 77 245 383 364 436 703 33Z" stroke={paint("edge")} fill="none" strokeWidth="6"/>
      {spectrum.map((color,i) => {
        const y = 88 + i * 50
        const x = 76 + (i%3)*22
        const vertex = 517 - (y - 78) * .9
        const ray = "M" + x + " " + y + "H" + vertex + "L506 269"
        return <g key={color}>
          <path d={ray + "L" + (vertex-23) + " " + (y+26) + "H" + x + "Z"} fill={color} opacity=".93"/>
          <Pulse d={ray} index={i}/>
        </g>
      })}
      <path d="M521 77 245 383M343 427 675 42M307 406 607 56" stroke="#fff" strokeWidth="4" fill="none" opacity=".76"/>
      <path d="M412 375 701 67 993 375Z" fill="white" opacity=".79"/>
      <path d="M364 436 703 33 1086 436ZM470 386H966L705 97Z" fillRule="evenodd" fill={paint("rim")} stroke={paint("edge")} strokeWidth="8"/>
      <path d="M704 34 705 97 470 386 364 436Z" fill={paint("ice")}/>
      <path d="M705 97 704 34 1086 436 966 386Z" fill={paint("edge")}/>
      <path d="M704 34 844 257 1086 436Z" fill={paint("iris")}/>
      <path d="M713 59 880 260 788 182Z" fill="white"/>
      <path d="M364 436 470 386H966L1086 436Z" fill={paint("iris")}/>
      <path d="M370 431 703 39 1075 431ZM470 386H966L705 97ZM412 411 705 68 1023 412Z"
        fill="none" stroke="#f8ffff" strokeWidth="5"/>
      <path d="M369 438H1080M472 385 705 97 964 385" fill="none" stroke="#3734da" strokeWidth="6"/>
      <Beam id={id} from={505} to={695} y={269}/>
      <ellipse cx="710" cy="389" rx="158" ry="12" fill={paint("shine")}/>
    </g>
    <Flare id={id} x={506} y={269} size={.76}/>
    <g transform="translate(565 143) scale(1.19)"><g className="art-float">{children}</g></g>
    <Glints points={[[411,47,19,"#ff9025"],[583,304,10,"#28cdec"],[847,338,13,"#4276ff"],[936,146,16,"#694bfc"],[1072,301,11,"#1565fd"]]}/>
  </>
}
