//! Normalized superset usage-limit, plan-tier, and quota meter schemas.
//!
//! Models every real-world provider billing and quota variant uniformly:
//! - Rolling subscription windows (`5h`, `7d`, `24h`, optional per-model or model-group pools)
//! - Periodic credit pools (e.g. GitHub Copilot AI Credits, Cursor weekly pools)
//! - Prepaid balances (e.g. OpenRouter USD credits, API wallets)
//! - Spend / overage caps (e.g. Claude Usage Credits / Extra Usage, org budgets)
//! - API rate limits (`RPM`, `RPS`, `TPM`, `ITPM`, `OTPM`, `RPD`, `TPD`)
//! - Unlimited local endpoints (Ollama, MLX, LM Studio, vLLM) or unmetered features

use serde::{Deserialize, Serialize};

/// Fundamental billing archetype for an account or credential slot.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum BillingModel {
    Subscription,
    HybridOverage,
    PrepaidCredits,
    PayAsYouGo,
    Free,
    Local,
    Enterprise,
    #[default]
    Unknown,
}

/// Plan / tier metadata advertised alongside quota meters.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct PlanInfo {
    /// Raw provider tier identifier (e.g. `"pro"`, `"max"`, `"ultra"`, `"tier_3"`, `"free"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tier_id: Option<String>,
    /// Human-readable plan label (e.g. `"Claude Max"`, `"Claude Pro"`, `"OpenRouter Prepaid"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default)]
    pub billing_model: BillingModel,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_usage_enabled: Option<bool>,
}

/// What kind of quota meter this represents.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QuotaKind {
    #[serde(alias = "window")]
    RollingWindow,
    CreditPool,
    #[serde(alias = "balance")]
    PrepaidBalance,
    SpendCap,
    #[serde(alias = "rate")]
    RateLimit,
    Unlimited,
    PayAsYouGo,
    Unknown,
}

/// Runtime state of a quota meter.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum MeterState {
    #[default]
    Active,
    Idle,
    Exhausted,
    Disabled,
    Locked,
}

/// What scope the meter applies to.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum QuotaScope {
    #[default]
    Account,
    Model {
        model: String,
    },
    #[serde(alias = "group")]
    ModelGroup {
        name: String,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        models: Vec<String>,
    },
    Surface {
        surface: String,
    },
    Feature {
        feature: String,
    },
}

/// Per-surface or sub-category attribution inside a quota window (e.g. Claude Code vs Cowork vs Chat).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaBreakdownRow {
    pub key: String,
    pub label: String,
    pub percent: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub percent_of_limit: Option<f64>,
}

/// One normalized quota / usage meter reported by a plugin for an account.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaMeter {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub slot: Option<String>,
    #[serde(default)]
    pub scope: QuotaScope,
    pub kind: QuotaKind,
    #[serde(default)]
    pub state: MeterState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status_reason: Option<String>,
    /// Rolling window duration in seconds when applicable (e.g. 18000 = 5h, 604800 = 7d).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_secs: Option<u64>,
    /// True for fallback/extra-usage overage budgets separate from included plan limits.
    #[serde(default)]
    pub is_overage: bool,
    /// Throughput dimension for `RateLimit` meters: `"rpm"`, `"rps"`, `"tpm"`, `"itpm"`, `"otpm"`, `"rpd"`, `"tpd"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rate_dimension: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub used: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub remaining: Option<f64>,
    /// Normalized 0.0..=1.0 utilization ratio for progress bars.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub used_ratio: Option<f64>,
    /// Unit name: `"ratio"`, `"usd"`, `"credits"`, `"tokens"`, `"requests"`, `"local"`.
    #[serde(default = "default_ratio_unit")]
    pub unit: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reset_at: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub breakdown: Vec<QuotaBreakdownRow>,
    pub fetched_at: String,
}

impl QuotaMeter {
    pub fn new(
        id: impl Into<String>,
        label: impl Into<String>,
        kind: QuotaKind,
        fetched_at: impl Into<String>,
    ) -> Self {
        Self {
            id: id.into(),
            label: label.into(),
            slot: None,
            scope: QuotaScope::Account,
            kind,
            state: MeterState::Active,
            status_reason: None,
            window_secs: None,
            is_overage: false,
            rate_dimension: None,
            used: None,
            limit: None,
            remaining: None,
            used_ratio: None,
            unit: default_ratio_unit(),
            reset_at: None,
            breakdown: Vec::new(),
            fetched_at: fetched_at.into(),
        }
    }
}

fn default_ratio_unit() -> String {
    "ratio".into()
}

fn is_false_bool(b: &bool) -> bool {
    !*b
}

/// Limits response for one Omni account.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountLimitsReport {
    pub account_id: String,
    pub plugin_id: String,
    pub authenticated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<PlanInfo>,
    #[serde(default)]
    pub meters: Vec<QuotaMeter>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// RFC3339 timestamp when this reading was fetched from the provider.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fetched_at: Option<String>,
    /// RFC3339 timestamp until which this cached reading remains valid.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    /// Provider-declared TTL in seconds used to compute `expires_at`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cache_ttl_secs: Option<u64>,
    /// True when served directly from Omni's valid cache without calling the provider.
    #[serde(default, skip_serializing_if = "is_false_bool")]
    pub from_cache: bool,
}
