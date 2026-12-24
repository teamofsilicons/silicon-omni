"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { CopyCommand } from "../components/CopyCommand"
import type { DocSection } from "./content"

function inlineCode(text = "") {
  return text.split("`").map((part, i) => i % 2 ? <code key={i}>{part}</code> : part)
}

export function DocsView({ sections }: { sections: DocSection[] }) {
  const [activeId, setActiveId] = useState(sections[0]?.id ?? "")

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setActiveId(entry.target.id)
          }
        }
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: 0.01 }
    )

    for (const sec of sections) {
      const el = document.getElementById(sec.id)
      if (el) observer.observe(el)
    }

    return () => observer.disconnect()
  }, [sections])

  return (
    <div className="docs-shell">
      <aside className="docs-toc" aria-label="Documentation sections">
        <div className="docs-toc-label">Docs</div>
        {sections.map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            aria-current={activeId === sec.id ? "location" : undefined}
          >
            <span>
              {sec.number}
            </span>
            {sec.title}
          </a>
        ))}
      </aside>

      <article className="docs-article">
        <header className="section-header">
          <div className="eyebrow">Silicon Omni · v2.3.1</div>
          <h1>Set up and use Omni.</h1>
          <p>Choose a plugin, connect your accounts and route work between models. Start with the <Link href="/#get-started">setup guide</Link> or follow a <Link href="/power-users">power user example</Link>.</p>
        </header>

        {sections.map((sec) => (
          <section className="docs-sec" id={sec.id} key={sec.id}>
            <div className="eyebrow">
              {sec.number} / {sec.id === "remote-auth" ? "Remote login" : sec.id.replaceAll("-", " ")}
            </div>
            <h2>{sec.title}</h2>
            <p>{inlineCode(sec.summary)}</p>
            {sec.id === "remote-auth" && <Link href="/power-users#remote-login">Walk through remote login →</Link>}

            {sec.blocks.map((block, idx) => {
              if (block.type === "p") {
                return <p key={idx}>{inlineCode(block.text)}</p>
              }
              if (block.type === "code") {
                return (
                  <CopyCommand
                    key={idx}
                    label={block.label ?? "Example"}
                    text={block.text ?? ""}
                  />
                )
              }
              if (block.type === "callout") {
                return (
                  <div
                    key={idx}
                    className={`callout${block.tone === "blue" ? " callout-blue" : ""}`}
                  >
                    {inlineCode(block.text)}
                  </div>
                )
              }
              if (block.type === "list") {
                return (
                  <ul key={idx}>
                    {(block.items ?? []).map((item, i) => (
                      <li key={i}>{inlineCode(item)}</li>
                    ))}
                  </ul>
                )
              }
              if (block.type === "table") {
                return (
                  <div className="docs-table-wrap" role="region" aria-label={sec.title} tabIndex={0} key={idx}>
                    <table className={sec.id === "remote-auth" ? "docs-table providers-table" : "docs-table"}>
                      <thead>
                        <tr>
                          {(block.headers ?? []).map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(block.rows ?? []).map((row, ri) => (
                          <tr key={ri}>
                            {row.map((cell, ci) => (
                              <td
                                key={ci}
                                className={ci === 0 || ci === 1 ? "mono" : undefined}
                                style={ci === 0 ? { color: "var(--ink)", fontWeight: 500 } : undefined}
                              >
                                {inlineCode(cell)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              }
              return null
            })}
          </section>
        ))}
      </article>
    </div>
  )
}
