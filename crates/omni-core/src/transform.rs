//! Omni-owned canonical history slicing, stripping, and plugin block transformation.
//!
//! Omni owns the superset session and the delta pipeline end-to-end:
//! 1. Slice conversational events with `seq > binding.synced_seq` (skipping seqs
//!    that this binding already originated).
//! 2. Expand into ordered [`TransformBlockInput`]s.
//! 3. Optionally ask the target plugin's `session/transform_blocks` hook for
//!    per-block native representations.
//! 4. Strip/render every `Fallback` block using Omni's canonical text stripper,
//!    never forging encrypted reasoning or foreign structured tool schemas.
//! 5. Render a clean portable preamble when a plugin does not support native seeding.

use omni_protocol::{
    AccountBinding, Block, Event, EventPayload, SeedEntry, TransformBlockInput, TransformedBlock,
};

/// Select canonical history events that a target account binding has not seen yet.
pub fn slice_delta<'a>(events: &'a [Event], binding: Option<&AccountBinding>) -> Vec<&'a Event> {
    let min_seq = binding.map(|b| b.synced_seq).unwrap_or(0);
    events
        .iter()
        .filter(|ev| {
            if !ev.is_history() {
                return false;
            }
            if let Some(b) = binding {
                if ev.seq <= min_seq && b.originated(ev.seq) {
                    return false;
                }
                if ev.seq <= min_seq {
                    return false;
                }
                if b.originated(ev.seq) {
                    return false;
                }
            }
            true
        })
        .collect()
}

/// Convert a delta of canonical events into ordered block inputs for transformation.
pub fn events_to_block_inputs(events: &[&Event]) -> Vec<TransformBlockInput> {
    let mut out = Vec::new();
    for ev in events {
        match &ev.payload {
            EventPayload::User { blocks, .. } => {
                for block in blocks {
                    out.push(TransformBlockInput {
                        seq: ev.seq,
                        turn: ev.turn,
                        role: "user".into(),
                        block: block.clone(),
                    });
                }
            }
            EventPayload::Text { blocks } => {
                for block in blocks {
                    out.push(TransformBlockInput {
                        seq: ev.seq,
                        turn: ev.turn,
                        role: "assistant".into(),
                        block: block.clone(),
                    });
                }
            }
            EventPayload::Thought { summary, redacted } => {
                out.push(TransformBlockInput {
                    seq: ev.seq,
                    turn: ev.turn,
                    role: "assistant".into(),
                    block: Block::Thought {
                        summary: summary.clone(),
                        redacted: *redacted,
                    },
                });
            }
            EventPayload::ToolCall {
                call_id,
                name,
                kind,
                input,
                locations,
            } => {
                out.push(TransformBlockInput {
                    seq: ev.seq,
                    turn: ev.turn,
                    role: "assistant".into(),
                    block: Block::ToolCall {
                        call_id: call_id.clone(),
                        name: name.clone(),
                        kind: kind.clone(),
                        input: input.clone(),
                        locations: locations.clone(),
                    },
                });
            }
            EventPayload::ToolResult {
                call_id,
                name,
                status,
                output,
                diff,
                is_error,
            } => {
                out.push(TransformBlockInput {
                    seq: ev.seq,
                    turn: ev.turn,
                    role: "tool".into(),
                    block: Block::ToolResult {
                        call_id: call_id.clone(),
                        name: name.clone(),
                        status: status.clone(),
                        content: output.clone(),
                        diff: diff.clone(),
                        is_error: *is_error,
                    },
                });
            }
            EventPayload::Plan { entries } => {
                out.push(TransformBlockInput {
                    seq: ev.seq,
                    turn: ev.turn,
                    role: "assistant".into(),
                    block: Block::Plan {
                        entries: entries.clone(),
                    },
                });
            }
            EventPayload::TurnEnd { .. }
            | EventPayload::Error { .. }
            | EventPayload::Meta { .. } => {}
        }
    }
    out
}

/// Omni's built-in canonical stripper: converts any superset block into a faithful
/// portable text representation (or `None` for non-portable encrypted thoughts).
pub fn strip_block_to_text(block: &Block) -> Option<String> {
    match block {
        Block::Text { text } => (!text.is_empty()).then(|| text.clone()),
        Block::Image { mime_type, .. } => Some(format!("[Image: {mime_type}]")),
        Block::Resource { uri, text, .. } => match text {
            Some(t) if !t.is_empty() => Some(format!("[Resource {uri}]\n{t}")),
            _ => Some(format!("[Resource: {uri}]")),
        },
        Block::Thought { .. } => {
            // Provider reasoning is encrypted/signed and non-portable; never forge it.
            None
        }
        Block::ToolCall {
            name,
            input,
            locations,
            ..
        } => {
            let loc = if locations.is_empty() {
                String::new()
            } else {
                let paths: Vec<&str> = locations.iter().map(|l| l.path.as_str()).collect();
                format!(" @ {}", paths.join(", "))
            };
            let args = if input.is_null() {
                String::new()
            } else {
                let raw = serde_json::to_string(input).unwrap_or_default();
                if raw == "{}" {
                    String::new()
                } else {
                    format!(": {raw}")
                }
            };
            Some(format!("[Tool {name}{loc}{args}]"))
        }
        Block::ToolResult {
            name,
            status,
            content,
            diff,
            is_error,
            ..
        } => {
            let mut parts: Vec<String> = content.iter().filter_map(strip_block_to_text).collect();
            if let Some(d) = diff {
                parts.push(format!("diff on {}: {}", d.path, d.new_text));
            }
            let body = parts.join("\n");
            let tag = if *is_error {
                "error"
            } else {
                match status {
                    omni_protocol::ToolStatus::Failed => "failed",
                    _ => "ok",
                }
            };
            let label = if name.is_empty() { "tool" } else { name.as_str() };
            if body.is_empty() {
                Some(format!("[ToolResult {label} ({tag})]"))
            } else {
                Some(format!("[ToolResult {label} ({tag}): {body}]"))
            }
        }
        Block::Plan { entries } => {
            if entries.is_empty() {
                return None;
            }
            let lines: Vec<String> = entries
                .iter()
                .map(|e| format!("- [{}] {}", e.status, e.content))
                .collect();
            Some(format!("[Plan]\n{}", lines.join("\n")))
        }
    }
}

/// Merge Omni's canonical inputs with optional plugin-provided [`TransformedBlock`] outputs.
pub fn build_seed_entries(
    inputs: &[TransformBlockInput],
    plugin_transforms: Option<&[TransformedBlock]>,
) -> Vec<SeedEntry> {
    let mut entries = Vec::new();
    for (idx, item) in inputs.iter().enumerate() {
        let decision = plugin_transforms.and_then(|list| list.get(idx));
        match decision {
            Some(TransformedBlock::Drop) => continue,
            Some(TransformedBlock::Native { payload }) => {
                let fallback_text = strip_block_to_text(&item.block).unwrap_or_default();
                entries.push(SeedEntry {
                    seq: item.seq,
                    turn: item.turn,
                    role: item.role.clone(),
                    text: fallback_text,
                    native_payload: Some(payload.clone()),
                });
            }
            Some(TransformedBlock::Fallback) | None => {
                if let Some(text) = strip_block_to_text(&item.block) {
                    entries.push(SeedEntry {
                        seq: item.seq,
                        turn: item.turn,
                        role: item.role.clone(),
                        text,
                        native_payload: None,
                    });
                }
            }
        }
    }
    entries
}

/// Bytes of text in prepared seed entries.
pub fn seed_size(entries: &[SeedEntry]) -> usize {
    entries.iter().map(entry_size).sum()
}

fn entry_size(entry: &SeedEntry) -> usize {
    entry.text.len() + entry.native_payload.as_ref().map_or(0, |p| p.to_string().len())
}

/// Cut a conversation that was too long for a model down to about `limit` bytes. Tool calls and
/// their output, usually most of it, keep only their start and end. If that is not enough, the
/// oldest part goes, except for the very first request and the latest one. A note tells the model.
/// `restarted` means that this replaces a conversation that was too long: it gets the note even if
/// its text is short enough, because its pictures are gone.
pub fn shorten(entries: &mut Vec<SeedEntry>, limit: usize, restarted: bool) {
    let fits = seed_size(entries) <= limit;
    if entries.is_empty() || (fits && !restarted) {
        return;
    }
    for entry in entries.iter_mut().filter(|_| !fits) {
        let tool = entry.role == "tool" || entry.text.starts_with("[Tool ");
        let most = if tool { limit / 100 } else { limit / 10 };
        if entry_size(entry) > most {
            entry.native_payload = None;
            if entry.text.len() > most {
                entry.text = clip(&entry.text, most);
            }
        }
    }

    let mut requests = entries.iter().filter(|e| e.role == "user").map(|e| e.seq);
    let first = requests.next();
    let latest = requests.next_back().or(first);
    let is_kept_request = |e: &SeedEntry| Some(e.seq) == first || Some(e.seq) == latest;
    let requests_size = entries.iter().filter(|e| is_kept_request(e)).map(entry_size).sum();
    let mut room = limit.saturating_sub(requests_size);
    let mut full = false;
    let mut keep: Vec<bool> = entries
        .iter()
        .rev()
        .map(|entry| {
            if is_kept_request(entry) {
                return true;
            }
            full |= entry_size(entry) > room;
            if !full {
                room -= entry_size(entry);
            }
            !full
        })
        .collect();
    keep.reverse();

    let gap = keep.iter().position(|kept| !kept).unwrap_or(0);
    let short_form = match keep.iter().filter(|kept| !**kept).count() {
        0 => "it goes on here in a shorter form".to_owned(),
        n => format!("{n} earlier messages and tool results are left out here"),
    };
    let note = SeedEntry {
        seq: entries[gap].seq,
        turn: entries[gap].turn,
        role: "user".into(),
        text: format!(
            "[Note from Omni: this conversation became too long for the model, so {short_form}. \
             Earlier pictures are no longer included. Ask if you need something from before.]"
        ),
        native_payload: None,
    };
    let mut keep = keep.into_iter();
    entries.retain(|_| keep.next().unwrap_or(true));
    entries.insert(gap, note);
}

/// The start and the end of a text, together at most `most` bytes, around a remark on the rest.
fn clip(text: &str, most: usize) -> String {
    let mut head = most * 2 / 3;
    while !text.is_char_boundary(head) {
        head -= 1;
    }
    let mut tail = text.len() - most / 3;
    while !text.is_char_boundary(tail) {
        tail += 1;
    }
    format!("{} [... {} bytes left out ...] {}", &text[..head], tail - head, &text[tail..])
}

/// Render prepared seed entries into a universal portable preamble for ACP harnesses
/// that do not implement native session seeding.
pub fn render_preamble(entries: &[SeedEntry]) -> String {
    if entries.is_empty() {
        return String::new();
    }
    let mut out = String::from(
        "<omni_conversation_history>\n\
         The following earlier turns happened on another model/harness in this same conversation. \
         Treat them as established shared context and continue seamlessly.\n\n",
    );
    let mut current_role: Option<&str> = None;
    for entry in entries {
        if entry.text.is_empty() {
            continue;
        }
        let display_role = match entry.role.as_str() {
            "user" => "User",
            "tool" => "Assistant (tool output)",
            _ => "Assistant",
        };
        if current_role != Some(display_role) {
            if current_role.is_some() {
                out.push('\n');
            }
            out.push_str(display_role);
            out.push_str(":\n");
            current_role = Some(display_role);
        }
        out.push_str(&entry.text);
        out.push('\n');
    }
    out.push_str("</omni_conversation_history>\n\n");
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use omni_protocol::{SeqRange, ToolKind, ToolLocation, ToolStatus};
    use serde_json::json;

    #[test]
    fn slices_only_unseen_foreign_history_and_strips_thoughts() {
        let events = vec![
            Event::new(
                1,
                0,
                "s1",
                EventPayload::User {
                    message_id: "u1".into(),
                    blocks: vec![Block::text("make buttons red")],
                    injected: false,
                },
            ),
            Event::new(
                2,
                0,
                "s1",
                EventPayload::Thought {
                    summary: Some("secret".into()),
                    redacted: true,
                },
            ),
            Event::new(
                3,
                0,
                "s1",
                EventPayload::ToolCall {
                    call_id: "c1".into(),
                    name: "edit_file".into(),
                    kind: ToolKind::Edit,
                    input: json!({"color": "red"}),
                    locations: vec![ToolLocation {
                        path: "src/Button.tsx".into(),
                        line: Some(10),
                    }],
                },
            ),
            Event::new(
                4,
                0,
                "s1",
                EventPayload::ToolResult {
                    call_id: "c1".into(),
                    name: "edit_file".into(),
                    status: ToolStatus::Completed,
                    output: vec![Block::text("updated 2 buttons")],
                    diff: None,
                    is_error: false,
                },
            ),
            Event::new(
                5,
                0,
                "s1",
                EventPayload::Text {
                    blocks: vec![Block::text("Done, updated PrimaryButton and CancelButton.")],
                },
            ),
        ];

        // Fresh target binding sees all history (minus Thought after stripping).
        let delta = slice_delta(&events, None);
        let inputs = events_to_block_inputs(&delta);
        let entries = build_seed_entries(&inputs, None);
        assert_eq!(entries.len(), 4);
        let preamble = render_preamble(&entries);
        assert!(preamble.contains("make buttons red"));
        assert!(preamble.contains("[Tool edit_file @ src/Button.tsx"));
        assert!(preamble.contains("updated 2 buttons"));
        assert!(!preamble.contains("secret"));

        // Returning binding that already saw seqs 1..=5 sees empty delta.
        let binding = AccountBinding {
            account_id: "claude-1".into(),
            plugin_id: "claude-code".into(),
            native_session_id: "cc-1".into(),
            synced_seq: 5,
            originated_seqs: vec![SeqRange { start: 1, end: 5 }],
            told_system_prompt: None,
            updated_at: "2026-01-01T00:00:00Z".into(),
        };
        assert!(slice_delta(&events, Some(&binding)).is_empty());
    }

    #[test]
    fn honors_plugin_custom_block_transforms() {
        let inputs = vec![
            TransformBlockInput {
                seq: 1,
                turn: 0,
                role: "user".into(),
                block: Block::text("hello"),
            },
            TransformBlockInput {
                seq: 2,
                turn: 0,
                role: "assistant".into(),
                block: Block::ToolCall {
                    call_id: "c1".into(),
                    name: "bash".into(),
                    kind: ToolKind::Execute,
                    input: json!({"cmd": "ls"}),
                    locations: vec![],
                },
            },
        ];
        let custom = vec![
            TransformedBlock::Fallback,
            TransformedBlock::Native {
                payload: json!({"customTool": "bash", "cmd": "ls"}),
            },
        ];
        let entries = build_seed_entries(&inputs, Some(&custom));
        assert_eq!(entries.len(), 2);
        assert!(entries[0].native_payload.is_none());
        assert_eq!(entries[1].native_payload.as_ref().unwrap()["customTool"], "bash");
        assert!(entries[1].text.contains("[Tool bash"));
    }

    #[test]
    fn shortens_tool_results_first_and_then_the_oldest_part() {
        let entry = |seq: u64, role: &str, text: String| SeedEntry {
            seq,
            turn: seq / 3,
            role: role.into(),
            text,
            native_payload: None,
        };
        let history = |turns: u64| -> Vec<SeedEntry> {
            (0..turns)
                .flat_map(|t| {
                    [
                        entry(t * 3, "user", format!("request {t}")),
                        entry(t * 3 + 1, "tool", format!("{t} {} end", "é".repeat(5_000))),
                        entry(t * 3 + 2, "assistant", format!("answer {t} {}", "é".repeat(100))),
                    ]
                })
                .collect()
        };

        // Short enough already: nothing changes.
        let mut entries = history(3);
        shorten(&mut entries, 100_000, false);
        assert_eq!(entries, history(3));

        // It replaces a conversation that was too long, so its pictures are gone: only the note.
        shorten(&mut entries, 100_000, true);
        assert!(entries[0].text.contains("Earlier pictures are no longer included"));
        assert_eq!(entries[1..], history(3));

        // Shorter tool results are enough: every entry stays.
        let mut entries = history(20);
        shorten(&mut entries, 100_000, false);
        assert_eq!(entries.len(), 61);
        assert!(entries[0].text.contains("in a shorter form"));
        assert!(entries[2].text.contains("bytes left out") && entries[2].text.ends_with("end"));
        assert_eq!(entries[3], history(1)[2]);

        // Otherwise the first request, a note and the newest part stay.
        let mut entries = history(200);
        shorten(&mut entries, 20_000, true);
        assert!(seed_size(&entries) <= 20_500, "{}", seed_size(&entries));
        assert_eq!(entries[0].text, "request 0");
        assert!(entries[1].text.starts_with("[Note from Omni"));
        assert!(entries[1].text.contains("are left out here. Earlier pictures are no longer included."));
        assert_eq!(entries.last(), history(200).last());
        assert!(entries.iter().any(|e| e.text == "request 199"));
        assert!(entries.windows(2).all(|pair| pair[0].seq < pair[1].seq));
    }
}
