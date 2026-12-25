// Twenty directions for the homepage below the hero. Each lives in (versions)/<id>.
export const versions = [
  { id: "standard", name: "Product site", idea: "Left-aligned features, a plugin table, two audiences and a full footer." },
  { id: "mosaic", name: "Mosaic", idea: "One wall of unequal tiles, each a small working demo." },
  { id: "handbook", name: "Handbook", idea: "A contents list stays beside you while the chapters scroll." },
  { id: "workbench", name: "Workbench", idea: "The whole site happens inside one app window with tabs." },
  { id: "day", name: "One day", idea: "Follow a single agent from morning to midnight." },
  { id: "metro", name: "Transit map", idea: "Colored lines run down the page and every stop is a section." },
  { id: "broadsheet", name: "Broadsheet", idea: "A newspaper front page with columns, captions and classifieds." },
  { id: "terminal", name: "Terminal", idea: "Dark, monospaced and explored one command at a time." },
  { id: "specsheet", name: "Spec sheet", idea: "One dense, sortable reference with nothing decorative." },
  { id: "score", name: "Score", idea: "A score scrolls sideways, with each model as an instrument." },
  { id: "index", name: "Index", idea: "The whole site fits on one screen as lines that open." },
  { id: "paths", name: "Four paths", idea: "Say what you are building and the page rearranges around it." },
  { id: "patchbay", name: "Patch bay", idea: "Plug agents into accounts with cables and see what happens." },
  { id: "layers", name: "Layers", idea: "Cut Omni open and read it from your app down to the model." },
  { id: "departures", name: "Departures", idea: "A split-flap board where every row is a way in." },
  { id: "planner", name: "Planner", idea: "Pick what you already pay for and get your setup." },
  { id: "transcript", name: "Transcript", idea: "An example working session, with notes in the margin." },
  { id: "aviary", name: "Aviary", idea: "A naturalist’s field guide to the harnesses." },
  { id: "poster", name: "Posters", idea: "Full color blocks and type big enough to read across a room." },
  { id: "garden", name: "Garden walk", idea: "One continuous landscape that you walk through." },
] as const
export type VersionId = typeof versions[number]["id"]
export const versionPath = (id: string) => "/preview/sites/" + id
