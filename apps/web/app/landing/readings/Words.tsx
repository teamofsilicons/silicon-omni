"use client"

import { Fragment, useState, type ReactNode } from "react"
import type { storyFor } from "./stories"
import type { useLength } from "./useLength"
import { PictureWord } from "./Pictures"

type Story = ReturnType<typeof storyFor>

// The same button stays focused in both versions. The example is the same
// length, so trying it never changes the dial or resets a reader's place.
function Sentence({ sentence, lead }: { sentence: Story["sentences"][number]; lead: boolean }) {
  const [active, set] = useState(false)
  return <span className={"zoom-sentence" + (lead ? " zoom-lead" : "")} data-example={active || undefined}
    aria-live={sentence.example ? "polite" : undefined} aria-atomic={sentence.example ? true : undefined}>
    {sentence.words.map(({ token, blue, picture, alternate }, i) => {
      const word = active && alternate ? alternate : token
      return <Fragment key={i}>{i > 0 && " "}<span className={"zoom-word" + (blue ? " accent" : "")}>
        {picture ? <PictureWord word={word} picture={picture} active={active} toggle={() => set(!active)} /> : word}
      </span></Fragment>
    })}
  </span>
}

export function Words({ story, length, children }: {
  story: Story; length: ReturnType<typeof useLength>; children?: ReactNode
}) {
  const { sentences, lead } = story
  const end = length.value + lead
  return <div className="zoom-paper">
    <div className="zoom-words" ref={length.paper}>
      <p>{sentences.slice(0, end).map((sentence, line) =>
        <Fragment key={line}>{line > 0 && " "}<Sentence sentence={sentence} lead={line < lead} /></Fragment>)}</p>
      <noscript>{sentences.slice(end).map(s => s.text).join(" ")}</noscript>
    </div>
    <div className="zoom-fade" aria-hidden inert ref={length.fading} />
    {children}
  </div>
}
