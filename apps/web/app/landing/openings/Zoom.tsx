"use client"

import { useMemo } from "react"
import type { ReadingStyle } from "../readings"
import { initial, storyFor } from "../readings/stories"
import { useLength } from "../readings/useLength"
import { Dial, Ruler } from "../readings/Controls"
import { Words } from "../readings/Words"
import { Ask } from "../readings/Ask"
import { Current } from "../readings/Current"
import "./zoom.css"

export function Zoom({ style = "lens" }: { style?: ReadingStyle }) {
  const story = useMemo(() => storyFor(style), [style])
  const length = useLength(initial[style], story.counts)
  const controls = { counts: story.counts, value: length.value, change: length.change }
  return <div className="zoom-story" data-reading-style={style} data-level={length.value} data-length={story.counts[length.value]}>
    {style === "current" && <Current level={length.value} />}
    {style === "dial" && <Dial {...controls} />}
    <Words ink={style === "dial"} story={story} length={length} />
    {style !== "dial" && <Ruler {...controls} />}
    {style === "ask" && <Ask />}
  </div>
}
