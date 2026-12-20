export const illustrationGallery = "/preview/illustrations"

const flight = [
  { id: "flying-fish", name: "Skim", title: "The Flying Fish", action: "Open the fins",
    alt: "A flying fish glides on two spotted fins that shade from scarlet to deep blue." },
  { id: "silk-panther", name: "Silk", title: "The Silk Leopard", action: "Trace the weave",
    alt: "A leaping leopard wears woven diamonds that become blue rosettes. Three silk threads trail from its tail." },
  { id: "leafy-dragon", name: "Frond", title: "The Leafy Seadragon", action: "Follow the fronds",
    alt: "A leafy seadragon swims to the right, its fronds turning from red to gold, green and cobalt." },
  { id: "glasswing", name: "Prism", title: "The Glass Dragonfly", action: "Catch the light",
    alt: "Four translucent wings catch patches of orange, emerald and sapphire light above a dragonfly’s red tail." },
  { id: "mosaic-turtle", name: "Mosaic", title: "The Mosaic Turtle", action: "Light the tiles",
    alt: "A sea turtle glides with its flippers spread. Each tile of its shell holds a different pattern." },
  { id: "sugar-glider", name: "Canopy", title: "The Canopy Leap", action: "Cross the gap",
    alt: "A flying squirrel spreads its golden and blue flanks between a maple leaf and a sprig of acorns." },
  { id: "silk-betta", name: "Veil", title: "The Veiltail", action: "Follow the folds",
    alt: "A sapphire betta trails sweeping folds of pink and orange fins like silk in a current." },
  { id: "quetzal", name: "Plume", title: "The Quetzal", action: "Trace the feathers",
    alt: "Three red and gold embroidered ribbons merge into the green tail feathers of a soaring quetzal." },
  { id: "nautilus", name: "Spiral", title: "The Nautilus", action: "Trace the spiral",
    alt: "A nautilus unfurls fine blue tentacles from a spiral of brightly colored shell chambers." },
  { id: "star-whale", name: "Atlas", title: "The Star Whale", action: "Join the stars",
    alt: "Gold constellations sparkle along a blue humpback whale with a tail of flowing coral threads." },
] as const

export const silkBraid = {
  id: "silk-swifts", name: "Braid", title: "The Silk Braid", action: "Tie the threads",
  alt: "Two swallows in flight pull red and blue strands into the same golden braid.",
} as const

const motion = [
  { id: "pilot-fish", name: "Fish", title: "The Pilot Fish", action: "Follow the school",
    alt: "A diver in a copper helmet reaches out to a blue fish swimming between two smaller gold and coral fish." },
  silkBraid,
  { id: "wingbeat", name: "Morpho", title: "Borrowed Blue", action: "Borrow a color",
    alt: "A chameleon reaches for a blue morpho butterfly, its crest already turning turquoise." },
  { id: "jelly-bells", name: "Bells", title: "Jellyfish Kites", action: "Ride the current",
    alt: "Three jellyfish in gold, coral and blue tow one tiny aquanaut through the water." },
  { id: "flying-loom", name: "Manta", title: "The Flying Loom", action: "Follow the silk",
    alt: "Colored threads from a wooden loom wind together into the tail of a woven manta ray." },
  { id: "cuttlefish", name: "Ripple", title: "The Cuttlefish", action: "Change the pattern",
    alt: "A cuttlefish changes its stripes as it passes between red coral and a blue sea fan." },
  { id: "lens-diver", name: "Pearls", title: "The Pearl Diver", action: "Pick a pearl",
    alt: "A blue octopus offers a diver three pearls, one red, one gold and one turquoise." },
  { id: "bower", name: "Nest", title: "The Weaverbird", action: "Build the nest",
    alt: "A golden weaverbird carries strands of silk to a hanging nest woven in brilliant blue." },
  { id: "flying-dragon", name: "Glider", title: "The Flying Dragon", action: "Glide across",
    alt: "A gliding lizard opens its colorful ribbed membranes between orange leaves and blue leaves." },
  { id: "encounter", name: "Gem", title: "The Exchange", action: "Pass the gem",
    alt: "An orange chameleon and a deep blue diver touch opposite points of a faceted gem." },
] as const

const originals = [
  { id: "hermit-crab", name: "Crab", title: "The Hermit Crab", action: "Choose a shell",
    alt: "A hermit crab in a sunset-orange spiral shell reaches for one of two blue shells." },
  { id: "mechanical-heart", name: "Heart", title: "The Mechanical Heart", action: "Change the clockwork",
    alt: "A fox with gears in its chest inspects three colorful clockwork hearts." },
  { id: "grafted-tree", name: "Citrus", title: "The Grafted Tree", action: "Grow three fruits",
    alt: "Oranges, lemons and limes grow from the same gnarled citrus tree." },
  { id: "chameleon", name: "Lizard", title: "The Chameleon", action: "Change colors",
    alt: "A chameleon shifts from coral through green to blue along a branch." },
  { id: "firefly-lantern", name: "Lantern", title: "The Firefly Lantern", action: "Keep the light on",
    alt: "A red firefly and a blue one hover beside a glowing firefly in an open brass lantern." },
  { id: "microscope", name: "Lens", title: "The Microscope", action: "Switch lenses",
    alt: "A brass microscope pivots three brightly colored lenses over a single snow crystal." },
  { id: "weaver", name: "Loom", title: "The Weaver", action: "Weave one pattern",
    alt: "Red, gold and blue threads run from three spools through a loom into one patterned textile." },
  { id: "chessboard", name: "Knight", title: "The Chessboard", action: "Pass the move",
    alt: "Three hands reach for the same ivory knight on a chessboard." },
  { id: "mechanical-diver", name: "Diver", title: "The Mechanical Diver", action: "Switch tanks",
    alt: "A tiny brass diver swims with a hose connected through one valve to three colorful tanks." },
  { id: "shared-shadow", name: "Shadow", title: "The Shared Shadow", action: "Cast one silhouette",
    alt: "A paper crane, a golden knot and a cluster of crystals cast a single shadow shaped like a running fox." },
] as const

export const printSets = [
  { anchor: "top", title: "In flight", prints: flight },
  { anchor: "motion", title: "The second ten", prints: motion },
  { anchor: "originals", title: "The original ten", prints: originals },
] as const
export const allPrints = [...flight, ...motion, ...originals]
export type Illustration = typeof allPrints[number]["id"]
export const printSetFor = (id: string) => printSets.find(set => set.prints.some(art => art.id === id))
export const isIllustration = (id: string): id is Illustration => Boolean(printSetFor(id))
export const imagePath = (id: Illustration) => "/illustrations/" + id + ".webp"
