//! Schema-driven multi-account and multi-slot authentication types.
//!
//! Every plugin declares the auth slots and interactive steps it needs (API key
//! forms, browser OAuth redirects, device codes, or terminal fallback) so the
//! dashboard UI, CLI, and ACP clients can authenticate any plugin uniformly.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Overall authentication status of a slot or account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum AuthStatus {
    Authenticated,
    Expired,
    #[default]
    Unauthenticated,
}

/// Kind of authentication method advertised by a plugin.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuthMethodKind {
    #[serde(rename = "oauth")]
    OAuth,
    ApiKey,
    DeviceCode,
    LocalEndpoint,
    Terminal,
    Custom,
}

/// One auth method advertised by a plugin (e.g. Claude OAuth, OpenRouter API key, Ollama URL).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthMethodDescriptor {
    /// Logical provider slot inside the plugin (e.g. "anthropic", "openai", "openrouter", "ollama").
    pub slot: String,
    /// Stable method identifier within that slot (e.g. "oauth", "api_key", "local").
    pub method_id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub kind: AuthMethodKind,
}

/// Auth status for one credential slot inside an account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSlotStatus {
    pub slot: String,
    pub status: AuthStatus,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub method_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identity: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/// Aggregated auth status returned by a plugin for one account.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AccountAuthReport {
    pub status: AuthStatus,
    #[serde(default)]
    pub slots: Vec<AuthSlotStatus>,
}

/// Input field type inside an [`AuthStep::Form`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum FormFieldKind {
    #[default]
    Text,
    Secret,
    Url,
    Select,
}

/// Selectable option for [`FormFieldKind::Select`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectOption {
    pub value: String,
    pub label: String,
}

/// Field schema for a dynamic auth form rendered by the dashboard or CLI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FormField {
    pub name: String,
    pub label: String,
    #[serde(default)]
    pub kind: FormFieldKind,
    #[serde(default = "default_true")]
    pub required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_value: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub options: Vec<SelectOption>,
}

fn default_true() -> bool {
    true
}

/// How an OAuth browser login returns its authorization code.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum OAuthCallback {
    /// Local HTTP callback server already listening (e.g. plugin or harness listener).
    /// Clients automatically poll `auth/submit` with `{ "poll": true }` every `poll_interval_ms`
    /// and may also allow pasting the redirect URL or code when `paste_prompt` is present.
    LocalRedirect {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        redirect_uri: Option<String>,
        #[serde(default = "default_oauth_poll_ms")]
        poll_interval_ms: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        paste_prompt: Option<String>,
    },
    /// User pastes the redirect URL or authorization code back into Omni.
    /// When `poll_interval_ms` is present, the client also auto-polls for automatic completion.
    PasteCode {
        prompt: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        placeholder: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        poll_interval_ms: Option<u64>,
    },
}

/// Interactive step returned by `auth/start` and `auth/submit`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AuthStep {
    Form {
        step_id: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        description: Option<String>,
        fields: Vec<FormField>,
    },
    #[serde(rename = "oauth")]
    OAuth {
        step_id: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        description: Option<String>,
        authorize_url: String,
        callback: OAuthCallback,
    },
    DeviceCode {
        step_id: String,
        title: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        description: Option<String>,
        verification_uri: String,
        user_code: String,
        #[serde(default = "default_poll_ms")]
        poll_interval_ms: u64,
    },
    Terminal {
        step_id: String,
        title: String,
        command: String,
        #[serde(default)]
        args: Vec<String>,
        instructions: String,
    },
    Done {
        status: AuthStatus,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        identity: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        message: Option<String>,
    },
}

fn default_oauth_poll_ms() -> u64 {
    1500
}

fn default_poll_ms() -> u64 {
    2500
}

/// Stored metadata for one user-created Omni Account (isolated instance of a plugin).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountRecord {
    /// Slug identifier (e.g. `codex-work`, `claude-1`, `opencode-main`). Never contains `/`.
    pub id: String,
    pub plugin_id: String,
    pub label: String,
    pub created_at: String,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub metadata: Value,
}

/// Validate an account ID slug (`[a-z0-9][a-z0-9_-]{0,63}`, never contains `/`).
pub fn is_valid_account_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_account_id_slugs() {
        assert!(is_valid_account_id("codex-work"));
        assert!(is_valid_account_id("claude_1"));
        assert!(is_valid_account_id("opencode-main"));
        assert!(!is_valid_account_id(""));
        assert!(!is_valid_account_id("codex/work"));
        assert!(!is_valid_account_id("-bad"));
        assert!(!is_valid_account_id("BadCaps"));
    }

    #[test]
    fn serializes_oauth_tag_without_underscore() {
        let step = AuthStep::OAuth {
            step_id: "s1".into(),
            title: "Sign in".into(),
            description: None,
            authorize_url: "https://example.com/auth".into(),
            callback: OAuthCallback::LocalRedirect {
                redirect_uri: Some("http://localhost:1455/auth/callback".into()),
                poll_interval_ms: 1500,
                paste_prompt: None,
            },
        };
        let v = serde_json::to_value(&step).unwrap();
        assert_eq!(v["kind"], "oauth");
        assert_eq!(v["callback"]["mode"], "local_redirect");
        assert_eq!(serde_json::to_value(AuthMethodKind::OAuth).unwrap(), "oauth");
    }
}
