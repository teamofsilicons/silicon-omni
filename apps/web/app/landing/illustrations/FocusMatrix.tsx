// The openings expose the original ink. Accounts uses a five-unit pitch, with
// round marks on the left and square ones on the right.
const cell = {
  round: "M.12 2.5a2.38 2.38 0 1 0 4.76 0a2.38 2.38 0 1 0-4.76 0",
  square: "M.15.15h4.7v4.7H.15Z",
}

// A repeat of 25 by 19 cells. Leave the dots alone, lighten +, deepen #,
// and overprint o with the color of the plate.
const plate = [
  "......+.........#......o+",
  "#....o......#.....+......",
  ".+.#....o....#......#....",
  ".......+...+......o...o..",
  ".o#.......#....+....+....",
  "...o........o.#...#......",
  "....+#..........o...+.#..",
  "....+.#..+.o............o",
  ".+o..........+#......+...",
  ".#........o....o#+.....#.",
  ".....o.#+..+.......o.....",
  "+........o...............",
  "...+.......#...+...#...+.",
  "...o#........+......#....",
  "o....+.+o.....o..#.o.+...",
  "..#......#......+.....+.#",
  "....o.o..+.....#....o#...",
  "..+....#..o.............+",
  "............+.....#....o.",
]

// Each tone is a single path. The stroke cap sets the shape of its marks.
function marks(tone: string) {
  let path = ""
  plate.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === tone) path += "M" + x + " " + y + "h.01"
    }
  })
  return path
}

const shadow = marks("#"), highlight = marks("+"), tint = marks("o")
const shapes = ["round", "square"] as const

export function FocusMatrix({ id }: { id: string }) {
  return <>
    {shapes.map(shape =>
      <pattern key={shape} id={id+shape+"-cell"} width="5" height="5" patternUnits="userSpaceOnUse">
        <path d={"M0 0H5V5H0Z"+cell[shape]} fillRule="evenodd" fill="#fffef7" opacity=".56"/>
      </pattern>
    )}
    {shapes.map(shape =>
      <pattern key={shape} id={id+shape} width="125" height="95" patternUnits="userSpaceOnUse">
        <rect width="125" height="95" fill={"url(#"+id+shape+"-cell)"}/>
        <g transform="translate(2.5 2.5) scale(5)" strokeLinecap={shape} strokeWidth=".95" fill="none">
          <path d={shadow} stroke={shape === "round" ? "#410e42" : "#0c207a"} opacity=".46"/>
          <path d={highlight} stroke="#fffbe1" opacity=".39"/>
          <path d={tint} stroke={shape === "round" ? "#960c32" : "#0035b3"} opacity=".26"/>
        </g>
        {/* Use outlines so the microtype also prints in the standalone SVG. */}
        <g fill="none" strokeWidth=".74" strokeLinecap="round" strokeLinejoin="round">
          <path stroke="#fffef2" opacity=".9" d="M16 25.5l3 4m0-4-3 4M27 68l1-2v4m-1 0h2M42 10.5q-1.4 0-1.4 2t1.4 2 1.4-2-1.4-2m-1 3 2-2M67 41l-1 4m3-4-1 4m-2-3h4m-4 2h3M94 72l-3 3M106 16l3 2-3 1.5"/>
          <path stroke="#142858" opacity=".72" d="M6 41h3m-3 2h3M46 80l3 4m0-4-3 4M76 21h3m-1.5-1.5v3M97 51q-1.3 0-1.3 2t1.3 2 1.3-2-1.3-2"/>
        </g>
      </pattern>
    )}
    {/* The character has its own local coordinates at 1.72×. */}
    <pattern id={id+"face"} href={"#"+id+"square"} patternTransform="scale(.6)"/>
  </>
}

export function LooseMarks() {
  return <g fill="none" strokeLinecap="round">
    <g strokeWidth="3.5" opacity=".69">
      <path stroke="#e13249" d="M62 112h.01M82 98h.01M147 107h.01M242 127h.01M317 142h.01M412 138h.01M52 157h.01"/>
      <path stroke="#ff9627" d="M24 168h.01M38 204h.01M77 227h.01M91 189h.01M527 44h.01M558 33h.01M584 16h.01M763 219h.01"/>
      <path stroke="#00b499" d="M61 234h.01M31 253h.01M83 271h.01M446 145h.01M492 73h.01M907 61h.01M949 96h.01"/>
      <path stroke="#4b53ce" d="M86 362h.01M107 374h.01M172 355h.01M268 372h.01M302 363h.01M295 404h.01M347 436h.01M714 431h.01"/>
    </g>
    <g strokeLinecap="square" strokeWidth="3.3" opacity=".6">
      <path stroke="#213cc6" d="M24 321h.01M47 279h.01M634 83h.01M681 132h.01M665 153h.01M752 326h.01M800 352h.01M852 191h.01M891 404h.01M1063 425h.01M1116 357h.01M1164 218h.01M1149 199h.01"/>
      <path stroke="#00bbea" d="M494 55h.01M467 102h.01M625 52h.01M683 151h.01M730 197h.01M782 314h.01M818 218h.01M930 51h.01M1022 64h.01M1097 169h.01M1152 307h.01M1136 352h.01M841 385h.01"/>
    </g>
    <path d="M49 143l3-5m140 222 4 5m0-5-4 5M333 121l-2 6m5-6-2 6m-4-4h7m-7 2h6M620 24l1-1v6m-2 0h4M695 172l4 3-4 2M852 364h5m-5 3h5M1048 90l3 5m0-5-3 5M1146 330q-2 0-2 3t2 3 2-3-2-3m-2 5 4-4"
      stroke="#233883" strokeWidth="1.1" opacity=".48"/>
  </g>
}
