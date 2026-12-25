import { Fragment } from "react"
import { Chip } from "@teamofsilicons/silicon-ui/chip"
import { UPSTREAM_CATEGORIES } from "@/lib/omni-data"

const logos: Record<string, string> = { claude: "claude", gpt: "chatgpt", gemini: "gemini" }
const shown = ["code", "design", "research", "writing"]
const work = UPSTREAM_CATEGORIES.filter(({ id }) => shown.includes(id))

function Model({ address }: { address: string }) {
  const [family, name] = address.split("/")
  return <span className="work-model">
    {name[0].toUpperCase() + name.slice(1)}
    {logos[family] && <img src={"/landing/" + logos[family] + ".svg"} data-family={family} alt="" width="40" height="40" draggable={false} />}
  </span>
}

// Reads from the published lists, so the sentence changes when they do.
export function Work() {
  return <fieldset className="work">
    <legend>What kind of work is it?</legend>
    {work.map(({ id, label, models }, i) => <Fragment key={id}>
      <input type="radio" name="work" id={"work-" + id} defaultChecked={i === 0} />
      <label htmlFor={"work-" + id}><Chip size={32} variant="ring">{label}</Chip></label>
      <p>
        For <span className="accent">{label.toLowerCase()}</span>, Omni tries <Model address={models[0]} /> first,
        then <Model address={models[1]} /> and then <Model address={models[2]} />.
      </p>
    </Fragment>)}
  </fieldset>
}
