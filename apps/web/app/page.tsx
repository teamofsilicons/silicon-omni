import { ArrowRight, BookOpen, SlidersHorizontal } from "@phosphor-icons/react/dist/ssr"
import Link from "next/link"
import {
  DEFAULT_TIER_ORDER,
  PLUGINS_REGISTRY,
  TIER_META,
  UPSTREAM_CATEGORIES,
} from "@/lib/omni-data"
import { CopyCommand } from "./components/CopyCommand"
import { RoutePlayground } from "./components/RoutePlayground"
import { Dither } from "./dither"

const SDK_SNIPPET = `import { OmniClient } from "@teamofsilicons/omni-acp"

const omni = await OmniClient.connectSocket() // ~/.omni/omni.sock

// 1. Canonical 4-key + fast query with ordered fallback list
const { sessionId } = await omni.createSession({
  cwd: process.cwd(),
  models: [
    "claude/opus/>4.5/high/fast",
    "claude/sonnet/latest/high",
    "gemini/neon/4/high",
    "gpt/astra/latest/max",
  ],
})

// 2. Or target a maintained work category directly
const design = await omni.createSession({
  cwd: process.cwd(),
  model: "design",
})`

const FALLBACK_SNIPPET = `// If claude/opus fails mid-session, Omni re-runs the list from index 0:
//   1. Checks whether another healthy claude/opus account recovered
//   2. Skips the specific account that already failed in this turn
//   3. Falls cleanly to claude/sonnet -> gemini/neon -> gpt/astra
//   4. Returns an explicit error if nothing in your list can run`

const REPLACEMENT_SNIPPET = `# CLI or Dashboard -> Routing -> Replacement Rules
omni route replace add "claude/opus/>4.5/x/y" "gemini/neon/4/x/y"

# Incoming call:  claude/opus/5.5/high/fast
# Rewritten to:   gemini/neon/4/high/fast   (x=high, y=fast preserved)`

export default function HomePage() {
  return (
    <>
      {/* ---------------------------------------------------------------- HERO */}
      <section className="hero">
        <Dither shape="radial" cells={190} weight={0.55} />
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="eyebrow">
              <span>Silicon Omni · Pure ACP Multi-Harness Engine</span>
            </div>
            <h1>One predictable address for every model you already pay for.</h1>
            <p className="hero-lead">
              Address models by <strong>family, name, version, effort</strong>, and a{" "}
              <strong>fast toggle</strong> across Claude Code, Codex, Antigravity, OpenCode, Pi,
              OpenRouter, and local weights. Omni automatically ranks your subscriptions{" "}
              (<code>20x &gt; 10x &gt; team &gt; 1x &gt; local &gt; api</code>), round-robins
              equal tiers per new session, and keeps one persistent session across every vendor.
            </p>

            <div className="hero-actions">
              <Link className="btn btn-primary" href="/docs">
                <BookOpen size={16} />
                <span>Read the docs</span>
              </Link>
              <Link className="btn" href="/routing">
                <SlidersHorizontal size={16} />
                <span>Open Routing Workbench</span>
              </Link>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", marginTop: "0.35rem" }}>
              <CopyCommand text="curl -fsSL https://raw.githubusercontent.com/teamofsilicons/silicon-omni/main/scripts/install.sh | bash" />
              <CopyCommand text="omni search" />
              <CopyCommand text="omni add codex" />
              <CopyCommand text="omni daemon" />
            </div>
          </div>

          <RoutePlayground mode="compact" initialQuery="claude/opus/>4.5/high/fast" />
        </div>
      </section>

      <div className="wrap">
        <div className="ramp-rule" />

        {/* --------------------------------------- 01. 4-KEY + FAST ADDRESSING */}
        <section className="section">
          <div className="section-grid">
            <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
              <div className="eyebrow">01 · Canonical Addressing</div>
              <h2>Four keys, plus an optional fast toggle.</h2>
              <p>
                Every model discovered from every installed plugin is normalized into four
                predictable keys—<code>family</code>, <code>name</code>, <code>version</code>, and{" "}
                <code>effort</code>—plus a <code>fast</code> toggle. Write them slash-separated or
                space-separated. Defaults stay out of your way: version defaults to{" "}
                <code>latest</code> (the highest available version), effort defaults to{" "}
                <code>medium</code>, and fast defaults to <code>off</code>.
              </p>

              <div className="grid-2">
                <div className="card-paper">
                  <div className="eyebrow">Slash form</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginTop: "0.6rem" }}>
                    <code style={{ display: "block", padding: "0.4rem 0.55rem" }}>
                      claude/opus/&gt;4.5/high/fast
                    </code>
                    <code style={{ display: "block", padding: "0.4rem 0.55rem" }}>
                      claude/opus/latest/default/no
                    </code>
                    <code style={{ display: "block", padding: "0.4rem 0.55rem" }}>
                      gemini/neon/4/medium
                    </code>
                  </div>
                </div>
                <div className="card-paper">
                  <div className="eyebrow">Space form</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem", marginTop: "0.6rem" }}>
                    <code style={{ display: "block", padding: "0.4rem 0.55rem" }}>
                      claude opus 5.5 high fast
                    </code>
                    <code style={{ display: "block", padding: "0.4rem 0.55rem" }}>
                      gemini neon 4 medium
                    </code>
                    <code style={{ display: "block", padding: "0.4rem 0.55rem" }}>
                      claude opus &gt; 4.5 high
                    </code>
                  </div>
                </div>
              </div>

              <div className="callout">
                Explicit <code>&lt;account_id&gt;/&lt;model_id&gt;</code> targets keep working
                unchanged—canonical routing layers cleanly on top without breaking pinned sessions.
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
              <div className="grammar-bar">
                <div className="grammar-slot">
                  <span className="grammar-slot-k">1. Family</span>
                  <span className="grammar-slot-v">claude</span>
                  <span className="grammar-slot-d">Spans every plugin offering that vendor.</span>
                </div>
                <div className="grammar-slot">
                  <span className="grammar-slot-k">2. Name</span>
                  <span className="grammar-slot-v">opus</span>
                  <span className="grammar-slot-d">Model line (fable, opus, neon, astra, k-pro).</span>
                </div>
                <div className="grammar-slot">
                  <span className="grammar-slot-k">3. Version</span>
                  <span className="grammar-slot-v">&gt;4.5</span>
                  <span className="grammar-slot-d">Default: latest. Supports &gt;, &gt;=, &lt;, &lt;=, exact.</span>
                </div>
                <div className="grammar-slot">
                  <span className="grammar-slot-k">4. Effort</span>
                  <span className="grammar-slot-v">high</span>
                  <span className="grammar-slot-d">Default: medium (mapped to nearest level).</span>
                </div>
                <div className="grammar-slot">
                  <span className="grammar-slot-k">Toggle</span>
                  <span className="grammar-slot-v">fast</span>
                  <span className="grammar-slot-d">Default: off. Omit unless you want priority speed.</span>
                </div>
              </div>

              <figure className="plate-frame" style={{ margin: 0 }}>
                <img
                  src="/plates/movable-type.png"
                  srcSet="/plates/movable-type.png 1x, /plates/movable-type@2x.png 2x"
                  alt="Dithered plate of movable type blocks"
                />
                <figcaption className="plate-caption">
                  <span>Plate I · Movable Type</span>
                  <span>Fixed slots, composable queries</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        {/* --------------------------- 02. FAMILY TIERS, ROUND-ROBIN & LOCAL */}
        <section className="section">
          <div className="section-grid">
            <figure className="plate-frame" style={{ margin: 0 }}>
              <img
                src="/plates/switchboard.png"
                srcSet="/plates/switchboard.png 1x, /plates/switchboard@2x.png 2x"
                alt="Dithered plate of a telephone switchboard"
              />
              <figcaption className="plate-caption">
                <span>Plate II · Switchboard</span>
                <span>Tier ranking + equal-tier round-robin</span>
              </figcaption>
            </figure>

            <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
              <div className="eyebrow">02 · Family Routing &amp; Plan Tiers</div>
              <h2>Use your biggest subscriptions first. Round-robin equals per session.</h2>
              <p>
                Asking for <code>claude/opus</code> searches every provider that can currently run
                Claude—<code>claude-code</code>, <code>antigravity</code>, <code>opencode</code>,{" "}
                <code>pi</code>, or OpenRouter—with <strong>no silent fallback to other models</strong>{" "}
                by default. Inside that family, Omni ranks plans from highest allowance down and
                round-robins across equal-tier accounts on every new session.
              </p>

              <div className="tier-ladder">
                {DEFAULT_TIER_ORDER.map((tier, idx) => (
                  <div className="tier-row" key={tier}>
                    <span className="tier-rank">0{idx + 1}</span>
                    <span className="tier-name">{tier}</span>
                    <span className="tier-desc">{TIER_META[tier].summary}</span>
                    <span className="pill">{idx === 0 ? "highest" : idx === DEFAULT_TIER_ORDER.length - 1 ? "metered" : "tier"}</span>
                  </div>
                ))}
              </div>

              <div className="callout callout-blue">
                <strong>OpenRouter &amp; Local models:</strong> OpenRouter&apos;s catalog maps
                automatically into the same 4-key schema under the <code>api</code> tier. Local
                Ollama and MLX models run under <code>local</code>{" "}
                <strong>only if already installed</strong>—Omni never downloads or installs a local
                model when queried.
              </div>
            </div>
          </div>
        </section>

        {/* ----------------------------- 03. ORDERED FALLBACKS & RESTART TOP */}
        <section className="section">
          <div className="section-grid">
            <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
              <div className="eyebrow">03 · Explicit Fallback Chains</div>
              <h2>Pass an ordered list. On failure, re-evaluate from the start.</h2>
              <p>
                Applications can pass a priority-ordered list of models—for example{" "}
                <code>claude/opus</code>, then <code>claude/sonnet</code>, then{" "}
                <code>gemini/neon</code>, then <code>gpt/astra</code>. Omni picks the highest-ranked
                healthy match and returns a clear error if nothing in your list can run.
              </p>
              <p>
                When a provider fails mid-session (rate limit, quota exhaustion, or transient error),
                Omni re-runs the fallback list <strong>from the beginning</strong> rather than only
                advancing forward—so an earlier option that recovered is immediately preferred, while
                excluding specific targets that already failed during the current turn.
              </p>
              <CopyCommand label="Restart-from-start failover semantics" text={FALLBACK_SNIPPET} />
            </div>

            <figure className="plate-frame" style={{ margin: 0 }}>
              <img
                src="/plates/lock-gate.png"
                srcSet="/plates/lock-gate.png 1x, /plates/lock-gate@2x.png 2x"
                alt="Dithered plate of a canal lock gate"
              />
              <figcaption className="plate-caption">
                <span>Plate III · Lock Gate</span>
                <span>Strict lists, clean restart on failure</span>
              </figcaption>
            </figure>
          </div>
        </section>

        {/* -------------------------------- 04. WORK CATEGORIES & 3-WAY MERGE */}
        <section className="section">
          <div className="section-header">
            <div className="eyebrow">04 · Work-Based Categories &amp; 3-Way Upstream Merge</div>
            <h2>Ask for the kind of work. Customize anything in your dashboard.</h2>
            <p>
              Omni maintains eight curated work categories published live at{" "}
              <a href="/categories.json">
                <code>omni.teamofsilicons.com/categories.json</code>
              </a>
              . Edit any category freely in your local dashboard—when Omni ships an upstream update,{" "}
              <code>omni route sync</code> performs a <strong>three-way merge</strong> against your
              last synced snapshot: clean updates merge automatically, while any category you edited
              stays untouched until you choose to adopt upstream.
            </p>
          </div>

          <div className="grid-3">
            {UPSTREAM_CATEGORIES.map((cat) => (
              <div className="cat-card" key={cat.id}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                  <h3>{cat.label}</h3>
                  <code style={{ fontSize: "0.78rem" }}>{cat.id}</code>
                </div>
                <p style={{ fontSize: "0.84rem", color: "var(--ink-62)" }}>{cat.description}</p>
                <div className="cat-chain">
                  {cat.models.map((m, idx) => (
                    <div className="cat-step" key={m}>
                      <span className="cat-step-n">{idx + 1}</span>
                      <span>{m}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginTop: "1.35rem", display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
            <Link className="btn" href="/routing">
              <span>Test categories in the Routing Workbench</span>
              <ArrowRight size={15} />
            </Link>
            <a className="btn" href="/categories.json">
              <span>Inspect live /categories.json</span>
            </a>
          </div>
        </section>

        {/* --------------------------------------- 05. REPLACEMENT POWER TOOL */}
        <section className="section">
          <div className="section-grid">
            <figure className="plate-frame" style={{ margin: 0 }}>
              <img
                src="/plates/break-of-gauge.png"
                srcSet="/plates/break-of-gauge.png 1x, /plates/break-of-gauge@2x.png 2x"
                alt="Dithered plate of a railway break of gauge"
              />
              <figcaption className="plate-caption">
                <span>Plate IV · Break of Gauge</span>
                <span>Capture-preserving model redirects</span>
              </figcaption>
            </figure>

            <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
              <div className="eyebrow">05 · Power Tool · Replacement Rules</div>
              <h2>Redirect any model pattern without touching application code.</h2>
              <p>
                Need every <code>claude/opus</code> call above 4.5 to route to{" "}
                <code>gemini/neon/4</code> while keeping each caller&apos;s effort and fast toggle
                intact? Add a single replacement rule in the Omni dashboard or CLI using capture
                variables like <code>x</code> and <code>y</code>.
              </p>
              <CopyCommand label="Capture-preserving replacement rule" text={REPLACEMENT_SNIPPET} />
              <div>
                <Link className="btn" href="/routing">
                  <span>Try claude/opus/&gt;4.5/x/y → gemini/neon/4/x/y live</span>
                  <ArrowRight size={15} />
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* ---------------------------------------- 06. SDK & PLUGIN ECOSYSTEM */}
        <section className="section">
          <div className="section-grid">
            <div style={{ display: "flex", flexDirection: "column", gap: "1.15rem" }}>
              <div className="eyebrow">06 · Pure ACP &amp; Application SDK</div>
              <h2>One daemon, the plugins you choose, zero vendor lock-in.</h2>
              <p>
                Applications connect over standard Agent Client Protocol (ACP) Unix Socket
                (<code>~/.omni/omni.sock</code>), WebSocket (<code>ws://127.0.0.1:4242/acp</code>),
                or stdio using <code>@teamofsilicons/omni-acp</code>. Every account gets isolated
                credentials and config directories, every conversation transcript lives in
                Omni&apos;s own append-only journal, and you can switch providers mid-session
                without losing context.
              </p>

              <Link href="/plugins">Browse the plugin marketplace →</Link>
              <div style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
                {PLUGINS_REGISTRY.map((plugin) => (
                  <div
                    key={plugin.id}
                    className="card-paper"
                    style={{ padding: "0.85rem 1rem", display: "flex", flexDirection: "column", gap: "0.3rem" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                      <strong style={{ color: "var(--ink)", fontSize: "0.94rem" }}>{plugin.name}</strong>
                      <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                        {plugin.families.map((fam) => (
                          <span className="pill" key={fam}>
                            {fam}
                          </span>
                        ))}
                      </div>
                    </div>
                    <span style={{ fontSize: "0.83rem", color: "var(--ink-62)" }}>{plugin.summary}</span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "1.1rem" }}>
              <CopyCommand label="TypeScript · @teamofsilicons/omni-acp" text={SDK_SNIPPET} />
              <figure className="plate-frame" style={{ margin: 0 }}>
                <img
                  src="/plates/ships-log.png"
                  srcSet="/plates/ships-log.png 1x, /plates/ships-log@2x.png 2x"
                  alt="Dithered plate of a ship's logbook"
                />
                <figcaption className="plate-caption">
                  <span>Plate V · Ship&apos;s Log</span>
                  <span>Omni owns the transcript across every switch</span>
                </figcaption>
              </figure>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
