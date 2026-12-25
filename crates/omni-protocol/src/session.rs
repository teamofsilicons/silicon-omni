//! Durable session configuration, target addressing, and per-account bindings.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Validate a custom Omni session ID.
///
/// Rules:
/// - 1..=128 ASCII characters
/// - Starts with an ASCII letter or digit
/// - Contains only ASCII letters, digits, `-`, `_`, `.`, or `@` (safe across macOS/Linux/Windows filenames)
/// - Must not contain `..` or end with `.`
pub fn validate_session_id(id: &str) -> Result<(), String> {
    if id.is_empty() {
        return Err("session ID must not be empty".into());
    }
    if id.len() > 128 {
        return Err(format!(
            "session ID `{id}` is too long ({} chars; max 128)",
            id.len()
        ));
    }
    let bytes = id.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() {
        return Err(format!(
            "invalid session ID `{id}`: must start with an ASCII letter or digit"
        ));
    }
    if bytes.ends_with(b".") {
        return Err(format!(
            "invalid session ID `{id}`: must not end with `.`"
        ));
    }
    if id.contains("..") {
        return Err(format!(
            "invalid session ID `{id}`: must not contain `..`"
        ));
    }
    if !bytes
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'@'))
    {
        return Err(format!(
            "invalid session ID `{id}`: allowed characters are letters, digits, `-`, `_`, `.`, `@`"
        ));
    }
    Ok(())
}

/// How a session's system prompt is applied to harnesses.
/// Defaults to [`SystemPromptMode::Overwrite`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SystemPromptMode {
    #[default]
    Overwrite,
    Append,
}

/// Session system prompt setting.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemPromptConfig {
    #[serde(default)]
    pub mode: SystemPromptMode,
    pub text: String,
}

/// How Omni handles southbound `session/request_permission` calls from harnesses.
/// Defaults to [`PermissionMode::AllowAll`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum PermissionMode {
    #[default]
    AllowAll,
    Forward,
    DenyAll,
}

/// How Omni handles a new prompt arriving while a turn is already running.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryMode {
    /// Cancel the running turn, then send the new prompt.
    #[default]
    Inject,
    /// Add the prompt to the running turn without stopping it. Falls back to [`Self::Inject`]
    /// when the plugin cannot steer or the steer fails.
    Steer,
    /// Wait for the running turn to finish, then send the new prompt.
    Queue,
}

/// MCP server definition passed through ACP `session/new` / `session/load`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpServerConfig {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub env: Vec<EnvPair>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub headers: Vec<HeaderPair>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub r#type: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EnvPair {
    pub name: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HeaderPair {
    pub name: String,
    pub value: String,
}

fn is_false(b: &bool) -> bool {
    !*b
}

/// Canonical model target selecting an Omni account + model (+ optional effort & fast mode).
///
/// Encoded as `<account_id>/<model_id>` in ACP `session/set_config_option`
/// (unambiguous because `account_id` never contains `/`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelTarget {
    pub account_id: String,
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(default, skip_serializing_if = "is_false")]
    pub fast_mode: bool,
}

impl ModelTarget {
    pub fn parse_spec(spec: &str) -> Result<Self, String> {
        let Some((account, model)) = spec.split_once('/') else {
            return Err(format!(
                "invalid model target `{spec}`: expected `<account_id>/<model_id>`"
            ));
        };
        if account.is_empty() || model.is_empty() {
            return Err(format!(
                "invalid model target `{spec}`: account and model must be non-empty"
            ));
        }
        Ok(Self {
            account_id: account.to_owned(),
            model: model.to_owned(),
            effort: None,
            fast_mode: false,
        })
    }

    pub fn to_spec(&self) -> String {
        format!("{}/{}", self.account_id, self.model)
    }
}

/// Inclusive range `[start, end]` of canonical sequence numbers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeqRange {
    pub start: u64,
    pub end: u64,
}

/// Per-account native session binding stored in `~/.omni/sessions/<id>.meta.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountBinding {
    pub account_id: String,
    pub plugin_id: String,
    /// Harness-native session identifier, once bound.
    pub native_session_id: String,
    /// Highest contiguous canonical `seq` known to this native session.
    #[serde(default)]
    pub synced_seq: u64,
    /// Ranges of canonical `seq`s that were originated by this binding itself,
    /// used to skip re-seeding events this provider already produced.
    #[serde(default)]
    pub originated_seqs: Vec<SeqRange>,
    /// Last updated RFC3339 timestamp.
    pub updated_at: String,
}

impl AccountBinding {
    pub fn record_originated(&mut self, seq: u64) {
        if let Some(last) = self.originated_seqs.last_mut() {
            if seq == last.end + 1 {
                last.end = seq;
                return;
            }
            if seq >= last.start && seq <= last.end {
                return;
            }
        }
        self.originated_seqs.push(SeqRange { start: seq, end: seq });
    }

    pub fn originated(&self, seq: u64) -> bool {
        self.originated_seqs
            .iter()
            .any(|r| seq >= r.start && seq <= r.end)
    }
}

/// Durable metadata stored alongside `~/.omni/sessions/<id>.jsonl`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMeta {
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub cwd: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPromptConfig>,
    #[serde(default)]
    pub permission_mode: PermissionMode,
    #[serde(default)]
    pub delivery_mode: DeliveryMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub active_target: Option<ModelTarget>,
    /// Ordered fallback `<account>/<model>` targets used automatically on retryable quota/rate/availability errors.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fallback_targets: Vec<ModelTarget>,
    /// Original ordered route selectors (canonical queries, work categories, or explicit targets)
    /// re-evaluated from the start on failure so newly available higher-priority models are tried first.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub route_chain: Vec<String>,
    #[serde(default)]
    pub mcp_servers: Vec<McpServerConfig>,
    /// Map from `account_id` -> native session binding + sync watermark.
    #[serde(default)]
    pub bindings: BTreeMap<String, AccountBinding>,
    /// Next canonical sequence number to allocate (starts at 1).
    #[serde(default = "default_next_seq")]
    pub next_seq: u64,
    /// Next turn index to allocate (starts at 0).
    #[serde(default)]
    pub next_turn: u64,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub extra: Value,
}

fn default_next_seq() -> u64 {
    1
}

/// Lightweight session summary returned by `_omni/sessions/list` and the dashboard.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummary {
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    pub cwd: String,
    pub created_at: String,
    pub updated_at: String,
    pub active_target: Option<ModelTarget>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fallback_targets: Vec<ModelTarget>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub route_chain: Vec<String>,
    pub event_count: u64,
    pub turn_count: u64,
    pub bound_accounts: Vec<String>,
    pub busy: bool,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_model_target_with_slashes_and_colons() {
        let target =
            ModelTarget::parse_spec("opencode-main/openrouter/anthropic/claude-sonnet-4:free")
                .unwrap();
        assert_eq!(target.account_id, "opencode-main");
        assert_eq!(target.model, "openrouter/anthropic/claude-sonnet-4:free");
        assert_eq!(
            target.to_spec(),
            "opencode-main/openrouter/anthropic/claude-sonnet-4:free"
        );
    }

    #[test]
    fn coalesces_originated_seq_ranges() {
        let mut binding = AccountBinding {
            account_id: "claude-1".into(),
            plugin_id: "claude-code".into(),
            native_session_id: "ns-1".into(),
            synced_seq: 0,
            originated_seqs: Vec::new(),
            updated_at: "2026-01-01T00:00:00Z".into(),
        };
        binding.record_originated(1);
        binding.record_originated(2);
        binding.record_originated(3);
        binding.record_originated(10);
        assert_eq!(binding.originated_seqs.len(), 2);
        assert!(binding.originated(2));
        assert!(!binding.originated(5));
        assert!(binding.originated(10));
    }

    #[test]
    fn validates_custom_session_ids() {
        assert!(validate_session_id("alice").is_ok());
        assert!(validate_session_id("alice-archive-2026-11-25").is_ok());
        assert!(validate_session_id("user.name@company.com").is_ok());
        assert!(validate_session_id("sess_01a20f237d4b73bdb44137dcfd2c4ef9").is_ok());

        assert!(validate_session_id("").is_err());
        assert!(validate_session_id("-leading-dash").is_err());
        assert!(validate_session_id(".hidden").is_err());
        assert!(validate_session_id("bad/slash").is_err());
        assert!(validate_session_id("bad..traversal").is_err());
        assert!(validate_session_id("trailing.").is_err());
        assert!(validate_session_id("has space").is_err());
    }
}
