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
}
