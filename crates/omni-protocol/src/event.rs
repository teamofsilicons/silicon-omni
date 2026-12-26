//! Canonical superset event and content-block vocabulary.
//!
//! Every Omni session is persisted as an append-only JSONL sequence of [`Event`]s.
//! This vocabulary is intentionally small and closed: it captures the superset of
//! what all ACP harnesses emit, and Omni strips/transforms it down whenever a
//! conversation crosses provider boundaries.

use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const EVENT_SCHEMA_VERSION: u32 = 1;

/// Tool execution classification aligned with ACP `ToolKind`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ToolKind {
    Read,
    Edit,
    Delete,
    Move,
    Search,
    Execute,
    Think,
    Fetch,
    Mcp,
    #[default]
    Other,
}

/// File location referenced by a tool call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolLocation {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub line: Option<u32>,
}

/// Structured diff attached to a tool result.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDiff {
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub old_text: Option<String>,
    pub new_text: String,
}

/// Execution status of a tool call.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ToolStatus {
    #[default]
    Pending,
    InProgress,
    Completed,
    Failed,
}

/// One checklist item inside an agent plan update.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlanEntry {
    pub content: String,
    #[serde(default)]
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<String>,
}

/// Closed set of canonical content blocks across all harnesses.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Block {
    Text {
        text: String,
    },
    /// Large binary image stored in `~/.omni/blobs/<blob_id>` or inline base64.
    Image {
        mime_type: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        blob_id: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        data: Option<String>,
    },
    Resource {
        uri: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        mime_type: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        text: Option<String>,
    },
    /// Reasoning marker. Encrypted provider signatures are never stored or forged.
    Thought {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        summary: Option<String>,
        #[serde(default = "default_true")]
        redacted: bool,
    },
    ToolCall {
        call_id: String,
        name: String,
        #[serde(default)]
        kind: ToolKind,
        #[serde(default)]
        input: Value,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        locations: Vec<ToolLocation>,
    },
    ToolResult {
        call_id: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        status: ToolStatus,
        #[serde(default)]
        content: Vec<Block>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        diff: Option<ToolDiff>,
        #[serde(default)]
        is_error: bool,
    },
    Plan {
        entries: Vec<PlanEntry>,
    },
}

fn default_true() -> bool {
    true
}

impl Block {
    pub fn text(text: impl Into<String>) -> Self {
        Self::Text { text: text.into() }
    }

    pub fn kind_name(&self) -> &'static str {
        match self {
            Self::Text { .. } => "text",
            Self::Image { .. } => "image",
            Self::Resource { .. } => "resource",
            Self::Thought { .. } => "thought",
            Self::ToolCall { .. } => "tool_call",
            Self::ToolResult { .. } => "tool_result",
            Self::Plan { .. } => "plan",
        }
    }
}

/// Token / context usage recorded at turn completion.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnUsage {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cached_input_tokens: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_used: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context_size: Option<u64>,
}

/// Reason a turn ended.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TurnStopReason {
    #[default]
    EndTurn,
    MaxTokens,
    MaxTurnRequests,
    Refusal,
    Cancelled,
    InterruptedForInject,
    Error,
}

impl TurnStopReason {
    pub fn to_acp_stop_reason(&self) -> &'static str {
        match self {
            Self::EndTurn => "end_turn",
            Self::MaxTokens => "max_tokens",
            Self::MaxTurnRequests => "max_turn_requests",
            Self::Refusal => "refusal",
            Self::Cancelled | Self::InterruptedForInject => "cancelled",
            Self::Error => "end_turn",
        }
    }

    pub fn from_acp_stop_reason(s: &str) -> Self {
        match s {
            "end_turn" => Self::EndTurn,
            "max_tokens" => Self::MaxTokens,
            "max_turn_requests" => Self::MaxTurnRequests,
            "refusal" => Self::Refusal,
            "cancelled" => Self::Cancelled,
            _ => Self::EndTurn,
        }
    }
}

/// Canonical error categories used for diagnostics and automatic recovery.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    Auth,
    Limit,
    ContextLimit,
    Unavailable,
    Crash,
    Protocol,
}

/// Classify a provider error message into Omni's error taxonomy.
pub fn classify_error(text: &str) -> ErrorKind {
    let lowered = text.to_lowercase();
    let words: Vec<&str> = lowered
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    let has = |wanted: &[&str]| words.iter().any(|w| wanted.contains(w));
    let phrase = |wanted: &[&str]| words.windows(wanted.len()).any(|win| win == wanted);

    // Every provider says "this does not fit into the model" differently. Claude Code: "Prompt is
    // too long". Codex: "ran out of room in the model's context window".
    let about_context = ["window", "length", "size"].iter().any(|w| phrase(&["context", w]));
    let too_long = ["prompt", "input", "message", "conversation", "request", "entity", "payload"]
        .iter()
        .any(|what| {
            ["long", "large"].iter().any(|big| {
                phrase(&[what, "too", big]) || phrase(&[what, "is", "too", big])
            })
        });
    if too_long
        || has(&["contextwindowexceeded", "contextlengthexceeded"])
        || phrase(&["context", "limit"])
        || (about_context && has(&["exceed", "exceeds", "exceeded", "maximum", "room"]))
        || phrase(&["exceeds", "the", "maximum", "length"])
        || phrase(&["exceeds", "the", "maximum", "number", "of", "tokens"])
        || phrase(&["too", "many", "total", "text", "bytes"])
        || phrase(&["autocompact", "is", "thrashing"])
        || phrase(&["too", "large", "for", "the", "context"])
    {
        return ErrorKind::ContextLimit;
    }

    if has(&[
        "auth",
        "oauth",
        "authentication",
        "authorization",
        "unauthenticated",
        "unauthorized",
        "login",
        "signin",
        "401",
    ]) || lowered.contains("(-32000)") || phrase(&["sign", "in"])
        || phrase(&["not", "logged", "in"])
        || phrase(&["invalid", "api", "key"])
        || phrase(&["token", "expired"])
    {
        return ErrorKind::Auth;
    }

    // "You've hit your limit", but also "your weekly limit" or "your 5-hour limit".
    let hit_a_limit = words.windows(2).enumerate().any(|(at, pair)| {
        pair == ["hit", "your"] && words[at + 2..].iter().take(3).any(|word| *word == "limit")
    });
    if hit_a_limit || has(&["ratelimit", "ratelimits", "ratelimitexceeded", "usagelimitexceeded",
        "limited", "quota", "429"])
        || lowered.contains("(-32001)")
        || phrase(&["rate", "limit"])
        || phrase(&["usage", "limit"])
        || phrase(&["limit", "reached"])
        || phrase(&["too", "many", "requests"])
        || phrase(&["resource", "exhausted"])
        || phrase(&["insufficient", "credits"])
    {
        return ErrorKind::Limit;
    }

    if has(&["overload", "overloaded", "unavailable", "timeout", "500", "502", "503",
        "504", "econnreset", "econnrefused", "etimedout"])
        || phrase(&["timed", "out"])
        || phrase(&["connection", "refused"])
        || phrase(&["connection", "reset"])
        || phrase(&["network", "error"])
        || phrase(&["provider", "down"])
        || phrase(&["model", "not", "found"])
        || phrase(&["selected", "model"])
        || phrase(&["unrecognized", "model"])
        || phrase(&["invalid", "model"])
    {
        return ErrorKind::Unavailable;
    }

    ErrorKind::Crash
}

/// Bookkeeping metadata event sub-kinds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MetaKind {
    ConfigChanged,
    AccountSwitched,
    SessionBound,
    Seeded,
    Failover,
    Warning,
    Compacted,
}

/// The closed set of canonical event payloads in Omni.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum EventPayload {
    User {
        message_id: String,
        blocks: Vec<Block>,
        #[serde(default)]
        injected: bool,
    },
    Thought {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        summary: Option<String>,
        #[serde(default = "default_true")]
        redacted: bool,
    },
    Text {
        blocks: Vec<Block>,
    },
    ToolCall {
        call_id: String,
        name: String,
        #[serde(default)]
        kind: ToolKind,
        #[serde(default)]
        input: Value,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        locations: Vec<ToolLocation>,
    },
    ToolResult {
        call_id: String,
        #[serde(default)]
        name: String,
        #[serde(default)]
        status: ToolStatus,
        #[serde(default)]
        output: Vec<Block>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        diff: Option<ToolDiff>,
        #[serde(default)]
        is_error: bool,
    },
    Plan {
        entries: Vec<PlanEntry>,
    },
    TurnEnd {
        stop_reason: TurnStopReason,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        usage: Option<TurnUsage>,
    },
    Error {
        kind: ErrorKind,
        message: String,
        #[serde(default)]
        retryable: bool,
    },
    Meta {
        kind: MetaKind,
        message: String,
        #[serde(default, skip_serializing_if = "Value::is_null")]
        detail: Value,
    },
}

impl EventPayload {
    /// True if this event carries conversational content that a foreign provider
    /// needs to know when a session is seeded.
    pub fn is_history(&self) -> bool {
        matches!(
            self,
            Self::User { .. }
                | Self::Thought { .. }
                | Self::Text { .. }
                | Self::ToolCall { .. }
                | Self::ToolResult { .. }
                | Self::Plan { .. }
        )
    }

    pub fn type_name(&self) -> &'static str {
        match self {
            Self::User { .. } => "user",
            Self::Thought { .. } => "thought",
            Self::Text { .. } => "text",
            Self::ToolCall { .. } => "tool_call",
            Self::ToolResult { .. } => "tool_result",
            Self::Plan { .. } => "plan",
            Self::TurnEnd { .. } => "turn_end",
            Self::Error { .. } => "error",
            Self::Meta { .. } => "meta",
        }
    }
}

/// One durable canonical event committed to `~/.omni/sessions/<id>.jsonl`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Event {
    #[serde(default = "default_schema_version")]
    pub v: u32,
    pub seq: u64,
    pub turn: u64,
    pub at: String,
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plugin_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Opaque provider-native identities (e.g. native session/message/call IDs)
    /// retained for diagnosis without becoming portable semantics.
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pub native: Map<String, Value>,
    #[serde(flatten)]
    pub payload: EventPayload,
}

fn default_schema_version() -> u32 {
    EVENT_SCHEMA_VERSION
}

impl Event {
    pub fn new(
        seq: u64,
        turn: u64,
        session_id: impl Into<String>,
        payload: EventPayload,
    ) -> Self {
        Self {
            v: EVENT_SCHEMA_VERSION,
            seq,
            turn,
            at: Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            session_id: session_id.into(),
            account_id: None,
            plugin_id: None,
            model: None,
            native: Map::new(),
            payload,
        }
    }

    pub fn with_origin(
        mut self,
        account_id: impl Into<String>,
        plugin_id: impl Into<String>,
        model: impl Into<String>,
    ) -> Self {
        self.account_id = Some(account_id.into());
        self.plugin_id = Some(plugin_id.into());
        self.model = Some(model.into());
        self
    }

    pub fn is_history(&self) -> bool {
        self.payload.is_history()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_canonical_events_and_blocks() {
        let ev = Event::new(
            1,
            0,
            "sess_1",
            EventPayload::ToolCall {
                call_id: "c1".into(),
                name: "edit_file".into(),
                kind: ToolKind::Edit,
                input: serde_json::json!({"path": "src/button.tsx"}),
                locations: vec![ToolLocation {
                    path: "src/button.tsx".into(),
                    line: Some(12),
                }],
            },
        )
        .with_origin("claude-work", "claude-code", "claude-opus-4-6");

        let json = serde_json::to_string(&ev).unwrap();
        let back: Event = serde_json::from_str(&json).unwrap();
        assert_eq!(back, ev);
        assert!(back.is_history());
    }

    #[test]
    fn classifies_common_errors() {
        assert_eq!(classify_error("OAuth token expired (401)"), ErrorKind::Auth);
        assert_eq!(classify_error("429 Too Many Requests"), ErrorKind::Limit);
        assert_eq!(
            classify_error("context_window_exceeded: prompt is too long"),
            ErrorKind::ContextLimit
        );
        for text in [
            "Prompt is too long · automatic compaction failed",
            "prompt is too long: 215000 tokens > 200000 maximum",
            "input length and `max_tokens` exceed context limit: 190000 + 32000 > 200000",
            "Request too large (max 32MB). Double press esc to go back",
            "413 Payload Too Large",
            "Autocompact is thrashing: the context refilled to the limit within 3 turns of the previous compact, 3 times in a row.",
            "Prompt is too long · automatic compaction failed: You've hit your weekly limit · resets 6am (UTC)",
            "Codex ran out of room in the model's context window. Start a new thread or clear earlier history before retrying.",
            "Input exceeds the maximum length of 1048576 characters.",
            "Your input exceeds the context window of this model.",
            "This model's maximum context length is 128000 tokens.",
            "The input token count (1048577) exceeds the maximum number of tokens allowed (1048576).",
        ] {
            assert_eq!(classify_error(text), ErrorKind::ContextLimit, "{text}");
        }
        assert_ne!(classify_error("context deadline exceeded"), ErrorKind::ContextLimit);
        for text in [
            "You've hit your limit",
            "You've hit your weekly limit · resets 6am (UTC)",
            "You've hit your 5-hour limit",
            "You've hit your usage limit. Upgrade to Pro or try again at Jan 15th, 2027 5:00 PM.",
        ] {
            assert_eq!(classify_error(text), ErrorKind::Limit, "{text}");
        }
        assert_eq!(classify_error("upstream 503 overloaded"), ErrorKind::Unavailable);
        assert_eq!(classify_error("process panicked"), ErrorKind::Crash);
        assert_eq!(classify_error("Invalid API key"), ErrorKind::Auth);
        assert_eq!(classify_error("usageLimitExceeded"), ErrorKind::Limit);
        assert_eq!(classify_error("RESOURCE_EXHAUSTED"), ErrorKind::Limit);
        assert_eq!(classify_error("connection reset by peer"), ErrorKind::Unavailable);
    }
}
