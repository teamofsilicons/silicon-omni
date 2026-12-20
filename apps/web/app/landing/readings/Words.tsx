"use client"

import { Fragment, type ReactNode } from "react"
import type { storyFor } from "./stories"
import type { useLength } from "./useLength"
import { PictureWord } from "./Pictures"

type Story = ReturnType<typeof storyFor>

function Sentence({ sentence, lead, ink }: { sentence: Story["sentences"][number]; lead: boolean; ink: boolean }) {
  return <span className={"zoom-sentence" + (lead ? " zoom-lead" : "")}>
    {sentence.words.map(({ token, blue, picture }, i) =>
      <Fragment key={i}>{i > 0 && " "}<span data-ink={ink && !lead ? "" : undefined} className={"zoom-word" + (blue ? " accent" : "")}>
        {picture ? <PictureWord word={token} picture={picture} /> : token}
      </span></Fragment>)}
  </span>
}

export function Words({ story, length, ink = false, children }: {
  story: Story; length: ReturnType<typeof useLength>; ink?: boolean; children?: ReactNode
}) {
  const { sentences, lead } = story
  const end = length.value + lead
  return <div className="zoom-paper">
    <div className="zoom-words" ref={length.paper}>
      <p>{sentences.slice(0, end).map((sentence, line) =>
        <Fragment key={line}>{line > 0 && " "}<Sentence sentence={sentence} lead={line < lead} ink={ink} /></Fragment>)}</p>
      <noscript>{sentences.slice(end).map(s => s.text).join(" ")}</noscript>
    </div>
    <div className="zoom-fade" aria-hidden inert ref={length.fading} />
    {children}
  </div>
}
