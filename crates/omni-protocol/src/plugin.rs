//! Out-of-process plugin manifest (`plugin.toml`) and Plugin Control Protocol types.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::auth::{AccountAuthReport, AuthMethodDescriptor, AuthStep, FormField};
use crate::event::Block;
use crate::limits::{PlanInfo, QuotaMeter};
use crate::session::{McpServerConfig, PermissionMode, SystemPromptConfig};
use crate::storage::StorageLayout;

pub const PLUGIN_PROTOCOL_VERSION: u32 = 1;

/// Plugin Control Protocol JSON-RPC method names.
pub mod pcp_method {
    pub const PING: &str = "plugin/ping";
    pub const HEALTH: &str = "plugin/health";
    pub const INSTALL_HARNESS: &str = "plugin/install_harness";
    pub const ACTIONS: &str = "plugin/actions";
    pub const RUN_ACTION: &str = "plugin/run_action";
    pub const AUTH_METHODS: &str = "auth/methods";
    pub const AUTH_STATUS: &str = "auth/status";
    pub const AUTH_START: &str = "auth/start";
    pub const AUTH_SUBMIT: &str = "auth/submit";
    pub const AUTH_LOGOUT: &str = "auth/logout";
    pub const LIMITS_GET: &str = "limits/get";
    pub const MODELS_LIST: &str = "models/list";
    pub const PREPARE_SPAWN: &str = "session/prepare_spawn";
    pub const TRANSFORM_BLOCKS: &str = "session/transform_blocks";
    pub const SEED: &str = "session/seed";
    pub const DISCARD: &str = "session/discard";
    pub const STEER: &str = "session/steer";
}

/// How credentials/state are isolated for a plugin.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum IsolationMode {
    /// Plugin stores all credentials/config under the per-account `account_dir`
    /// passed by Omni (enables unlimited concurrent accounts).
    #[default]
    AccountDir,
    /// Underlying CLI forces credentials into OS `$HOME` (at most one active account).
    SystemHome,
}

/// Feature flags advertised in `plugin.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct PluginCapabilities {
    pub multi_account: bool,
    pub multi_auth_slots: bool,
    pub system_prompt_override: bool,
    pub mid_turn_steer: bool,
    pub native_seed: bool,
    pub custom_block_transform: bool,
    pub limits: bool,
}

/// Harness metadata inside `plugin.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct HarnessMeta {
    pub binary: Option<String>,
    pub install_hint: Option<String>,
}

/// Deserialized representation of `~/.omni/plugins/<id>/plugin.toml`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    #[serde(default = "default_plugin_protocol_version")]
    pub protocol_version: u32,
    /// Path (relative to the plugin directory or absolute) of the executable entrypoint.
    pub entrypoint: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub isolation: IsolationMode,
    #[serde(default)]
    pub capabilities: PluginCapabilities,
    #[serde(default)]
    pub harness: HarnessMeta,
    /// Where the provider keeps its files in the account's folder.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub storage: Option<StorageLayout>,
}

fn default_plugin_protocol_version() -> u32 {
    PLUGIN_PROTOCOL_VERSION
}

/// Lightweight liveness response returned by `plugin/ping` while Omni is active.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginPong {
    pub pong: bool,
    #[serde(default)]
    pub uptime_secs: u64,
}

/// Runtime health check returned by `plugin/health`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginHealth {
    pub ready: bool,
    pub harness_installed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub harness_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub harness_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    /// Provider-recommended TTL (seconds) for caching this health reading while Omni is active.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_ttl_secs: Option<u64>,
}

/// Canonical model-agnostic thinking effort scale across all Omni providers.
pub const CANONICAL_EFFORTS: [&str; 6] = ["none", "low", "medium", "high", "xhigh", "max"];

/// Per-level thinking-effort capability and deterministic fallback for one model.
///
/// Lets any client present a single model-agnostic selector (`none`..`max`) while
/// knowing upfront whether each step is natively supported or what effective level
/// the provider will fall back to when that step is requested.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffortFallbackEntry {
    /// Canonical requested effort: `"none" | "low" | "medium" | "high" | "xhigh" | "max"`.
    pub requested: String,
    /// True if this model/provider natively honors `requested` without fallback.
    pub supported: bool,
    /// Canonical effective effort the model will actually run at.
    pub effective: String,
    /// Optional harness-native value passed on the wire (e.g. `"off"`, `"minimal"`, `"xhigh"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_value: Option<String>,
    /// Optional short human explanation shown in UI tooltips when falling back.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

fn canonical_effort_rank(level: &str) -> usize {
    match level {
        "none" | "off" => 0,
        "minimal" | "low" => 1,
        "medium" => 2,
        "high" => 3,
        "xhigh" => 4,
        "max" => 5,
        _ => 2,
    }
}

/// Build a deterministic 6-entry canonical effort fallback table for any model.
///
/// - `supported_levels`: subset of `["low", "medium", "high", "xhigh", "max"]` natively supported.
/// - `supports_thinking_off`: true if `"none"` (no thinking) is natively supported.
/// - `native_off`: optional native wire value for `"none"` (e.g. `Some("off")` for Pi).
/// - `native_none_fallback`: optional `(native_value, note)` override when `"none"` is NOT supported
///   (e.g. OpenCode passes `"minimal"` when `"none"` is requested on a reasoning model).
/// - `fallback_note`: optional custom note for unsupported steps.
pub fn build_effort_map(
    supported_levels: &[&str],
    supports_thinking_off: bool,
    native_off: Option<&str>,
    native_none_fallback: Option<(&str, &str)>,
    fallback_note: Option<&str>,
) -> Vec<EffortFallbackEntry> {
    let mut allowed: Vec<&str> = Vec::new();
    if supports_thinking_off {
        allowed.push("none");
    }
    for &lvl in &CANONICAL_EFFORTS[1..] {
        if supported_levels.contains(&lvl) {
            allowed.push(lvl);
        }
    }
    // If nothing was declared (non-thinking model), only `"none"` is effective.
    if allowed.is_empty() {
        allowed.push("none");
    }

    let mut out = Vec::with_capacity(CANONICAL_EFFORTS.len());
    for &req in &CANONICAL_EFFORTS {
        if allowed.contains(&req) {
            let native = if req == "none" {
                native_off.map(ToOwned::to_owned)
            } else {
                Some(req.to_owned())
            };
            out.push(EffortFallbackEntry {
                requested: req.to_owned(),
                supported: true,
                effective: req.to_owned(),
                native_value: native,
                note: None,
            });
            continue;
        }

        let req_rank = canonical_effort_rank(req);
        // Prefer nearest lower supported tier (avoid silently overspending); if none lower,
        // pick the lowest supported tier above (e.g. `none` -> `low` when thinking cannot be disabled).
        let effective = allowed
            .iter()
            .rev()
            .find(|&&lvl| canonical_effort_rank(lvl) <= req_rank)
            .or_else(|| allowed.first())
            .copied()
            .unwrap_or("none");

        let (native_value, note) = if req == "none"
            && let Some((nat, custom_note)) = native_none_fallback
        {
            (Some(nat.to_owned()), Some(custom_note.to_owned()))
        } else {
            let nat = if effective == "none" {
                native_off.map(ToOwned::to_owned)
            } else {
                Some(effective.to_owned())
            };
            let msg = if let Some(n) = fallback_note {
                n.to_owned()
            } else if allowed.len() == 1 && allowed[0] == "none" {
                "Model does not support thinking".to_owned()
            } else if req == "none" {
                format!("Thinking cannot be disabled on this model; uses {effective}")
            } else {
                format!("Not supported on this model; falls back to {effective}")
            };
            (nat, Some(msg))
        };

        out.push(EffortFallbackEntry {
            requested: req.to_owned(),
            supported: false,
            effective: effective.to_owned(),
            native_value,
            note,
        });
    }
    out
}

/// Resolve a requested canonical effort against a model's `effort_map`.
pub fn resolve_effort_entry<'a>(
    effort_map: &'a [EffortFallbackEntry],
    requested: &str,
) -> Option<&'a EffortFallbackEntry> {
    let lower = requested.trim().to_lowercase();
    let norm = match lower.as_str() {
        "off" | "none" => "none",
        "minimal" | "low" => "low",
        "medium" => "medium",
        "high" => "high",
        "xhigh" => "xhigh",
        "max" => "max",
        other => other,
    };
    effort_map.iter().find(|e| e.requested == norm)
}

/// Model descriptor returned by `models/list`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelDescriptor {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub efforts: Vec<String>,
    /// Per-level capability & deterministic fallback map for `none | low | medium | high | xhigh | max`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub effort_map: Vec<EffortFallbackEntry>,
    #[serde(default)]
    pub supports_vision: bool,
    #[serde(default)]
    pub supports_thinking: bool,
    /// True if this model supports higher-speed priority inference (e.g. Claude Fast Mode, Codex `service_tier="fast"`).
    #[serde(default)]
    pub supports_fast_mode: bool,
    /// Optional tooltip/pricing note shown alongside the Fast Mode toggle.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fast_mode_note: Option<String>,
}

/// Process launch specification returned by `session/prepare_spawn`.
///
/// Omni spawns this command directly and speaks standard ACP JSON-RPC 2.0 over its
/// stdin/stdout (no proxy hop required when the harness speaks native ACP).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnSpec {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub env: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    /// True if `system_prompt` was already applied at process/config level (so Omni
    /// does not need to emit an unsupported-override warning).
    #[serde(default)]
    pub system_prompt_applied: bool,
    /// Optional model string to pass via ACP `session/set_config_option` after session creation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acp_model_config_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acp_model_value: Option<String>,
    /// Optional effort config option to apply via ACP after session creation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acp_effort_config_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub acp_effort_value: Option<String>,
    /// Optional warning message if a requested setting had to degrade gracefully.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

/// Request params for `session/prepare_spawn`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrepareSpawnParams {
    pub account_id: String,
    pub account_dir: String,
    pub session_id: String,
    pub cwd: String,
    pub model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(default)]
    pub fast_mode: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPromptConfig>,
    #[serde(default)]
    pub permission_mode: PermissionMode,
    #[serde(default)]
    pub mcp_servers: Vec<McpServerConfig>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_session_id: Option<String>,
}

/// One canonical history item (role + block) handed to `session/transform_blocks`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransformBlockInput {
    pub seq: u64,
    pub turn: u64,
    pub role: String, // "user" | "assistant" | "tool"
    pub block: Block,
}

/// Result of transforming one block via a plugin's optional `session/transform_blocks` hook.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum TransformedBlock {
    /// Plugin produced a target-specific representation (either structured JSON or text).
    Native { payload: Value },
    /// Plugin explicitly requests dropping this block (e.g. unsupported encrypted thinking).
    Drop,
    /// Ask Omni to apply its built-in canonical text stripper/fallback for this block.
    Fallback,
}

/// Request params for `session/transform_blocks`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransformBlocksParams {
    pub account_dir: String,
    pub target_model: String,
    pub items: Vec<TransformBlockInput>,
}

/// Response from `session/transform_blocks`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransformBlocksResult {
    pub items: Vec<TransformedBlock>,
}

/// One prepared seed entry produced by Omni's transformation pipeline.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedEntry {
    pub seq: u64,
    pub turn: u64,
    pub role: String,
    /// Rendered portable text (always populated for fallback/preamble compatibility).
    pub text: String,
    /// Optional plugin-transformed native payload from `session/transform_blocks`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_payload: Option<Value>,
}

/// Request params for `session/seed`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeedSessionParams {
    pub account_dir: String,
    pub cwd: String,
    pub omni_session_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub native_session_id: Option<String>,
    pub model: String,
    /// Harnesses that create a new thread during import need instructions before the first item.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub system_prompt: Option<SystemPromptConfig>,
    pub entries: Vec<SeedEntry>,
}

/// Request params for `session/discard`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscardSessionParams {
    pub account_dir: String,
    pub cwd: String,
    pub native_session_id: String,
    /// More conversations to delete in the same go. A plugin that knows this field answers with
    /// [`DiscardSessionResult::all`].
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub also: Vec<String>,
}

/// Answer to `session/discard`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct DiscardSessionResult {
    /// True if `native_session_id` was there and is deleted.
    pub discarded: bool,
    /// Every ID of the request that is gone now, deleted or never there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub all: Option<Vec<String>>,
}

/// How the seeded history was (or should be) delivered to the harness.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "strategy", rename_all = "snake_case")]
pub enum SeedSessionResult {
    /// Plugin wrote/injected directly into its native session store; Omni can `session/load` it.
    Native { native_session_id: String },
    /// Plugin declined native seeding; Omni should prepend rendered history to the next prompt.
    Preamble {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        custom_preamble: Option<String>,
    },
}

/// Request params for `auth/status`, `limits/get`, `models/list`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountDirParams {
    pub account_dir: String,
    /// When true, bypass any plugin-internal cache and query the upstream provider freshly.
    #[serde(default)]
    pub force: bool,
}

/// Request params for `auth/start`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthStartParams {
    pub account_dir: String,
    pub slot: String,
    pub method_id: String,
}

/// Request params for `auth/submit`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthSubmitParams {
    pub account_dir: String,
    pub step_id: String,
    pub payload: Value,
}

/// Request params for `auth/logout`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthLogoutParams {
    pub account_dir: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
}

/// Request params for optional `session/steer`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteerParams {
    pub account_dir: String,
    pub native_session_id: String,
    pub blocks: Vec<Block>,
}

/// Convenience wrappers for RPC results.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthMethodsResult {
    pub methods: Vec<AuthMethodDescriptor>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitsGetResult {
    pub authenticated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<PlanInfo>,
    pub meters: Vec<QuotaMeter>,
    /// Provider-recommended TTL (seconds) describing how long this usage/limits reading stays fresh.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_ttl_secs: Option<u64>,
}

/// Hint describing an open/arbitrary custom model namespace accepted by an account
/// (e.g. OpenRouter public/private/variant slugs, custom endpoints, or local Ollama tags).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CustomModelHint {
    /// Namespace prefix prepended when the user types a bare slug (e.g. `"openrouter/"`, `"ollama/"`),
    /// or `""` when bare model IDs are accepted directly.
    #[serde(default)]
    pub prefix: String,
    /// Human-readable label shown in model pickers (e.g. `"OpenRouter"`).
    pub label: String,
    /// Example placeholder shown in custom-model input fields (e.g. `"openrouter/org/private-model"`).
    pub placeholder: String,
    /// Optional auth slot ID this namespace belongs to (e.g. `"openrouter"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelsListResult {
    pub models: Vec<ModelDescriptor>,
    /// True if this account accepts arbitrary user-entered model IDs beyond `models`
    /// (e.g. OpenRouter private/variant models, custom OpenAI-compatible servers, Ollama tags).
    #[serde(default)]
    pub allows_custom_models: bool,
    /// Optional prefix/placeholder hints for custom model entry per open slot.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub custom_model_hints: Vec<CustomModelHint>,
    /// Provider-recommended TTL (seconds) describing how long this model catalog stays fresh.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_ttl_secs: Option<u64>,
}

/// Scope of a plugin-advertised control action rendered in the GUI and CLI.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ActionScope {
    /// Shown on the plugin card (does not require an account).
    #[default]
    Plugin,
    /// Shown on each account card belonging to this plugin (receives `account_dir`).
    Account,
}

/// Schema-driven custom control action advertised by a plugin (rendered automatically by dashboard/CLI).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginActionDescriptor {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub scope: ActionScope,
    #[serde(default)]
    pub dangerous: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fields: Vec<FormField>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginActionsResult {
    pub actions: Vec<PluginActionDescriptor>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunActionParams {
    pub action_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account_dir: Option<String>,
    #[serde(default)]
    pub payload: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunActionResult {
    pub ok: bool,
    pub message: String,
    #[serde(default, skip_serializing_if = "Value::is_null")]
    pub data: Value,
}

/// Installed plugin view returned by `_omni/plugins/list` and the dashboard.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledPluginView {
    pub manifest: PluginManifest,
    pub path: String,
    pub health: PluginHealth,
    pub auth_methods: Vec<AuthMethodDescriptor>,
    #[serde(default)]
    pub actions: Vec<PluginActionDescriptor>,
}

/// Re-exported for convenience in SDK handlers.
pub type AuthStatusResult = AccountAuthReport;
pub type AuthStepResult = AuthStep;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn effort_map_thinking_required_falls_back_none_to_low() {
        let map = build_effort_map(
            &["low", "medium", "high", "xhigh", "max"],
            false,
            None,
            None,
            None,
        );
        assert_eq!(map.len(), 6);
        let none = resolve_effort_entry(&map, "none").unwrap();
        assert!(!none.supported);
        assert_eq!(none.effective, "low");
        assert_eq!(none.native_value.as_deref(), Some("low"));
        assert!(none.note.is_some());

        let max = resolve_effort_entry(&map, "max").unwrap();
        assert!(max.supported);
        assert_eq!(max.effective, "max");
    }

    #[test]
    fn effort_map_missing_xhigh_falls_back_down_to_high() {
        let map = build_effort_map(&["low", "medium", "high", "max"], true, None, None, None);
        let none = resolve_effort_entry(&map, "off").unwrap();
        assert!(none.supported);
        assert_eq!(none.effective, "none");

        let xhigh = resolve_effort_entry(&map, "xhigh").unwrap();
        assert!(!xhigh.supported);
        assert_eq!(xhigh.effective, "high");

        let max = resolve_effort_entry(&map, "max").unwrap();
        assert!(max.supported);
        assert_eq!(max.effective, "max");
    }

    #[test]
    fn effort_map_non_thinking_model_falls_back_everything_to_none() {
        let map = build_effort_map(&[], true, None, None, None);
        assert!(resolve_effort_entry(&map, "none").unwrap().supported);
        for lvl in ["low", "medium", "high", "xhigh", "max"] {
            let e = resolve_effort_entry(&map, lvl).unwrap();
            assert!(!e.supported);
            assert_eq!(e.effective, "none");
        }
    }

    #[test]
    fn effort_map_pi_off_and_opencode_minimal_native_values() {
        let pi = build_effort_map(
            &["low", "medium", "high", "xhigh", "max"],
            true,
            Some("off"),
            None,
            None,
        );
        let pi_none = resolve_effort_entry(&pi, "none").unwrap();
        assert!(pi_none.supported);
        assert_eq!(pi_none.native_value.as_deref(), Some("off"));

        let oc = build_effort_map(
            &["low", "medium", "high", "xhigh", "max"],
            false,
            None,
            Some(("minimal", "Uses minimal reasoning")),
            None,
        );
        let oc_none = resolve_effort_entry(&oc, "none").unwrap();
        assert!(!oc_none.supported);
        assert_eq!(oc_none.effective, "low");
        assert_eq!(oc_none.native_value.as_deref(), Some("minimal"));
    }
}
