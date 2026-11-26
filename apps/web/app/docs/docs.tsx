"use client"

import { useEffect, useState } from "react"
import { CopyCommand } from "../components/CopyCommand"
import type { DocSection } from "./content"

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
        <div className="docs-toc-label">Documentation · v2</div>
        {sections.map((sec) => (
          <a
            key={sec.id}
            href={`#${sec.id}`}
            data-active={activeId === sec.id ? "true" : "false"}
          >
            <span className="pixel" style={{ marginRight: "0.45rem", fontSize: "0.68rem", opacity: 0.6 }}>
              {sec.number}
            </span>
            {sec.title}
          </a>
        ))}
      </aside>

      <article className="docs-article">
        <header style={{ display: "flex", flexDirection: "column", gap: "0.85rem", paddingBottom: "1.5rem", borderBottom: "var(--hair) solid var(--line-2)" }}>
          <div className="eyebrow">Silicon Omni Documentation</div>
          <h1>Predictable model routing, pure ACP orchestration, and full local control.</h1>
          <p style={{ maxWidth: "44rem", color: "var(--ink-62)" }}>
            Everything you need to connect applications to Silicon Omni using canonical 4-key + fast
            addressing, automatic plan-tier ranking, work categories with 3-way upstream sync, and
            capture-preserving replacement rules.
          </p>
        </header>

        {sections.map((sec) => (
          <section className="docs-sec" id={sec.id} key={sec.id}>
            <div className="eyebrow">
              {sec.number} · {sec.id}
            </div>
            <h2>{sec.title}</h2>
            <p style={{ color: "var(--ink-62)" }}>{sec.summary}</p>

            {sec.blocks.map((block, idx) => {
              if (block.type === "p") {
                return <p key={idx}>{block.text}</p>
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
                    {block.text}
                  </div>
                )
              }
              if (block.type === "list") {
                return (
                  <ul key={idx}>
                    {(block.items ?? []).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                )
              }
              if (block.type === "table") {
                return (
                  <div className="docs-table-wrap" key={idx}>
                    <table className="docs-table">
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
                                {cell}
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
