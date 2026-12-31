//! Agent Client Protocol (ACP) v1 wire definitions and `_omni/*` extension methods.
//!
//! Field names match the official ACP v1 JSON-RPC 2.0 specification verified against
//! live `agy acp` and `opencode acp` implementations.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::event::{PlanEntry, ToolDiff, ToolKind, ToolLocation, ToolStatus, TurnUsage};
use crate::session::{DeliveryMode, McpServerConfig, PermissionMode, SystemPromptConfig};
use crate::storage::SessionStorageOptions;

pub const ACP_PROTOCOL_VERSION: u32 = 1;

/// Standard ACP v1 JSON-RPC method names.
pub mod acp_method {
    pub const INITIALIZE: &str = "initialize";
    pub const AUTHENTICATE: &str = "authenticate";
    pub const SESSION_NEW: &str = "session/new";
    pub const SESSION_LOAD: &str = "session/load";
    pub const SESSION_PROMPT: &str = "session/prompt";
    pub const SESSION_CANCEL: &str = "session/cancel";
    pub const SESSION_SET_CONFIG_OPTION: &str = "session/set_config_option";
    pub const SESSION_UPDATE: &str = "session/update";
    pub const SESSION_REQUEST_PERMISSION: &str = "session/request_permission";
}

/// Omni ACP extension methods (reserved `_` prefix per ACP extensibility spec).
pub mod omni_method {
    pub const HEALTH: &str = "_omni/health";
    pub const SUBSCRIBE: &str = "_omni/subscribe";
    pub const EVENT: &str = "_omni/event";
    pub const PLUGINS_LIST: &str = "_omni/plugins/list";
    pub const PLUGINS_INSTALL: &str = "_omni/plugins/install";
    pub const PLUGINS_REMOVE: &str = "_omni/plugins/remove";
    pub const PLUGINS_ACTIONS: &str = "_omni/plugins/actions";
    pub const PLUGINS_RUN_ACTION: &str = "_omni/plugins/run_action";
    pub const ACCOUNTS_LIST: &str = "_omni/accounts/list";
    pub const ACCOUNTS_CREATE: &str = "_omni/accounts/create";
    pub const ACCOUNTS_DELETE: &str = "_omni/accounts/delete";
    pub const ACCOUNTS_RECOMMEND: &str = "_omni/accounts/recommend";
    pub const AUTH_METHODS: &str = "_omni/auth/methods";
    pub const AUTH_STATUS: &str = "_omni/auth/status";
    pub const AUTH_START: &str = "_omni/auth/start";
    pub const AUTH_SUBMIT: &str = "_omni/auth/submit";
    pub const AUTH_LOGOUT: &str = "_omni/auth/logout";
    pub const LIMITS_GET: &str = "_omni/limits/get";
    pub const MODELS_LIST: &str = "_omni/models/list";
    pub const MODELS_CATALOG: &str = "_omni/models/catalog";
    pub const SESSIONS_LIST: &str = "_omni/sessions/list";
    pub const SESSIONS_INSPECT: &str = "_omni/sessions/inspect";
    pub const SESSIONS_DELETE: &str = "_omni/sessions/delete";
    pub const SESSIONS_FORK: &str = "_omni/sessions/fork";
    pub const SESSIONS_RENAME: &str = "_omni/sessions/rename";
    pub const SESSIONS_WARM: &str = "_omni/sessions/warm";
    pub const SESSIONS_ARCHIVE: &str = "_omni/sessions/archive";
    pub const SESSIONS_UNARCHIVE: &str = "_omni/sessions/unarchive";
    pub const SESSIONS_STORAGE: &str = "_omni/sessions/storage";
    pub const SESSION_INJECT: &str = "_omni/session/inject";
    pub const TRACES_LIST: &str = "_omni/traces/list";
    pub const FS_LIST_DIRS: &str = "_omni/fs/list_dirs";
    pub const STORAGE_GET: &str = "_omni/storage/get";
    pub const STORAGE_SET: &str = "_omni/storage/set";
    pub const STORAGE_APPLY: &str = "_omni/storage/apply";
    pub const STORAGE_UNPACK: &str = "_omni/storage/unpack";
    pub const METRICS: &str = "_omni/metrics";
    pub const DAEMON_SLEEP: &str = "_omni/daemon/sleep";
    pub const ROUTING_GET: &str = "_omni/routing/get";
    pub const ROUTING_UPDATE: &str = "_omni/routing/update";
    pub const ROUTING_RESOLVE: &str = "_omni/routing/resolve";
    pub const ROUTING_SYNC: &str = "_omni/routing/sync";
    pub const ROUTING_RESET_CATEGORY: &str = "_omni/routing/reset_category";
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImplementationInfo {
    pub name: String,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InitializeParams {
    pub protocol_version: u32,
    #[serde(default)]
    pub client_capabilities: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_info: Option<ImplementationInfo>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitializeResult {
    pub protocol_version: u32,
    pub agent_capabilities: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub agent_info: Option<ImplementationInfo>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub auth_methods: Vec<Value>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

/// Optional Omni-specific session parameters passed via `session/new._meta.omni`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct OmniSessionOptions {
    /// Explicit session ID to create (if omitted, Omni generates a UUIDv7).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    /// Optional human-readable title for the session.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    /// Target model: explicit `<account_id>/<model_id>`, canonical query (`claude/opus/>4.5/high/fast`),
    /// or work category (`design`, `code`, `research`, `fast`, `economy`, `open-weight`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    /// Ordered preference/fallback list of model queries, categories, or explicit `<account>/<model>` specs.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub models: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    /// Enable high-speed priority tier where supported by the target model.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast_mode: Option<bool>,
    /// Ordered fallback `<account_id>/<model_id>` targets used on retryable quota/rate/availability errors.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fallback_targets: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPromptConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub permission_mode: Option<PermissionMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub delivery_mode: Option<DeliveryMode>,
    /// How this session is stored: `profile`, `role` (`main`, `subagent`, `job`) and `pin`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub storage: Option<SessionStorageOptions>,
}

/// ACP `systemPrompt` field on `session/new` (supports either string or `{ mode, text }`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AcpSystemPromptParam {
    Plain(String),
    Config(SystemPromptConfig),
}

impl AcpSystemPromptParam {
    pub fn into_config(self) -> SystemPromptConfig {
        match self {
            Self::Plain(text) => SystemPromptConfig {
                mode: Default::default(),
                text,
            },
            Self::Config(cfg) => cfg,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionNewParams {
    pub cwd: String,
    #[serde(default)]
    pub mcp_servers: Vec<McpServerConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<AcpSystemPromptParam>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigOptionChoice {
    pub value: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionConfigOption {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    #[serde(rename = "type")]
    pub option_type: String,
    pub current_value: String,
    #[serde(default)]
    pub options: Vec<ConfigOptionChoice>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionNewResult {
    pub session_id: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub config_options: Vec<SessionConfigOption>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLoadParams {
    pub session_id: String,
    pub cwd: String,
    #[serde(default)]
    pub mcp_servers: Vec<McpServerConfig>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLoadResult {
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub config_options: Vec<SessionConfigOption>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

/// Standard ACP content block carried inside `session/prompt` and `session/update`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AcpContentBlock {
    Text {
        text: String,
    },
    Image {
        #[serde(rename = "mimeType")]
        mime_type: String,
        data: String,
    },
    Resource {
        resource: AcpResource,
    },
    ResourceLink {
        uri: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        #[serde(default, rename = "mimeType", skip_serializing_if = "Option::is_none")]
        mime_type: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AcpResource {
    pub uri: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mime_type: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionPromptParams {
    pub session_id: String,
    pub prompt: Vec<AcpContentBlock>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionPromptResult {
    pub stop_reason: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub usage: Option<TurnUsage>,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionCancelParams {
    pub session_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSetConfigOptionParams {
    pub session_id: String,
    pub config_id: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSetConfigOptionResult {
    pub config_options: Vec<SessionConfigOption>,
}

/// Notification payload for `session/update`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUpdateParams {
    pub session_id: String,
    pub update: AcpSessionUpdate,
    #[serde(default, rename = "_meta", skip_serializing_if = "Option::is_none")]
    pub meta: Option<Value>,
}

/// Tool call content entry inside ACP `tool_call` / `tool_call_update`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AcpToolCallContent {
    Content {
        content: AcpContentBlock,
    },
    Diff {
        path: String,
        #[serde(default, rename = "oldText", skip_serializing_if = "Option::is_none")]
        old_text: Option<String>,
        #[serde(rename = "newText")]
        new_text: String,
    },
    Terminal {
        #[serde(rename = "terminalId")]
        terminal_id: String,
    },
}

/// Core variants of ACP `session/update.update`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "sessionUpdate", rename_all = "snake_case")]
pub enum AcpSessionUpdate {
    UserMessageChunk {
        content: AcpContentBlock,
    },
    AgentMessageChunk {
        content: AcpContentBlock,
    },
    AgentThoughtChunk {
        content: AcpContentBlock,
    },
    ToolCall {
        #[serde(rename = "toolCallId")]
        tool_call_id: String,
        title: String,
        #[serde(default)]
        kind: ToolKind,
        #[serde(default)]
        status: ToolStatus,
        #[serde(default, rename = "rawInput", skip_serializing_if = "Value::is_null")]
        raw_input: Value,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        locations: Vec<ToolLocation>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        content: Vec<AcpToolCallContent>,
    },
    ToolCallUpdate {
        #[serde(rename = "toolCallId")]
        tool_call_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        kind: Option<ToolKind>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        status: Option<ToolStatus>,
        #[serde(default, rename = "rawInput", skip_serializing_if = "Option::is_none")]
        raw_input: Option<Value>,
        #[serde(default, rename = "rawOutput", skip_serializing_if = "Option::is_none")]
        raw_output: Option<Value>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        locations: Option<Vec<ToolLocation>>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        content: Option<Vec<AcpToolCallContent>>,
    },
    Plan {
        entries: Vec<PlanEntry>,
    },
    ConfigOptionUpdate {
        #[serde(rename = "configOptions")]
        config_options: Vec<SessionConfigOption>,
    },
    UsageUpdate {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        used: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        size: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        usage: Option<TurnUsage>,
    },
    /// Catch-all for vendor/draft updates Omni still forwards transparently.
    #[serde(other)]
    Other,
}

/// Request sent from an ACP agent to the client when requesting tool permission.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestPermissionParams {
    pub session_id: String,
    pub tool_call: Value,
    pub options: Vec<PermissionOption>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PermissionOption {
    pub option_id: String,
    pub name: String,
    pub kind: String, // "allow_once" | "allow_always" | "reject_once" | "reject_always"
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestPermissionResult {
    pub outcome: PermissionOutcome,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum PermissionOutcome {
    Selected {
        #[serde(rename = "optionId")]
        option_id: String,
    },
    Cancelled,
}

/// Helper converting ACP tool call content into canonical blocks + optional diff.
pub fn acp_tool_content_to_blocks(
    items: &[AcpToolCallContent],
) -> (Vec<crate::event::Block>, Option<ToolDiff>) {
    let mut blocks = Vec::new();
    let mut diff = None;
    for item in items {
        match item {
            AcpToolCallContent::Content { content } => {
                blocks.push(acp_block_to_canonical(content));
            }
            AcpToolCallContent::Diff {
                path,
                old_text,
                new_text,
            } => {
                diff = Some(ToolDiff {
                    path: path.clone(),
                    old_text: old_text.clone(),
                    new_text: new_text.clone(),
                });
            }
            AcpToolCallContent::Terminal { terminal_id } => {
                blocks.push(crate::event::Block::Text {
                    text: format!("[terminal:{terminal_id}]"),
                });
            }
        }
    }
    (blocks, diff)
}

pub fn acp_block_to_canonical(block: &AcpContentBlock) -> crate::event::Block {
    match block {
        AcpContentBlock::Text { text } => crate::event::Block::Text { text: text.clone() },
        AcpContentBlock::Image { mime_type, data } => crate::event::Block::Image {
            mime_type: mime_type.clone(),
            blob_id: None,
            data: Some(data.clone()),
        },
        AcpContentBlock::Resource { resource } => crate::event::Block::Resource {
            uri: resource.uri.clone(),
            mime_type: resource.mime_type.clone(),
            text: resource.text.clone(),
        },
        AcpContentBlock::ResourceLink {
            uri,
            mime_type,
            name,
        } => crate::event::Block::Resource {
            uri: uri.clone(),
            mime_type: mime_type.clone(),
            text: name.clone(),
        },
    }
}

pub fn canonical_block_to_acp(block: &crate::event::Block) -> Option<AcpContentBlock> {
    match block {
        crate::event::Block::Text { text } => Some(AcpContentBlock::Text { text: text.clone() }),
        crate::event::Block::Image {
            mime_type, data, ..
        } => data.as_ref().map(|d| AcpContentBlock::Image {
            mime_type: mime_type.clone(),
            data: d.clone(),
        }),
        crate::event::Block::Resource {
            uri,
            mime_type,
            text,
        } => Some(AcpContentBlock::Resource {
            resource: AcpResource {
                uri: uri.clone(),
                mime_type: mime_type.clone(),
                text: text.clone(),
            },
        }),
        _ => None,
    }
}
