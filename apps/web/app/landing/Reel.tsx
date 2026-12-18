"use client"

import { Avatar } from "@teamofsilicons/silicon-ui/avatar"

// The accessible native controls are in the conversation. Activate one without
// scrolling the illustration off screen when its matching portrait is tapped.
export function Reel({ agent, name }: { agent: string; name: string }) {
  return <label className={"reel " + agent} htmlFor={"turn-" + agent} aria-hidden="true"
    onClick={(event) => {
      const radio = event.currentTarget.control
      if (radio) {
        event.preventDefault()
        radio.click()
      }
    }}>
    <Avatar name={name} src={"/landing/" + agent + ".svg"} size="lg" className="portrait" />
    <span className="agent-name">{name}</span>
  </label>
}
