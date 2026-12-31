//! What each storage level leaves of a run of events, and how far each level reaches.
//!
//! Event numbers never change, so shrinking leaves gaps. Prompts and answers stay whole up to
//! [`StorageLevel::Talk`], with their pictures and attached files. Every text that was cut says so.

use omni_protocol::{
    Block, Event, EventPayload, MetaKind, StorageLevel, ToolKind, ToolStatus,
};
use serde_json::{Map, Value, json};

use super::policy::show_size;

/// Longer tool texts keep this many bytes from their start and as many from their end.
const ENDS: usize = 1000;
/// Tool output up to this size is not worth replacing by a remark.
const TINY: usize = 80;
/// What a tool's input and a failed tool's output keep at [`StorageLevel::Steps`].
const SHORT: usize = 200;

/// The call ID of the one line that stands for a turn's tools.
pub const TALLY: &str = "tally-";

/// How far each of [`StorageLevel::STEPS`] reaches: every event up to and including this number is
/// at that level or a later one.
pub type Reach = [u64; 6];

pub fn level_at(reach: &Reach, seq: u64) -> StorageLevel {
    StorageLevel::STEPS
        .iter()
        .zip(reach)
        .rev()
        .find(|(_, reach)| seq <= **reach)
        .map_or(StorageLevel::Full, |(level, _)| *level)
}

/// What to do with a session now, and when to look at it again.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Plan {
    pub reach: Reach,
    /// When the next event is due, in milliseconds since 1970.
    pub next: i64,
}

/// When to look again at events that are due but still needed as they are.
const RETRY: i64 = 3_600_000;

/// How far each level reaches at `now`. `events` holds the number of each event, whether it starts
/// a message, and when it is due for each level. A cut is only made between two messages, so that a
/// prompt never loses half of its answer. Events after `seen` may be packed but not cut: a provider
/// that has this conversation open has not read them yet. Events up to `kept` are only packed.
pub fn plan(
    events: &[(u64, bool, [i64; 6])],
    kept: u64,
    current: &Reach,
    now: i64,
    seen: u64,
) -> Plan {
    let mut plan = Plan { reach: *current, next: i64::MAX };
    for (at, level) in StorageLevel::STEPS.iter().enumerate() {
        let mut open = true;
        for (i, (seq, _, due)) in events.iter().enumerate() {
            if !level.is_lossless() && *seq <= kept {
                continue;
            }
            // Everything from this level on counts: an event that is due for deletion is also due
            // for being trimmed.
            let due = due[at..].iter().min().copied().unwrap_or(i64::MAX);
            open &= due <= now && (level.is_lossless() || *seq <= seen);
            if !open {
                if *seq > plan.reach[at] {
                    plan.next = plan.next.min(if due <= now { now + RETRY } else { due });
                    break;
                }
                continue;
            }
            if events.get(i + 1).is_none_or(|(_, starts, _)| *starts) {
                plan.reach[at] = plan.reach[at].max(*seq);
            }
        }
    }
    plan
}

/// True for the event that a new prompt starts with.
pub fn starts_message(event: &Event) -> bool {
    matches!(event.payload, EventPayload::User { .. })
}

/// What is left of `events` at `level`.
pub fn reduce(events: Vec<Event>, level: StorageLevel) -> Vec<Event> {
    match level {
        StorageLevel::Full | StorageLevel::Packed => events,
        StorageLevel::Trimmed => events.into_iter().filter_map(trimmed).collect(),
        StorageLevel::Steps => {
            events.into_iter().filter_map(trimmed).filter_map(short_step).collect()
        }
        StorageLevel::Talk => talk(events),
        StorageLevel::Summary => summary(events),
        StorageLevel::Deleted => Vec::new(),
    }
}

fn trimmed(mut event: Event) -> Option<Event> {
    match &mut event.payload {
        EventPayload::Thought { .. } => return None,
        // Which account, which conversation, what went wrong on the way: of no use later.
        EventPayload::Meta { kind, .. }
            if !matches!(kind, MetaKind::ConfigChanged | MetaKind::Compacted) =>
        {
            return None;
        }
        EventPayload::ToolCall { input, .. } => cut_value(input),
        EventPayload::ToolResult { output, diff, .. } => {
            output.iter_mut().for_each(cut_block);
            if let Some(diff) = diff {
                cut(&mut diff.new_text, ENDS);
                diff.old_text.iter_mut().for_each(|text| cut(text, ENDS));
            }
        }
        _ => {}
    }
    event.native = Map::new();
    Some(event)
}

fn cut_block(block: &mut Block) {
    match block {
        Block::Text { text } => cut(text, ENDS),
        Block::Resource { text: Some(text), .. } => cut(text, ENDS),
        Block::Image { .. } => *block = no_picture(block),
        Block::ToolResult { content, .. } => content.iter_mut().for_each(cut_block),
        Block::ToolCall { input, .. } => cut_value(input),
        _ => {}
    }
}

fn no_picture(block: &Block) -> Block {
    let kind = match block {
        Block::Image { mime_type, .. } => mime_type.as_str(),
        _ => "image",
    };
    Block::text(format!("[Omni removed a picture ({kind}) to save space]"))
}

fn cut_value(value: &mut Value) {
    match value {
        Value::String(text) => cut(text, ENDS),
        Value::Array(items) => items.iter_mut().for_each(cut_value),
        Value::Object(map) => map.values_mut().for_each(cut_value),
        _ => {}
    }
}

fn short_step(mut event: Event) -> Option<Event> {
    match &mut event.payload {
        EventPayload::Meta { .. } | EventPayload::Plan { .. } => return None,
        EventPayload::ToolCall { input, .. } => {
            let mut room = SHORT;
            shorten_value(input, &mut room);
        }
        EventPayload::ToolResult { output, diff, is_error, status, .. } => {
            let failed = *is_error || *status == ToolStatus::Failed;
            let text = texts(output);
            let size = original_size(&text) + diff.as_ref().map_or(0, |d| original_size(&d.new_text));
            *diff = None;
            *output = match (text.len(), failed) {
                (0, _) if size == 0 => vec![],
                (1..=TINY, _) if size <= TINY => vec![Block::text(text)],
                (_, true) => {
                    let mut text = text;
                    cut(&mut text, SHORT / 2);
                    vec![Block::text(text)]
                }
                _ => vec![Block::text(format!(
                    "[Omni removed {} of output to save space]",
                    show_size(size as u64)
                ))],
            };
        }
        EventPayload::Error { message, .. } => cut(message, SHORT),
        _ => {}
    }
    Some(event)
}

fn texts(blocks: &[Block]) -> String {
    let parts: Vec<String> = blocks
        .iter()
        .filter_map(|block| match block {
            Block::Text { text } => Some(text.clone()),
            Block::Resource { text, .. } => text.clone(),
            Block::ToolResult { content, .. } => Some(texts(content)),
            Block::Image { .. } => Some(texts(&[no_picture(block)])),
            _ => None,
        })
        .filter(|text| !text.is_empty())
        .collect();
    parts.join("\n")
}

/// Keep `room` bytes of a tool's input, first fields first.
fn shorten_value(value: &mut Value, room: &mut usize) {
    let size = value.to_string().len();
    if size <= *room {
        *room -= size;
        return;
    }
    match value {
        Value::Object(map) => {
            map.retain(|key, field| {
                if *room < key.len() + 8 {
                    return false;
                }
                *room -= key.len();
                shorten_value(field, room);
                true
            });
        }
        Value::String(text) => {
            cut(text, *room / 2);
            *room = 0;
        }
        _ => {
            let mut text = value.to_string();
            cut(&mut text, *room / 2);
            *value = Value::String(text);
            *room = 0;
        }
    }
}

const CUT: &str = "[Omni cut ";

/// Keep the first and the last `ends` bytes of a text that is much longer than both.
fn cut(text: &mut String, ends: usize) {
    if text.len() <= ends * 2 + TINY {
        return;
    }
    let mut head = ends;
    while !text.is_char_boundary(head) {
        head -= 1;
    }
    let mut tail = text.len() - ends;
    while !text.is_char_boundary(tail) {
        tail += 1;
    }
    let gone = original_size(&text[head..tail]);
    *text = format!("{}\n{CUT}{gone} bytes here]\n{}", &text[..head], &text[tail..]);
}

/// The size of a text before it was cut.
fn original_size(text: &str) -> usize {
    let cut: usize = text
        .split(CUT)
        .skip(1)
        .filter_map(|rest| rest.split_once(" bytes here]")?.0.parse::<usize>().ok())
        .sum();
    text.len() + cut
}

fn talk(events: Vec<Event>) -> Vec<Event> {
    let mut out = Vec::new();
    let mut run = Vec::new();
    for event in events {
        if starts_message(&event) && !run.is_empty() {
            out.extend(talk_of_message(std::mem::take(&mut run)));
        }
        run.push(event);
    }
    out.extend(talk_of_message(run));
    out
}

/// A prompt, the answer, and one line for all tools in between. Without an answer, the error that
/// explains why there is none.
fn talk_of_message(events: Vec<Event>) -> Vec<Event> {
    let tally = tally(&events);
    let answered = events.iter().any(|e| matches!(e.payload, EventPayload::Text { .. }));
    let last_error = events
        .iter()
        .filter(|e| matches!(e.payload, EventPayload::Error { .. }))
        .map(|e| e.seq)
        .next_back()
        .filter(|_| !answered);
    let mut tally = Some(tally).filter(|t| !t.is_empty());
    let mut out = Vec::new();
    for event in events {
        match event.payload {
            EventPayload::User { .. } | EventPayload::Text { .. } => {
                out.extend(trimmed(event).and_then(short_step));
            }
            EventPayload::Error { .. } if Some(event.seq) == last_error => {
                out.extend(short_step(event));
            }
            EventPayload::ToolCall { .. } => {
                if let Some(name) = tally.take() {
                    let mut line = Event::new(event.seq, event.turn, event.session_id, EventPayload::ToolCall {
                        call_id: format!("{TALLY}{}", event.seq),
                        name,
                        kind: ToolKind::Other,
                        input: Value::Null,
                        locations: vec![],
                    });
                    line.at = event.at;
                    line.account_id = event.account_id;
                    line.plugin_id = event.plugin_id;
                    line.model = event.model;
                    out.push(line);
                }
            }
            _ => {}
        }
    }
    out
}

/// True for the line that stands for all tools of a turn. No result belongs to it.
pub fn is_tally(call_id: &str) -> bool {
    call_id.starts_with(TALLY)
}

/// "14 commands, 3 edits, 2 failed", or nothing if no tool ran.
fn tally(events: &[Event]) -> String {
    const KINDS: [(&str, &str); 8] = [
        ("command", "commands"),
        ("edit", "edits"),
        ("read", "reads"),
        ("search", "searches"),
        ("web page", "web pages"),
        ("delete", "deletes"),
        ("move", "moves"),
        ("other tool call", "other tool calls"),
    ];
    let mut counts = [0usize; KINDS.len()];
    let mut failed = 0;
    for event in events {
        match &event.payload {
            EventPayload::ToolCall { call_id, name, .. } if is_tally(call_id) => return name.clone(),
            EventPayload::ToolCall { kind, .. } => {
                counts[match kind {
                    ToolKind::Execute => 0,
                    ToolKind::Edit => 1,
                    ToolKind::Read => 2,
                    ToolKind::Search => 3,
                    ToolKind::Fetch => 4,
                    ToolKind::Delete => 5,
                    ToolKind::Move => 6,
                    ToolKind::Think | ToolKind::Mcp | ToolKind::Other => 7,
                }] += 1;
            }
            EventPayload::ToolResult { is_error, status, .. } => {
                failed += usize::from(*is_error || *status == ToolStatus::Failed);
            }
            _ => {}
        }
    }
    let mut parts: Vec<String> = counts
        .iter()
        .zip(KINDS)
        .filter(|(count, _)| **count > 0)
        .map(|(count, (one, many))| format!("{count} {}", if *count == 1 { one } else { many }))
        .collect();
    if failed > 0 && !parts.is_empty() {
        parts.push(format!("{failed} failed"));
    }
    parts.join(", ")
}

fn tally_total(name: &str) -> u64 {
    name.split(", ")
        .filter(|part| !part.ends_with(" failed"))
        .filter_map(|part| part.split(' ').next()?.parse::<u64>().ok())
        .sum()
}

/// The first request, what came last, and how much there was.
fn summary(events: Vec<Event>) -> Vec<Event> {
    let Some((end, turn)) = events.last().map(|e| (e.seq, e.turn)) else {
        return events;
    };
    // An earlier summary has counted everything up to its own end.
    let earlier = events.iter().find_map(|e| match &e.payload {
        EventPayload::Meta { kind: MetaKind::Compacted, detail, .. } if detail["prompts"].is_u64() => {
            Some(detail.clone())
        }
        _ => None,
    });
    let number = |key: &str| earlier.as_ref().and_then(|d| d[key].as_u64()).unwrap_or(0);
    let (mut prompts, mut tools, counted) = (number("prompts"), number("toolCalls"), number("through"));
    let from = earlier.as_ref().and_then(|d| d["from"].as_str()).unwrap_or(&events[0].at).to_owned();
    let to = events[events.len() - 1].at.clone();

    let (mut first, mut last_prompt, mut last_answer) = (None, None, None);
    for event in &events {
        let new = u64::from(event.seq > counted);
        match &event.payload {
            EventPayload::User { .. } => {
                prompts += new;
                first.get_or_insert(event.seq);
                last_prompt = Some(event.seq);
            }
            EventPayload::Text { .. } => last_answer = Some(event.seq),
            EventPayload::ToolCall { call_id, name, .. } if is_tally(call_id) => {
                tools += new * tally_total(name);
            }
            EventPayload::ToolCall { .. } => tools += new,
            _ => {}
        }
    }

    let session_id = events[0].session_id.clone();
    let mut out: Vec<Event> = Vec::new();
    for event in events {
        let ends = match Some(event.seq) {
            seq if seq == first => SHORT,
            seq if seq == last_prompt || seq == last_answer => SHORT * 3,
            _ => continue,
        };
        let Some(mut event) = trimmed(event).and_then(short_step) else { continue };
        if let EventPayload::User { blocks, .. } | EventPayload::Text { blocks } = &mut event.payload {
            for block in blocks {
                match block {
                    Block::Text { text } | Block::Resource { text: Some(text), .. } => cut(text, ends),
                    Block::Image { .. } => *block = no_picture(block),
                    _ => {}
                }
            }
        }
        out.push(event);
    }
    // The note takes the number of an event that is gone. If none is, there is nothing to count.
    let start = first.map_or(end, |seq| seq + 1);
    if let Some(seq) = (start..=end).find(|seq| out.iter().all(|e| e.seq != *seq)) {
        let mut note = Event::new(seq, turn, session_id, EventPayload::Meta {
            kind: MetaKind::Compacted,
            message: format!(
                "Omni kept a summary of {prompts} prompts and {tools} tool calls, {} to {}",
                day(&from),
                day(&to)
            ),
            detail: json!({
                "prompts": prompts, "toolCalls": tools, "from": from, "to": to, "through": end,
            }),
        });
        note.at = to;
        out.push(note);
        out.sort_by_key(|e| e.seq);
    }
    out
}

fn day(at: &str) -> &str {
    at.get(..10).unwrap_or(at)
}

#[cfg(test)]
mod tests {
    use omni_protocol::{ErrorKind, ToolDiff, ToolLocation, TurnStopReason};

    use super::*;

    fn events(payloads: Vec<EventPayload>) -> Vec<Event> {
        payloads
            .into_iter()
            .enumerate()
            .map(|(i, payload)| Event::new(i as u64 + 1, 0, "s", payload).with_origin("a", "mock", "m"))
            .collect()
    }

    fn user(text: &str) -> EventPayload {
        EventPayload::User { message_id: "m".into(), blocks: vec![Block::text(text)], injected: false }
    }

    fn answer(text: &str) -> EventPayload {
        EventPayload::Text { blocks: vec![Block::text(text)] }
    }

    fn call(kind: ToolKind, input: Value) -> EventPayload {
        EventPayload::ToolCall {
            call_id: "c".into(),
            name: "bash".into(),
            kind,
            input,
            locations: vec![ToolLocation { path: "a.rs".into(), line: None }],
        }
    }

    fn result(output: Vec<Block>, is_error: bool) -> EventPayload {
        let status = if is_error { ToolStatus::Failed } else { ToolStatus::Completed };
        EventPayload::ToolResult { call_id: "c".into(), name: "bash".into(), status, output, diff: None, is_error }
    }

    fn kinds(events: &[Event]) -> Vec<(u64, &'static str)> {
        events.iter().map(|e| (e.seq, e.payload.type_name())).collect()
    }

    fn output(event: &Event) -> String {
        match &event.payload {
            EventPayload::ToolResult { output, .. } => texts(output),
            other => panic!("{other:?}"),
        }
    }

    fn long(size: usize) -> String {
        "é".repeat(size / 2)
    }

    fn a_message() -> Vec<EventPayload> {
        vec![
            user(&long(9000)),
            EventPayload::Meta { kind: MetaKind::SessionBound, message: "bound".into(), detail: Value::Null },
            EventPayload::Thought { summary: Some("hm".into()), redacted: false },
            call(ToolKind::Execute, json!({ "command": long(6000), "cwd": "/w" })),
            result(vec![Block::text(long(50_000)), Block::Image {
                mime_type: "image/png".into(),
                blob_id: Some("ab".into()),
                data: None,
            }], false),
            call(ToolKind::Edit, json!({ "path": "a.rs" })),
            result(vec![Block::text(long(5000))], true),
            answer(&long(9000)),
            EventPayload::TurnEnd { stop_reason: TurnStopReason::EndTurn, usage: None },
        ]
    }

    #[test]
    fn trimmed_cuts_tool_texts_and_keeps_words() {
        let out = reduce(events(a_message()), StorageLevel::Trimmed);
        assert_eq!(
            kinds(&out),
            [
                (1, "user"), (4, "tool_call"), (5, "tool_result"), (6, "tool_call"),
                (7, "tool_result"), (8, "text"), (9, "turn_end"),
            ]
        );
        assert_eq!(out[0].payload, user(&long(9000)), "a prompt stays whole");
        assert_eq!(out[5].payload, answer(&long(9000)), "an answer stays whole");
        let text = output(&out[2]);
        assert!(text.contains("[Omni cut 48000 bytes here]"), "{text}");
        assert!(text.contains("Omni removed a picture (image/png)"));
        assert!(text.len() < 2200);
        let EventPayload::ToolCall { input, .. } = &out[1].payload else { panic!() };
        assert!(input["command"].as_str().unwrap().len() < 2100);
        assert_eq!(input["cwd"], "/w");
        assert_eq!(reduce(out.clone(), StorageLevel::Trimmed), out, "a second time changes nothing");
    }

    #[test]
    fn steps_say_what_ran_and_how_it_went() {
        for start in [events(a_message()), reduce(events(a_message()), StorageLevel::Trimmed)] {
            let out = reduce(start, StorageLevel::Steps);
            assert_eq!(out[0].payload, user(&long(9000)));
            let EventPayload::ToolCall { input, locations, .. } = &out[1].payload else { panic!() };
            assert!(input.to_string().len() < 300, "{input}");
            assert!(input["command"].as_str().unwrap().contains("[Omni cut "));
            assert_eq!(locations.len(), 1);
            assert!(output(&out[2]).starts_with("[Omni removed 50 KB of output"), "{}", output(&out[2]));
            let failed = output(&out[4]);
            assert!(failed.starts_with('é') && failed.len() < 300, "{failed}");
            assert_eq!(reduce(out.clone(), StorageLevel::Steps), out);
        }
        let small = events(vec![user("a"), call(ToolKind::Read, Value::Null), result(vec![Block::text("42")], false)]);
        assert_eq!(output(&reduce(small, StorageLevel::Steps)[2]), "42", "tiny output stays");
    }

    #[test]
    fn a_prompt_keeps_its_pictures_and_files() {
        let picture = Block::Image { mime_type: "image/png".into(), blob_id: Some("ab".into()), data: None };
        let file = Block::Resource { uri: "file:///a".into(), mime_type: None, text: Some(long(9000)) };
        let prompt = EventPayload::User {
            message_id: "m".into(),
            blocks: vec![Block::text("look"), picture, file],
            injected: false,
        };
        let whole = events(vec![prompt, answer("a cat")]);
        for level in [StorageLevel::Trimmed, StorageLevel::Steps, StorageLevel::Talk] {
            assert_eq!(reduce(whole.clone(), level), whole, "{level:?}");
        }
        let EventPayload::User { blocks, .. } = &reduce(whole, StorageLevel::Summary)[0].payload.clone() else { panic!() };
        assert_eq!(blocks[1], Block::text("[Omni removed a picture (image/png) to save space]"));
    }

    #[test]
    fn talk_is_the_same_from_every_level() {
        let whole = [a_message(), vec![user("and?"), answer("done")]].concat();
        for level in [StorageLevel::Full, StorageLevel::Trimmed, StorageLevel::Steps] {
            let out = reduce(reduce(events(whole.clone()), level), StorageLevel::Talk);
            assert_eq!(kinds(&out), [(1, "user"), (4, "tool_call"), (8, "text"), (10, "user"), (11, "text")]);
            let EventPayload::ToolCall { name, call_id, .. } = &out[1].payload else { panic!() };
            assert_eq!(name, "1 command, 1 edit, 1 failed");
            assert!(is_tally(call_id));
            assert_eq!(out[1].model.as_deref(), Some("m"));
            assert_eq!(reduce(out.clone(), StorageLevel::Talk), out);
        }
    }

    #[test]
    fn talk_says_why_there_is_no_answer() {
        let error = |message: &str| EventPayload::Error {
            kind: ErrorKind::Limit,
            message: message.into(),
            retryable: false,
        };
        let out = reduce(events(vec![user("a"), error("first"), error("no quota"), user("b"), error("x"), answer("ok")]), StorageLevel::Talk);
        assert_eq!(kinds(&out), [(1, "user"), (3, "error"), (4, "user"), (6, "text")]);
    }

    #[test]
    fn a_summary_can_grow() {
        let turn = |i: usize| vec![user(&format!("question {i}")), call(ToolKind::Execute, Value::Null), answer(&format!("answer {i}"))];
        let whole = events((0..4).flat_map(turn).collect());
        let note = |events: &[Event]| {
            events
                .iter()
                .find_map(|e| match &e.payload {
                    EventPayload::Meta { detail, message, .. } => Some((detail.clone(), message.clone())),
                    _ => None,
                })
                .unwrap()
        };
        let once = reduce(whole.clone(), StorageLevel::Summary);
        assert_eq!(kinds(&once), [(1, "user"), (2, "meta"), (10, "user"), (12, "text")]);
        assert_eq!((note(&once).0["prompts"].as_u64(), note(&once).0["toolCalls"].as_u64()), (Some(4), Some(4)));

        let mut grown = reduce(whole[..6].to_vec(), StorageLevel::Summary);
        grown.extend(reduce(whole[6..].to_vec(), StorageLevel::Talk));
        assert_eq!(note(&reduce(grown, StorageLevel::Summary)), note(&once));
        assert_eq!(reduce(once.clone(), StorageLevel::Summary), once);
        assert!(reduce(once, StorageLevel::Deleted).is_empty());
    }

    #[test]
    fn a_diff_shrinks_with_its_result() {
        let mut one = events(vec![result(vec![], false)]);
        if let EventPayload::ToolResult { diff, .. } = &mut one[0].payload {
            *diff = Some(ToolDiff { path: "a".into(), old_text: Some(long(9000)), new_text: long(9000) });
        }
        let EventPayload::ToolResult { diff: Some(diff), .. } =
            &reduce(one.clone(), StorageLevel::Trimmed)[0].payload.clone()
        else {
            panic!()
        };
        assert!(diff.new_text.len() < 2200 && diff.old_text.as_ref().unwrap().len() < 2200);
        assert_eq!(output(&reduce(one, StorageLevel::Steps)[0]), "[Omni removed 9 KB of output to save space]");
    }

    /// Ten messages of three events each, one message a day, due by the default profile.
    fn ten_days() -> Vec<(u64, bool, [i64; 6])> {
        let policy = crate::storage::policy::StorageConfig::default().policy().unwrap();
        (0..30)
            .map(|i| {
                let at = (i / 3) * DAY + i;
                (i as u64 + 1, i % 3 == 0, policy.due(&Default::default(), 0, at, true))
            })
            .collect()
    }

    const DAY: i64 = 86_400_000;

    #[test]
    fn a_plan_cuts_between_messages_and_only_goes_forward() {
        let events = ten_days();
        let start = plan(&events, 0, &[0; 6], 0, u64::MAX);
        assert_eq!((start.reach, start.next), ([0; 6], DAY));

        // Day 9 and a bit: the last message is new, and the one before is not a day old in full.
        let now = 9 * DAY + 25;
        let out = plan(&events, 0, &[0; 6], now, u64::MAX);
        assert_eq!(out.reach, [24, 24, 21, 9, 0, 0]);
        assert_eq!(out.next, 9 * DAY + 26, "the rest of the message of day 8");
        assert_eq!(level_at(&out.reach, 9), StorageLevel::Talk);
        assert_eq!(level_at(&out.reach, 10), StorageLevel::Steps);
        assert_eq!(level_at(&out.reach, 24), StorageLevel::Trimmed);
        assert_eq!(level_at(&out.reach, 25), StorageLevel::Full);

        assert_eq!(plan(&events, 0, &out.reach, 0, u64::MAX).reach, out.reach, "nothing comes back");
        let all = plan(&events, 0, &out.reach, 100 * DAY, u64::MAX);
        assert_eq!((all.reach, all.next), ([30, 30, 30, 30, 0, 0], i64::MAX));
    }

    #[test]
    fn older_events_can_be_left_alone() {
        let out = plan(&ten_days(), 9, &[0; 6], 9 * DAY + 25, u64::MAX);
        assert_eq!(out.reach, [24, 24, 21, 0, 0, 0]);
    }

    #[test]
    fn what_a_provider_has_not_seen_is_not_cut() {
        let events = ten_days();
        let out = plan(&events, 0, &[0; 6], 100 * DAY, 10);
        assert_eq!(out.reach, [30, 9, 9, 9, 0, 0], "packed is fine, it loses nothing");
        assert!(out.next > 100 * DAY, "try again later, not at once");
    }
}
