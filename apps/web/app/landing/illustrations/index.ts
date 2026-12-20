export const illustrationGallery = "/preview/illustrations"

export const illustrations = [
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

export type Illustration = typeof illustrations[number]["id"]
export const isIllustration = (id: string): id is Illustration => illustrations.some(art => art.id === id)
export const imagePath = (id: Illustration) => "/illustrations/" + id + ".webp"
