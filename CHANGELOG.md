# Changelog

## v2.0.0 — 2026-11-28

Complete rebuild of Silicon Omni as a pure-ACP multi-harness agent orchestrator in Rust.

### Highlights
- **Pure ACP-in, ACP-out Architecture:** Single `omni` binary speaking Agent Client Protocol (ACP v1 + `_omni/*`) over Unix socket (`~/.omni/omni.sock`), WebSocket (`ws://127.0.0.1:4242/acp`), and stdio (`omni acp`).
- **Canonical 4-Key + Fast Model Addressing:** Address any model from any plugin via `family / name / version / effort` + optional `fast` toggle (`claude/opus/>4.5/high/fast`, `gemini/neon/4/medium`, space or slash form), while retaining full compatibility with explicit `<account>/<model>` targets.
- **Plan-Tier Ranking & Per-Session Round-Robin:** Automatic subscription ranking (`20x > 10x > team > 1x > local > api`), equal-tier round-robin across accounts, and local-only policy for installed Ollama/MLX weights.
- **Ordered Fallback Chains with Restart-from-Start:** Mid-turn and mid-session failover re-evaluates your ordered model list from index 0 while excluding already-failed targets.
- **Work-Based Categories & 3-Way Upstream Merge:** Curated work categories (`design`, `code`, `research`, `fast`, `economy`, `open-weight`) sync from `https://omni.teamofsilicons.com/categories.json` cleanly while preserving local user edits.
- **Replacement Rules Power Tool:** Pattern-based global redirects with capture variables (`claude/opus/>4.5/x/y -> gemini/neon/4/x/y`).
- **6 First-Party Out-of-Process Plugins:** `claude-code`, `codex`, `antigravity`, `opencode`, `pi`, and `mock` — bundled directly alongside `omni` in Silicon Apps and GitHub Release archives.
- **Embedded Local Web Dashboard:** React dashboard compiled into `omni-dashboard` and served at `http://127.0.0.1:4242` with Accounts, Routing Workbench, Replacement Rules, and Sessions views.
- **Background OS Service & Sleep/Wake:** `omni service install` (macOS LaunchAgent / Linux systemd) with automatic idle sleep and zero-polling provider liveness.
- **Silicon Apps & Silicon Accounts Integration:** Native `omni accounts --json`, `omni login status --json`, `omni login`, and `omni logout` support.
- **TypeScript SDK (`@teamofsilicons/omni-acp`)** & **Website (`https://omni.teamofsilicons.com`)** v2 release.
