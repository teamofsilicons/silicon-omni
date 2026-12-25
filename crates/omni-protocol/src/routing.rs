//! Canonical 4-key model addressing (`family/name/version/effort` + `fast`),
//! subscription plan-tier ranking, replacement rules, work-based categories,
//! and route resolution types.

use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::fmt;

use serde::{Deserialize, Serialize};

pub const DEFAULT_UPSTREAM_CATEGORIES_URL: &str = "https://omni.teamofsilicons.com/categories.json";
pub const ROUTING_SCHEMA_VERSION: u32 = 1;

/// Normalize vendor/family aliases into canonical Omni family names.
pub fn normalize_family(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    match lower.as_str() {
        "anthropic" | "claude" => "claude".into(),
        "google" | "gemini" => "gemini".into(),
        "openai" | "chatgpt" | "gpt" | "codex" => "gpt".into(),
        "moonshot" | "moonshotai" | "kimi" => "kimi".into(),
        "deepseek" => "deepseek".into(),
        "alibaba" | "qwen" => "qwen".into(),
        "meta" | "meta-llama" | "llama" => "llama".into(),
        "x-ai" | "xai" | "grok" => "grok".into(),
        "mistral" | "mistralai" => "mistral".into(),
        "zhipu" | "z-ai" | "glm" => "glm".into(),
        "minimax" => "minimax".into(),
        other => other.to_owned(),
    }
}

/// Numeric dotted model version (e.g. `4`, `4.5`, `5.5`, `6.2`).
#[derive(Debug, Clone, Eq, Serialize, Deserialize)]
pub struct ModelVersion(pub Vec<u32>);

impl ModelVersion {
    pub fn parse(raw: &str) -> Option<Self> {
        let trimmed = raw.trim().trim_start_matches('v');
        if trimmed.is_empty() {
            return None;
        }
        let mut parts = Vec::new();
        for seg in trimmed.split('.') {
            if seg.is_empty() || !seg.chars().all(|c| c.is_ascii_digit()) {
                return None;
            }
            let n: u32 = seg.parse().ok()?;
            parts.push(n);
        }
        if parts.is_empty() {
            None
        } else {
            Some(Self(parts))
        }
    }

    fn normalized(&self) -> &[u32] {
        let mut end = self.0.len();
        while end > 1 && self.0[end - 1] == 0 {
            end -= 1;
        }
        &self.0[..end]
    }
}

impl PartialEq for ModelVersion {
    fn eq(&self, other: &Self) -> bool {
        self.normalized() == other.normalized()
    }
}

impl PartialOrd for ModelVersion {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for ModelVersion {
    fn cmp(&self, other: &Self) -> Ordering {
        let a = self.normalized();
        let b = other.normalized();
        let len = a.len().max(b.len());
        for i in 0..len {
            let av = *a.get(i).unwrap_or(&0);
            let bv = *b.get(i).unwrap_or(&0);
            match av.cmp(&bv) {
                Ordering::Equal => continue,
                ord => return ord,
            }
        }
        Ordering::Equal
    }
}

impl fmt::Display for ModelVersion {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for (i, part) in self.0.iter().enumerate() {
            if i > 0 {
                f.write_str(".")?;
            }
            write!(f, "{part}")?;
        }
        Ok(())
    }
}

/// Version constraint in a canonical model query or replacement rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(tag = "op", content = "value", rename_all = "snake_case")]
pub enum VersionConstraint {
    /// Pick the highest version available for `(family, name)`.
    #[default]
    Latest,
    /// Match any version (used mainly in wildcard replacement rules).
    Any,
    /// Capture variable in replacement rules (e.g. `v` or `$version`).
    Var(String),
    Exact(ModelVersion),
    Gt(ModelVersion),
    Gte(ModelVersion),
    Lt(ModelVersion),
    Lte(ModelVersion),
}

impl VersionConstraint {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let s = raw.trim();
        let lower = s.to_lowercase();
        match lower.as_str() {
            "" | "latest" | "default" => return Ok(Self::Latest),
            "*" | "any" => return Ok(Self::Any),
            _ => {}
        }
        if is_capture_var(&lower) {
            return Ok(Self::Var(strip_var_prefix(&lower)));
        }
        if let Some(rest) = s.strip_prefix(">=") {
            let v = ModelVersion::parse(rest.trim())
                .ok_or_else(|| format!("invalid version in `{s}`"))?;
            return Ok(Self::Gte(v));
        }
        if let Some(rest) = s.strip_prefix("<=") {
            let v = ModelVersion::parse(rest.trim())
                .ok_or_else(|| format!("invalid version in `{s}`"))?;
            return Ok(Self::Lte(v));
        }
        if let Some(rest) = s.strip_prefix('>') {
            let v = ModelVersion::parse(rest.trim())
                .ok_or_else(|| format!("invalid version in `{s}`"))?;
            return Ok(Self::Gt(v));
        }
        if let Some(rest) = s.strip_prefix('<') {
            let v = ModelVersion::parse(rest.trim())
                .ok_or_else(|| format!("invalid version in `{s}`"))?;
            return Ok(Self::Lt(v));
        }
        let exact = s.strip_prefix('=').unwrap_or(s).trim();
        let v = ModelVersion::parse(exact)
            .ok_or_else(|| format!("invalid version constraint `{s}`"))?;
        Ok(Self::Exact(v))
    }

    /// True if a candidate model version satisfies this constraint.
    pub fn matches_version(&self, candidate: Option<&ModelVersion>) -> bool {
        match self {
            Self::Latest | Self::Any | Self::Var(_) => true,
            Self::Exact(v) => candidate.is_some_and(|c| c == v),
            Self::Gt(v) => candidate.is_some_and(|c| c > v),
            Self::Gte(v) => candidate.is_some_and(|c| c >= v),
            Self::Lt(v) => candidate.is_some_and(|c| c < v),
            Self::Lte(v) => candidate.is_some_and(|c| c <= v),
        }
    }

    /// True if an incoming query's version constraint is matched by a replacement rule's version pattern.
    /// When `latest_known` is provided, `Latest` queries are checked against the latest known model version.
    pub fn matches_query_constraint(
        &self,
        incoming: &VersionConstraint,
        latest_known: Option<&ModelVersion>,
    ) -> bool {
        match self {
            Self::Any | Self::Var(_) => true,
            Self::Latest => matches!(incoming, Self::Latest | Self::Any),
            Self::Exact(pat) => match incoming {
                Self::Exact(v) => v == pat,
                Self::Latest => latest_known.is_some_and(|v| v == pat),
                _ => false,
            },
            Self::Gt(pat) => match incoming {
                Self::Exact(v) => v > pat,
                Self::Gt(v) => v >= pat,
                Self::Gte(v) => v > pat,
                Self::Latest => latest_known.is_some_and(|v| v > pat),
                _ => false,
            },
            Self::Gte(pat) => match incoming {
                Self::Exact(v) => v >= pat,
                Self::Gt(v) | Self::Gte(v) => v >= pat,
                Self::Latest => latest_known.is_some_and(|v| v >= pat),
                _ => false,
            },
            Self::Lt(pat) => match incoming {
                Self::Exact(v) => v < pat,
                Self::Lt(v) => v <= pat,
                Self::Lte(v) => v < pat,
                Self::Latest => latest_known.is_some_and(|v| v < pat),
                _ => false,
            },
            Self::Lte(pat) => match incoming {
                Self::Exact(v) => v <= pat,
                Self::Lt(v) | Self::Lte(v) => v <= pat,
                Self::Latest => latest_known.is_some_and(|v| v <= pat),
                _ => false,
            },
        }
    }
}

impl fmt::Display for VersionConstraint {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Latest => f.write_str("latest"),
            Self::Any => f.write_str("*"),
            Self::Var(v) => f.write_str(v),
            Self::Exact(v) => write!(f, "{v}"),
            Self::Gt(v) => write!(f, ">{v}"),
            Self::Gte(v) => write!(f, ">={v}"),
            Self::Lt(v) => write!(f, "<{v}"),
            Self::Lte(v) => write!(f, "<={v}"),
        }
    }
}

/// Effort specification in a canonical query or replacement rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
pub enum EffortSpec {
    /// Default effort (`medium` or nearest supported level).
    #[default]
    Default,
    Exact(String),
    Any,
    Var(String),
}

impl EffortSpec {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let lower = raw.trim().to_lowercase();
        match lower.as_str() {
            "" | "default" => Ok(Self::Default),
            "*" | "any" => Ok(Self::Any),
            "none" | "off" => Ok(Self::Exact("none".into())),
            "low" | "minimal" => Ok(Self::Exact("low".into())),
            "medium" | "med" => Ok(Self::Exact("medium".into())),
            "high" => Ok(Self::Exact("high".into())),
            "xhigh" | "very_high" | "extra_high" => Ok(Self::Exact("xhigh".into())),
            "max" | "ultra" => Ok(Self::Exact("max".into())),
            other if is_capture_var(other) => Ok(Self::Var(strip_var_prefix(other))),
            other => Err(format!(
                "invalid effort `{other}`; expected default, none, low, medium, high, xhigh, or max"
            )),
        }
    }

    /// Concrete canonical effort string (`default` maps to `"medium"`).
    pub fn resolved_level(&self) -> &str {
        match self {
            Self::Exact(v) => v.as_str(),
            Self::Default | Self::Any | Self::Var(_) => "medium",
        }
    }
}

impl fmt::Display for EffortSpec {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Default => f.write_str("default"),
            Self::Exact(v) => f.write_str(v),
            Self::Any => f.write_str("*"),
            Self::Var(v) => f.write_str(v),
        }
    }
}

/// Fast-mode toggle in a canonical query or replacement rule.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(tag = "kind", content = "value", rename_all = "snake_case")]
pub enum FastSpec {
    /// Off by default (need not be specified).
    #[default]
    Default,
    Exact(bool),
    Any,
    Var(String),
}

impl FastSpec {
    pub fn parse(raw: &str) -> Result<Self, String> {
        let lower = raw.trim().to_lowercase();
        match lower.as_str() {
            "" | "default" => Ok(Self::Default),
            "*" | "any" => Ok(Self::Any),
            "fast" | "yes" | "true" | "on" | "1" => Ok(Self::Exact(true)),
            "no" | "false" | "off" | "0" | "normal" | "standard" => Ok(Self::Exact(false)),
            other if is_capture_var(other) => Ok(Self::Var(strip_var_prefix(other))),
            other => Err(format!(
                "invalid fast toggle `{other}`; expected fast/yes/true or no/false/off"
            )),
        }
    }

    pub fn is_fast(&self) -> bool {
        matches!(self, Self::Exact(true))
    }
}

impl fmt::Display for FastSpec {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Default => f.write_str("no"),
            Self::Exact(true) => f.write_str("fast"),
            Self::Exact(false) => f.write_str("no"),
            Self::Any => f.write_str("*"),
            Self::Var(v) => f.write_str(v),
        }
    }
}

fn is_capture_var(token: &str) -> bool {
    if token.starts_with('$') && token.len() > 1 {
        return token[1..]
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_');
    }
    // Single-letter placeholder variables like `x`, `y`, `z` (matching `claude/opus/>4.5/x/y`).
    token.len() == 1 && token.as_bytes()[0].is_ascii_alphabetic()
}

fn strip_var_prefix(token: &str) -> String {
    token.strip_prefix('$').unwrap_or(token).to_owned()
}

fn is_effort_keyword(token: &str) -> bool {
    matches!(
        token.to_lowercase().as_str(),
        "default" | "none" | "off" | "low" | "minimal" | "medium" | "med" | "high" | "xhigh" | "max"
    )
}

fn is_fast_keyword(token: &str) -> bool {
    matches!(
        token.to_lowercase().as_str(),
        "fast" | "yes" | "no" | "true" | "false" | "on" | "standard" | "normal"
    )
}

fn looks_like_version_token(token: &str) -> bool {
    let lower = token.to_lowercase();
    if matches!(lower.as_str(), "latest" | "default" | "*") {
        return true;
    }
    if lower.starts_with('>') || lower.starts_with('<') || lower.starts_with('=') {
        return true;
    }
    ModelVersion::parse(&lower).is_some()
}

/// Parsed 4-key + fast canonical model query.
///
/// Accepts both slash form (`claude/opus/>4.5/high/fast`, `claude/opus/latest/default/no`, `claude/opus`)
/// and space form (`claude opus 5.5 high fast`, `gemini neon 4 medium`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelQuery {
    pub raw: String,
    /// Normalized family slug (`"claude"`, `"gemini"`, `"gpt"`, `"kimi"`, ...), or `"*"` / var.
    pub family: String,
    /// Model name within the family (e.g. `"opus"`, `"neon"`, `"astra"`), or `None` / `"*"` for any.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default)]
    pub version: VersionConstraint,
    #[serde(default)]
    pub effort: EffortSpec,
    #[serde(default)]
    pub fast: FastSpec,
}

impl ModelQuery {
    /// Parse a canonical model selector in slash or space form.
    pub fn parse(input: &str) -> Result<Self, String> {
        let trimmed = input.trim();
        if trimmed.is_empty() {
            return Err("empty model query".into());
        }

        let tokens = tokenize_query(trimmed);
        if tokens.is_empty() {
            return Err("empty model query".into());
        }

        let is_slash = trimmed.contains('/');
        if is_slash {
            Self::parse_positional(trimmed, &tokens)
        } else {
            Self::parse_spaced(trimmed, &tokens)
        }
    }

    fn parse_positional(raw: &str, tokens: &[String]) -> Result<Self, String> {
        if tokens.len() > 5 {
            return Err(format!(
                "invalid model query `{raw}`: expected at most 5 segments `family/name/version/effort/fast`"
            ));
        }
        let fam_raw = tokens[0].trim();
        let family = if fam_raw == "*" || is_capture_var(&fam_raw.to_lowercase()) {
            fam_raw.to_lowercase()
        } else {
            normalize_family(fam_raw)
        };
        if family.is_empty() {
            return Err(format!("invalid model query `{raw}`: empty family"));
        }

        let name = tokens.get(1).and_then(|s| {
            let t = s.trim().to_lowercase();
            if t.is_empty() || t == "*" || t == "any" || t == "default" {
                None
            } else {
                Some(t)
            }
        });

        let version = match tokens.get(2) {
            Some(tok) => VersionConstraint::parse(tok)?,
            None => VersionConstraint::Latest,
        };
        let effort = match tokens.get(3) {
            Some(tok) => EffortSpec::parse(tok)?,
            None => EffortSpec::Default,
        };
        let fast = match tokens.get(4) {
            Some(tok) => FastSpec::parse(tok)?,
            None => FastSpec::Default,
        };

        Ok(Self {
            raw: raw.to_owned(),
            family,
            name,
            version,
            effort,
            fast,
        })
    }

    /// Parse human-friendly space-separated form like `claude opus 5.5 high fast`,
    /// `gemini neon 4 medium`, `claude opus > 4.5 high fast`, or `claude opus high`.
    fn parse_spaced(raw: &str, tokens: &[String]) -> Result<Self, String> {
        let fam_raw = tokens[0].trim();
        let family = if fam_raw == "*" || is_capture_var(&fam_raw.to_lowercase()) {
            fam_raw.to_lowercase()
        } else {
            normalize_family(fam_raw)
        };
        if family.is_empty() {
            return Err(format!("invalid model query `{raw}`: empty family"));
        }

        let mut idx = 1;
        let mut name: Option<String> = None;
        let mut version = VersionConstraint::Latest;
        let mut effort = EffortSpec::Default;
        let mut fast = FastSpec::Default;

        if idx < tokens.len()
            && !looks_like_version_token(&tokens[idx])
            && !is_effort_keyword(&tokens[idx])
            && !is_fast_keyword(&tokens[idx])
        {
            let t = tokens[idx].to_lowercase();
            if t != "*" && t != "any" {
                name = Some(t);
            }
            idx += 1;
        }

        if idx < tokens.len() && looks_like_version_token(&tokens[idx]) {
            version = VersionConstraint::parse(&tokens[idx])?;
            idx += 1;
        }

        if idx < tokens.len() && is_effort_keyword(&tokens[idx]) {
            effort = EffortSpec::parse(&tokens[idx])?;
            idx += 1;
        }

        if idx < tokens.len() && is_fast_keyword(&tokens[idx]) {
            fast = FastSpec::parse(&tokens[idx])?;
            idx += 1;
        }

        if idx < tokens.len() {
            return Err(format!(
                "unexpected token `{}` in model query `{raw}`",
                tokens[idx]
            ));
        }

        Ok(Self {
            raw: raw.to_owned(),
            family,
            name,
            version,
            effort,
            fast,
        })
    }

    /// Canonical slash representation (omitting trailing default fast toggle when false).
    pub fn to_canonical_string(&self) -> String {
        let name = self.name.as_deref().unwrap_or("*");
        let base = format!("{}/{}/{}/{}", self.family, name, self.version, self.effort);
        match &self.fast {
            FastSpec::Default | FastSpec::Exact(false) => base,
            other => format!("{base}/{other}"),
        }
    }

    /// Full 5-part slash representation including fast toggle.
    pub fn to_full_string(&self) -> String {
        let name = self.name.as_deref().unwrap_or("*");
        format!(
            "{}/{}/{}/{}/{}",
            self.family, name, self.version, self.effort, self.fast
        )
    }
}

/// Tokenize either slash-separated or space-separated queries, merging standalone
/// comparison operators like `> 4.5` into `>4.5`.
fn tokenize_query(input: &str) -> Vec<String> {
    if input.contains('/') {
        return input
            .split('/')
            .map(|seg| {
                let s = seg.trim();
                // Collapse `> 4.5` -> `>4.5` inside a slash segment
                if let Some(rest) = s.strip_prefix(">=") {
                    format!(">={}", rest.trim())
                } else if let Some(rest) = s.strip_prefix("<=") {
                    format!("<={}", rest.trim())
                } else if let Some(rest) = s.strip_prefix('>') {
                    format!(">{}", rest.trim())
                } else if let Some(rest) = s.strip_prefix('<') {
                    format!("<{}", rest.trim())
                } else {
                    s.to_owned()
                }
            })
            .collect();
    }

    let raw_parts: Vec<&str> = input.split_whitespace().collect();
    let mut out = Vec::with_capacity(raw_parts.len());
    let mut i = 0;
    while i < raw_parts.len() {
        let cur = raw_parts[i];
        if matches!(cur, ">" | ">=" | "<" | "<=" | "=") && i + 1 < raw_parts.len() {
            out.push(format!("{cur}{}", raw_parts[i + 1]));
            i += 2;
        } else {
            out.push(cur.to_owned());
            i += 1;
        }
    }
    out
}

/// Parsed canonical metadata extracted from a plugin's `ModelDescriptor`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CanonicalModelInfo {
    pub family: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// Fixed effort baked into the model variant ID (e.g. Antigravity `gemini-4-neon-xhigh`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fixed_effort: Option<String>,
    #[serde(default)]
    pub supports_fast_mode: bool,
    #[serde(default)]
    pub is_local: bool,
    #[serde(default)]
    pub is_openrouter: bool,
    /// Human-readable canonical slug, e.g. `claude/opus/5.5`.
    pub canonical_id: String,
}

/// Subscription / billing plan tier used for default intra-family ranking.
///
/// Default order: `20x > 10x > team > 1x > local > api`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub enum PlanTier {
    #[serde(rename = "20x")]
    Plan20x,
    #[serde(rename = "10x")]
    Plan10x,
    #[serde(rename = "team")]
    Team,
    #[serde(rename = "1x")]
    Plan1x,
    #[serde(rename = "local")]
    Local,
    #[serde(rename = "api")]
    Api,
}

impl PlanTier {
    pub fn default_order() -> Vec<Self> {
        vec![
            Self::Plan20x,
            Self::Plan10x,
            Self::Team,
            Self::Plan1x,
            Self::Local,
            Self::Api,
        ]
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Plan20x => "20x",
            Self::Plan10x => "10x",
            Self::Team => "team",
            Self::Plan1x => "1x",
            Self::Local => "local",
            Self::Api => "api",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Plan20x => "20x Plan",
            Self::Plan10x => "10x Plan",
            Self::Team => "Team Plan",
            Self::Plan1x => "1x Plan",
            Self::Local => "Local",
            Self::Api => "API Requests",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_lowercase().as_str() {
            "20x" | "plan_20x" | "ultra" | "max_20x" => Some(Self::Plan20x),
            "10x" | "plan_10x" | "5x" | "max" | "max_10x" | "max_5x" => Some(Self::Plan10x),
            "team" | "business" | "enterprise" => Some(Self::Team),
            "1x" | "plan_1x" | "pro" | "plus" | "subscription" | "free" => Some(Self::Plan1x),
            "local" | "ollama" | "mlx" => Some(Self::Local),
            "api" | "pay_as_you_go" | "prepaid" | "openrouter" => Some(Self::Api),
            _ => None,
        }
    }
}

impl fmt::Display for PlanTier {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

/// How accounts that can serve the same request are ordered.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SwitchStrategy {
    /// Take turns, one account per new session.
    #[default]
    RoundRobin,
    /// Start with the account that has used the least quota.
    MostLeft,
    /// Stay on one account until its switch point, then move to the next.
    DrainFirst,
    /// Start with the account whose quota resets first.
    ResetSoonest,
    /// Take turns in proportion to each account's weight.
    Weighted,
    /// Start with the account running the fewest turns.
    LeastBusy,
}

impl SwitchStrategy {
    pub const ALL: [Self; 6] = [
        Self::RoundRobin,
        Self::MostLeft,
        Self::DrainFirst,
        Self::ResetSoonest,
        Self::Weighted,
        Self::LeastBusy,
    ];

    /// Also the id of the built-in algorithm that uses this strategy.
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::RoundRobin => "round_robin",
            Self::MostLeft => "most_left",
            Self::DrainFirst => "drain_first",
            Self::ResetSoonest => "reset_soonest",
            Self::Weighted => "weighted",
            Self::LeastBusy => "least_busy",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::RoundRobin => "Round robin",
            Self::MostLeft => "Most quota left",
            Self::DrainFirst => "One at a time",
            Self::ResetSoonest => "Resets soonest",
            Self::Weighted => "Weighted",
            Self::LeastBusy => "Least busy",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        let id = raw.trim().to_lowercase().replace('-', "_");
        Self::ALL.into_iter().find(|s| s.as_str() == id)
    }
}

/// "When `account` has used `usedPercent` of its quota, continue on `to`."
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchRule {
    pub id: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub account: String,
    pub used_percent: u8,
    /// Only count limits with this window (18000 = 5 hours, 604800 = 7 days). Unset = the fullest limit.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_secs: Option<u64>,
    /// An account id, `<account>/<model>`, a model query or a work category.
    /// A bare account id keeps the same model when that account has it.
    pub to: String,
}

/// A switching algorithm: a base strategy, its settings and optional custom rules.
/// The six built-ins and the user's own algorithms share this shape.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SwitchAlgorithm {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub strategy: SwitchStrategy,
    /// Leave an account once this much of its quota is used. 100 = only when it runs out.
    #[serde(default = "default_switch_at")]
    pub switch_at_percent: u8,
    /// Which limit counts, by window length. Unset = the fullest limit
    /// (`reset_soonest`: the longest window).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window_secs: Option<u64>,
    /// Choose among all plan tiers together instead of tier by tier.
    #[serde(default)]
    pub across_tiers: bool,
    /// `drain_first` only: accounts to use up first, in order.
    #[serde(default)]
    pub account_order: Vec<String>,
    /// `weighted` only: share of new sessions per account. Missing = 1, 0 = backup only.
    #[serde(default)]
    pub weights: BTreeMap<String, u32>,
    /// Checked before the base strategy. The highest matching percentage wins.
    #[serde(default)]
    pub rules: Vec<SwitchRule>,
}

impl SwitchAlgorithm {
    pub fn builtin(strategy: SwitchStrategy) -> Self {
        Self {
            id: strategy.as_str().into(),
            label: strategy.label().into(),
            strategy,
            // Leave some room so a turn does not hit the limit halfway through.
            switch_at_percent: if strategy == SwitchStrategy::DrainFirst { 90 } else { 100 },
            window_secs: None,
            across_tiers: false,
            account_order: Vec::new(),
            weights: BTreeMap::new(),
            rules: Vec::new(),
        }
    }

    /// True when a session may have to leave its account before that account runs out.
    pub fn moves_sessions(&self) -> bool {
        self.switch_at_percent < 100 || self.rules.iter().any(|r| r.enabled)
    }
}

fn default_switch_at() -> u8 {
    100
}

fn default_switch_algorithm() -> String {
    SwitchStrategy::default().as_str().into()
}

pub fn builtin_switch_algorithms() -> BTreeMap<String, SwitchAlgorithm> {
    SwitchStrategy::ALL
        .into_iter()
        .map(|s| (s.as_str().to_owned(), SwitchAlgorithm::builtin(s)))
        .collect()
}

/// Per-family routing policy customizable in the dashboard.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FamilyRoutingPolicy {
    pub family: String,
    #[serde(default = "PlanTier::default_order")]
    pub tier_order: Vec<PlanTier>,
    /// Switching algorithm for this family. Unset = `RoutingConfig::switch_algorithm`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub switch_algorithm: Option<String>,
    /// Older configs used this to turn rotation off. `RoutingConfig::normalize_switching` replaces it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub round_robin_same_tier: Option<bool>,
    /// Whether this family may fall back to a different model by default (default false).
    #[serde(default)]
    pub allow_cross_model_fallback: bool,
    /// Optional accounts explicitly pinned ahead of the tier ladder for this family.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pinned_accounts: Vec<String>,
    /// Optional accounts excluded when routing this family.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub disabled_accounts: Vec<String>,
    /// Optional extra fallback model selectors added by the user for this family.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fallback_models: Vec<String>,
}

impl FamilyRoutingPolicy {
    pub fn default_for(family: impl Into<String>) -> Self {
        Self {
            family: family.into(),
            tier_order: PlanTier::default_order(),
            switch_algorithm: None,
            round_robin_same_tier: None,
            allow_cross_model_fallback: false,
            pinned_accounts: Vec::new(),
            disabled_accounts: Vec::new(),
            fallback_models: Vec::new(),
        }
    }
}

fn default_true() -> bool {
    true
}

/// Work-based category (e.g. `design`, `code`, `research`, `fast`, `economy`, `open-weight`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkCategory {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub description: String,
    /// Ordered list of canonical model queries (or explicit targets) tried best-first.
    #[serde(default)]
    pub models: Vec<String>,
    /// True when this category is maintained by Omni upstream (still fully user-editable).
    #[serde(default)]
    pub maintained: bool,
}

/// Power-tool redirect rule, e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplacementRule {
    pub id: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub from: String,
    pub to: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Persisted `~/.omni/routing.json` document.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutingConfig {
    #[serde(default = "default_routing_schema")]
    pub schema_version: u32,
    #[serde(default = "default_upstream_url")]
    pub upstream_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub upstream_revision: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_synced_at: Option<String>,
    #[serde(default = "PlanTier::default_order")]
    pub default_tier_order: Vec<PlanTier>,
    /// Optional manual plan-tier override per account ID (`account_id -> PlanTier`).
    #[serde(default)]
    pub account_tier_overrides: BTreeMap<String, PlanTier>,
    /// Id of the switching algorithm in use (a key of `switch_algorithms`).
    #[serde(default = "default_switch_algorithm")]
    pub switch_algorithm: String,
    /// The six built-in algorithms with their settings, plus the user's own.
    #[serde(default = "builtin_switch_algorithms")]
    pub switch_algorithms: BTreeMap<String, SwitchAlgorithm>,
    /// Per-family routing policies (tiered ordering, pinned/disabled accounts, switching).
    #[serde(default)]
    pub families: BTreeMap<String, FamilyRoutingPolicy>,
    /// Work-based categories (`design`, `code`, `research`, `fast`, `economy`, `open-weight`, + custom).
    #[serde(default)]
    pub categories: BTreeMap<String, WorkCategory>,
    /// Power-tool replacement rules (`from -> to`).
    #[serde(default)]
    pub replacements: Vec<ReplacementRule>,
    /// Snapshot of upstream categories at the last clean sync (3-way merge base).
    #[serde(default)]
    pub upstream_snapshot: BTreeMap<String, WorkCategory>,
    /// Upstream categories that could not be cleanly 3-way merged because of local edits.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub upstream_conflicts: BTreeMap<String, WorkCategory>,
}

impl RoutingConfig {
    /// The algorithm for a model family. Unknown ids fall back to round robin.
    pub fn switch_algorithm_for(&self, family: Option<&str>) -> SwitchAlgorithm {
        let family_choice = family
            .and_then(|f| self.families.get(f))
            .and_then(|p| p.switch_algorithm.as_ref());
        self.switch_algorithms
            .get(family_choice.unwrap_or(&self.switch_algorithm))
            .cloned()
            .unwrap_or_else(|| SwitchAlgorithm::builtin(SwitchStrategy::default()))
    }

    /// The default algorithm and every family's own choice.
    pub fn switch_algorithms_in_use(&self) -> impl Iterator<Item = &SwitchAlgorithm> {
        std::iter::once(&self.switch_algorithm)
            .chain(self.families.values().filter_map(|p| p.switch_algorithm.as_ref()))
            .filter_map(|id| self.switch_algorithms.get(id))
    }

    /// Restore missing built-ins and carry over the old round-robin on/off flag.
    pub fn normalize_switching(&mut self) {
        for (id, builtin) in builtin_switch_algorithms() {
            let entry = self.switch_algorithms.entry(id).or_insert_with(|| builtin.clone());
            entry.strategy = builtin.strategy;
            entry.label = builtin.label;
        }
        for (id, algorithm) in &mut self.switch_algorithms {
            algorithm.id = id.clone();
            if algorithm.label.trim().is_empty() {
                algorithm.label = id.clone();
            }
        }
        for policy in self.families.values_mut() {
            if policy.round_robin_same_tier.take() == Some(false) && policy.switch_algorithm.is_none() {
                policy.switch_algorithm = Some(SwitchStrategy::DrainFirst.as_str().into());
            }
        }
    }

    pub fn validate_switching(&self) -> Result<(), String> {
        let known = |id: &str| {
            self.switch_algorithms
                .contains_key(id)
                .then_some(())
                .ok_or_else(|| format!("unknown switching algorithm `{id}`"))
        };
        known(&self.switch_algorithm)?;
        for policy in self.families.values() {
            if let Some(id) = &policy.switch_algorithm {
                known(id).map_err(|e| format!("{e} for family `{}`", policy.family))?;
            }
        }
        for (id, algorithm) in &self.switch_algorithms {
            let percent = |value: u8| {
                (1..=100).contains(&value).then_some(()).ok_or_else(|| {
                    format!("switching algorithm `{id}`: percentages must be between 1 and 100")
                })
            };
            percent(algorithm.switch_at_percent)?;
            if algorithm.weights.values().any(|w| *w > 100) {
                return Err(format!("switching algorithm `{id}`: weights must be between 0 and 100"));
            }
            for rule in &algorithm.rules {
                percent(rule.used_percent)?;
                if rule.account.trim().is_empty() || rule.to.trim().is_empty() {
                    return Err(format!(
                        "switching algorithm `{id}`: rule `{}` needs an account and a destination",
                        rule.id
                    ));
                }
                if rule.account == rule.to {
                    return Err(format!(
                        "switching algorithm `{id}`: rule `{}` switches `{}` to itself",
                        rule.id, rule.account
                    ));
                }
            }
        }
        Ok(())
    }
}

fn default_routing_schema() -> u32 {
    ROUTING_SCHEMA_VERSION
}

fn default_upstream_url() -> String {
    DEFAULT_UPSTREAM_CATEGORIES_URL.to_owned()
}

/// One concrete resolved `(account, model, effort, fast_mode)` candidate.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedCandidate {
    pub account_id: String,
    pub account_label: String,
    pub plugin_id: String,
    pub model: String,
    pub spec: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(default)]
    pub fast_mode: bool,
    pub tier: PlanTier,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub canonical: Option<CanonicalModelInfo>,
    /// Original selector that produced this candidate.
    pub matched_selector: String,
    /// If a replacement rule rewrote the selector, records the rule description.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rewritten_by: Option<String>,
    /// If resolved from a work category, records the category ID.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub category: Option<String>,
    /// True if the account's limits are currently healthy/unknown; false if exhausted.
    #[serde(default = "default_true")]
    pub healthy: bool,
    /// How much of the limit that counts for switching is used, when the provider reports it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub used_percent: Option<u8>,
    /// Why a custom switching rule put this candidate here.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub switch_reason: Option<String>,
}

/// Diagnostic trace for one selector in a route resolution.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteStepTrace {
    pub input: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expanded_from_category: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rewritten_to: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rule_id: Option<String>,
    pub matched_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Complete route resolution result returned by `_omni/routing/resolve`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RouteResolution {
    pub matched: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected: Option<ResolvedCandidate>,
    #[serde(default)]
    pub candidates: Vec<ResolvedCandidate>,
    #[serde(default)]
    pub steps: Vec<RouteStepTrace>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// Remote categories JSON payload hosted at `https://omni.teamofsilicons.com/categories.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpstreamCategoriesPayload {
    pub revision: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub categories: Vec<WorkCategory>,
}

/// Per-category outcome of a 3-way upstream sync/merge.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CategoryMergeOutcome {
    Added,
    Updated,
    Merged,
    KeptLocal,
    ConflictKeptLocal,
    Unchanged,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryMergeEntry {
    pub id: String,
    pub outcome: CategoryMergeOutcome,
    pub detail: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoriesSyncReport {
    pub source_url: String,
    pub revision: String,
    pub synced_at: String,
    pub results: Vec<CategoryMergeEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_slash_and_space_canonical_queries() {
        let q1 = ModelQuery::parse("claude/opus/>4.5/high/fast").unwrap();
        assert_eq!(q1.family, "claude");
        assert_eq!(q1.name.as_deref(), Some("opus"));
        assert_eq!(q1.version, VersionConstraint::Gt(ModelVersion(vec![4, 5])));
        assert_eq!(q1.effort, EffortSpec::Exact("high".into()));
        assert_eq!(q1.fast, FastSpec::Exact(true));

        let q2 = ModelQuery::parse("claude/opus/latest/default/no").unwrap();
        assert_eq!(q2.version, VersionConstraint::Latest);
        assert_eq!(q2.effort, EffortSpec::Default);
        assert_eq!(q2.effort.resolved_level(), "medium");
        assert!(!q2.fast.is_fast());

        let q3 = ModelQuery::parse("claude opus 5.5 high fast").unwrap();
        assert_eq!(q3.family, "claude");
        assert_eq!(q3.name.as_deref(), Some("opus"));
        assert_eq!(
            q3.version,
            VersionConstraint::Exact(ModelVersion(vec![5, 5]))
        );
        assert_eq!(q3.effort, EffortSpec::Exact("high".into()));
        assert!(q3.fast.is_fast());

        let q4 = ModelQuery::parse("gemini neon 4 medium").unwrap();
        assert_eq!(q4.family, "gemini");
        assert_eq!(q4.name.as_deref(), Some("neon"));
        assert_eq!(q4.version, VersionConstraint::Exact(ModelVersion(vec![4])));
        assert_eq!(q4.effort, EffortSpec::Exact("medium".into()));
        assert!(!q4.fast.is_fast());

        let q5 = ModelQuery::parse("chatgpt/terra/6.2/xhigh").unwrap();
        assert_eq!(q5.family, "gpt");
        assert_eq!(q5.name.as_deref(), Some("terra"));
        assert_eq!(
            q5.version,
            VersionConstraint::Exact(ModelVersion(vec![6, 2]))
        );
        assert_eq!(q5.effort, EffortSpec::Exact("xhigh".into()));
        assert!(!q5.fast.is_fast());

        let q6 = ModelQuery::parse("claude/opus/> 4.5/x/y").unwrap();
        assert_eq!(q6.version, VersionConstraint::Gt(ModelVersion(vec![4, 5])));
        assert_eq!(q6.effort, EffortSpec::Var("x".into()));
        assert_eq!(q6.fast, FastSpec::Var("y".into()));
    }

    #[test]
    fn compares_model_versions_numerically() {
        let v4 = ModelVersion::parse("4").unwrap();
        let v40 = ModelVersion::parse("4.0").unwrap();
        let v45 = ModelVersion::parse("4.5").unwrap();
        let v410 = ModelVersion::parse("4.10").unwrap();
        let v55 = ModelVersion::parse("5.5").unwrap();
        assert_eq!(v4, v40);
        assert!(v45 > v4);
        assert!(v410 > v45);
        assert!(v55 > v410);
    }
}
