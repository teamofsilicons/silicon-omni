// Small dot prints, one character per mark.
const art = {
  agents: [
    "......tt...tt.....", ".....tTTt.tTTt....", "......tTTTTTt.....", ".........T........", "......ccccbb......", "....ccccbbbbbb....", "...cccbbbbbbbbB...",
    "..cccbbbbbbbbbBB..", "..ccbbnnbbbnnbBB..", "..cbbbnnbbbnnbBB..", "..cbbbnnbbbnnbBB..", "..bbbbbbbbbbbBBB..", "...bbbbbbbbbbBB...", "....bbbbbbbBBB....", "......BBBBBB......",
  ],
  app: [
    "oooooooooooooooooo", "orrryyytttoooooooo", "orrryyytttoooooooo", "oooooooooooooooooo", "o................o", "o.nnnnnnn........o", "o................o", "o.aaaaaaaaaaa....o",
    "o................o", "o.aaaaaaa........o", "o................o", "o.........ooooo..o", "o.........ooooo..o", "o................o", "oooooooooooooooooo",
  ],
  team: [
    "........tt........", ".......bbbb.......", "......bnbbnb......", "......bbbbbb......", ".......BBBB.......", "..................", "...tt........tt...", "..rrrr......yyyy..",
    ".rnrrnr....ynyyny.", ".rrrrrr....yyyyyy.", "..RRRR......YYYY..", "..................", "nnnnnnnnnnnnnnnnnn", "nnnnnnnnnnnnnnnnnn",
  ],
  harness: [
    "......nn...nn.....", "......nn...nn.....", "......nn...nn.....", "....TTTTTTTTTTT...", "....TttttttttTT...", "....TttttttttTT...", "....TttttttttTT...",
    ".....TtttttttT....", "......TTTTTTT.....", "........ooo.......", "........ooo.......", "........oo........", ".......ooo........", "......ooo.........", "....oooo..........", "oooooo............",
  ],
}
const inks: Record<string, string> = {
  t: "#3ec39a", T: "#07755f", c: "#76d4f0", b: "#1f6fe0", B: "#14245f", n: "#0d153c", o: "#ff8a45", r: "#f15347", R: "#b52a2f", y: "#ffd23f", Y: "#e09a12", a: "#ffc9a0",
}

export function Bits({ of }: { of: keyof typeof art }) {
  const marks = new Map<string, string>()
  art[of].forEach((row, y) => [...row].forEach((c, x) => { if (c !== ".") marks.set(c, (marks.get(c) ?? "") + `M${x} ${y}h.01`) }))
  return <svg className="bits" viewBox="-1 -1 20 18" aria-hidden="true" fill="none" strokeWidth=".86">
    {[...marks].map(([c, d]) => <path key={c} d={d} stroke={inks[c]} strokeLinecap={"nBTRY".includes(c) ? "square" : "round"} />)}
  </svg>
}
