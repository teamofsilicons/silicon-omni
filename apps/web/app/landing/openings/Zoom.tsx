"use client"

import { Fragment, useMemo } from "react"
import type { ReadingStyle } from "../readings"
import { initial, storyFor } from "../readings/stories"
import { useLength } from "../readings/useLength"
import { Dial, Ruler } from "../readings/Controls"
import { PictureWord } from "../readings/Pictures"
import { Ask } from "../readings/Ask"
import { Current } from "../readings/Current"
import "./zoom.css"

export function Zoom({ style = "lens" }: { style?: ReadingStyle }) {
  const { counts, sentences, lead } = useMemo(() => storyFor(style), [style])
  const { value, change, paper, fading } = useLength(initial[style], counts)
  const controls = { counts, value, change }
  const end = value + lead
  return <div className="zoom-story" data-reading-style={style} data-level={value} data-length={counts[value]}>
    {style === "current" && <Current level={value} />}
    {style === "dial" && <Dial {...controls} />}
    <div className="zoom-paper">
      <div className="zoom-words" ref={paper}>
        <p>{sentences.slice(0, end).map(({ words }, line) =>
          <Fragment key={line}>{line > 0 && " "}
            <span className={"zoom-sentence" + (line < lead ? " zoom-lead" : "")}>
              {words.map(({ token, blue, picture, label, punctuation }, i) => <Fragment key={i}>
                {i > 0 && " "}<span className={"zoom-word" + (blue ? " accent" : "")}>
                  {picture ? <><PictureWord word={label} picture={picture} />{punctuation}</> : token}
                </span>
              </Fragment>)}
            </span>
          </Fragment>)}</p>
        <noscript>{sentences.slice(end).map(s => s.text).join(" ")}</noscript>
      </div>
      <div className="zoom-fade" aria-hidden inert ref={fading} />
    </div>
    {style !== "dial" && <Ruler {...controls} />}
    {style === "ask" && <Ask />}
  </div>
}
