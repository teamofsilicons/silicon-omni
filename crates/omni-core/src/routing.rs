//! Canonical model classification, plan-tier ranking, account switching,
//! replacement rules, work-based categories with 3-way upstream merge, and route resolution.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::sync::Mutex;
use std::time::SystemTime;

use omni_protocol::{
    AccountLimitsReport, BillingModel, CanonicalModelInfo, CategoriesSyncReport,
    CategoryMergeEntry, CategoryMergeOutcome, DEFAULT_UPSTREAM_CATEGORIES_URL, EffortSpec,
    FamilyRoutingPolicy, FastSpec, MeterState, ModelDescriptor, ModelQuery, ModelVersion, PlanTier,
    ROUTING_SCHEMA_VERSION, ReplacementRule, ResolvedCandidate, RouteResolution, RouteStepTrace,
    RoutingConfig, SwitchStrategy, UpstreamCategoriesPayload, VersionConstraint, WorkCategory,
    builtin_switch_algorithms, normalize_family,
};

use crate::engine::AccountModelEntry;
use crate::paths::{OmniPaths, atomic_write_private};
use crate::store::now_iso;
use crate::switching::{
    LiveState, is_backup, matching_rule, order_accounts, past_switch_point, used_percent,
};

/// Default Omni-maintained work-based categories.
///
/// Users can edit any category freely in the dashboard; upstream updates from
/// `https://omni.teamofsilicons.com/categories.json` perform a 3-way merge
/// and preserve user customizations on conflict.
pub fn default_work_categories() -> BTreeMap<String, WorkCategory> {
    let items = vec![
        WorkCategory {
            id: "code".into(),
            label: "Code".into(),
            description: "Software engineering, debugging, refactors, and architecture review."
                .into(),
            models: vec![
                "gpt/astra/latest/high".into(),
                "claude/opus/latest/max".into(),
                "gemini/neon/latest/xhigh".into(),
                "gpt/sol/latest/high".into(),
                "claude/sonnet/latest/high".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "design".into(),
            label: "Design".into(),
            description: "Visual craft, interfaces, layout systems, and interactive prototypes."
                .into(),
            models: vec![
                "gpt/astra/latest/max".into(),
                "claude/opus/latest/max".into(),
                "gemini/neon/latest/high".into(),
                "gpt/terra/latest/xhigh".into(),
                "kimi/k-pro/latest/high".into(),
                "claude/sonnet/latest/high".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "research".into(),
            label: "Research".into(),
            description: "Deep investigation, synthesis, and multi-source evidence verification."
                .into(),
            models: vec![
                "gpt/astra/latest/max".into(),
                "claude/fable/latest/max".into(),
                "claude/opus/latest/max".into(),
                "gemini/neon/latest/xhigh".into(),
                "kimi/k-pro/latest/high".into(),
                "deepseek/v4/latest/high".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "writing".into(),
            label: "Writing".into(),
            description: "Long-form prose, editing, product copy, and technical documentation."
                .into(),
            models: vec![
                "claude/opus/latest/medium".into(),
                "gpt/terra/latest/medium".into(),
                "claude/sonnet/latest/medium".into(),
                "gemini/neon/latest/medium".into(),
                "gpt/sol/latest/medium".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "general".into(),
            label: "General".into(),
            description: "Balanced everyday assistant for mixed work without max-effort overhead."
                .into(),
            models: vec![
                "gpt/astra/latest/medium".into(),
                "gpt/terra/latest/medium".into(),
                "claude/opus/latest/medium".into(),
                "gemini/neon/latest/high".into(),
                "gpt/sol/latest/medium".into(),
                "claude/sonnet/latest/medium".into(),
                "claude/haiku/latest/low".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "fast".into(),
            label: "Fast".into(),
            description: "Low-latency interactive turns using priority fast tiers where supported."
                .into(),
            models: vec![
                "gpt/astra/latest/medium/fast".into(),
                "gpt/terra/latest/medium/fast".into(),
                "claude/opus/latest/medium/fast".into(),
                "gemini/neon/latest/high".into(),
                "gpt/sol/latest/medium/fast".into(),
                "claude/sonnet/latest/medium".into(),
                "claude/haiku/latest/low".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "economy".into(),
            label: "Economy".into(),
            description: "Cost-efficient models for routine tasks and high-volume automation."
                .into(),
            models: vec![
                "gemini/hydrogen/latest/low".into(),
                "gpt/terra/latest/low".into(),
                "deepseek/v4/latest/low".into(),
                "claude/haiku/latest/low".into(),
                "gpt/luna/latest/low".into(),
            ],
            maintained: true,
        },
        WorkCategory {
            id: "open-weight".into(),
            label: "Open Weight".into(),
            description:
                "Open-weight frontier and local models (uses installed local models without auto-installing)."
                    .into(),
            models: vec![
                "kimi/k-pro/latest/high".into(),
                "deepseek/v4/latest/high".into(),
                "glm/glm/latest/high".into(),
                "qwen/qwen/latest/high".into(),
                "qwen/coder/latest/high".into(),
                "llama/muse-spark-open/latest/medium".into(),
                "llama/maverick/latest/medium".into(),
            ],
            maintained: true,
        },
    ];
    items.into_iter().map(|c| (c.id.clone(), c)).collect()
}

pub fn default_routing_config() -> RoutingConfig {
    let categories = default_work_categories();
    let upstream_url = std::env::var("OMNI_CATEGORIES_URL")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_UPSTREAM_CATEGORIES_URL.to_owned());

    let mut families = BTreeMap::new();
    for fam in ["claude", "gemini", "gpt", "kimi", "deepseek", "glm", "qwen", "llama"] {
        families.insert(fam.to_owned(), FamilyRoutingPolicy::default_for(fam));
    }

    RoutingConfig {
        schema_version: ROUTING_SCHEMA_VERSION,
        upstream_url,
        upstream_revision: Some("2026-12-23.2".into()),
        last_synced_at: None,
        default_tier_order: PlanTier::default_order(),
        account_tier_overrides: BTreeMap::new(),
        switch_algorithm: SwitchStrategy::default().as_str().into(),
        switch_algorithms: builtin_switch_algorithms(),
        families,
        upstream_snapshot: categories.clone(),
        categories,
        replacements: Vec::new(),
        upstream_conflicts: BTreeMap::new(),
    }
}

/// Persistent routing configuration + per-session round-robin scheduler.
pub struct RoutingStore {
    paths: OmniPaths,
    /// The config and the modification time of the file it came from.
    config: Mutex<(RoutingConfig, Option<SystemTime>)>,
    /// Turn counters keyed by `"{family}:{tier}"`, incremented once per new session resolution.
    rr_counters: Mutex<HashMap<String, usize>>,
}

impl RoutingStore {
    pub fn open(paths: OmniPaths) -> Self {
        let modified = file_modified(&paths);
        let config = read_routing_config(&paths).unwrap_or_else(default_routing_config);
        Self {
            paths,
            config: Mutex::new((config, modified)),
            rr_counters: Mutex::new(HashMap::new()),
        }
    }

    /// The current config. Picks up edits made by the CLI or by hand while the daemon runs.
    pub fn get_config(&self) -> RoutingConfig {
        let mut current = self.config.lock().unwrap_or_else(|e| e.into_inner());
        let modified = file_modified(&self.paths);
        if modified != current.1 {
            current.1 = modified;
            // Keep the last good config when the file is missing or does not parse.
            if let Some(config) = read_routing_config(&self.paths) {
                current.0 = config;
            }
        }
        current.0.clone()
    }

    fn store(&self, next: &RoutingConfig) -> Result<(), String> {
        let mut current = self.config.lock().unwrap_or_else(|e| e.into_inner());
        save_routing_config(&self.paths, next)?;
        *current = (next.clone(), file_modified(&self.paths));
        Ok(())
    }

    pub fn update_config(&self, mut next: RoutingConfig) -> Result<RoutingConfig, String> {
        // Validate replacement rules and category selectors before saving.
        for rule in &next.replacements {
            ModelQuery::parse(&rule.from)
                .map_err(|e| format!("invalid replacement `from` (`{}`): {e}", rule.from))?;
            ModelQuery::parse(&rule.to)
                .map_err(|e| format!("invalid replacement `to` (`{}`): {e}", rule.to))?;
        }
        if next.default_tier_order.is_empty() {
            next.default_tier_order = PlanTier::default_order();
        }
        next.schema_version = ROUTING_SCHEMA_VERSION;
        for (fam, policy) in &mut next.families {
            policy.family = fam.clone();
            if policy.tier_order.is_empty() {
                policy.tier_order = next.default_tier_order.clone();
            }
        }
        for (id, cat) in &mut next.categories {
            cat.id = id.clone();
        }
        next.normalize_switching();
        next.validate_switching()?;

        self.store(&next)?;
        Ok(next)
    }

    /// Adopt the upstream version (or built-in default) for a single category, clearing any conflict.
    pub fn reset_category(&self, category_id: &str) -> Result<RoutingConfig, String> {
        let mut cfg = self.get_config();
        let target = cfg
            .upstream_conflicts
            .remove(category_id)
            .or_else(|| cfg.upstream_snapshot.get(category_id).cloned())
            .or_else(|| default_work_categories().remove(category_id))
            .ok_or_else(|| format!("no upstream or built-in definition for category `{category_id}`"))?;
        cfg.categories.insert(category_id.to_owned(), target.clone());
        cfg.upstream_snapshot.insert(category_id.to_owned(), target);
        self.update_config(cfg)
    }

    /// Apply a fetched upstream categories payload using 3-way merge and persist.
    pub fn apply_upstream_payload(
        &self,
        source_url: &str,
        payload: &UpstreamCategoriesPayload,
    ) -> Result<CategoriesSyncReport, String> {
        let mut cfg = self.get_config();
        let report = merge_upstream_categories(&mut cfg, source_url, payload, &now_iso());
        self.store(&cfg)?;
        Ok(report)
    }

    /// Fetch upstream categories JSON from `upstream_url` and 3-way merge into local config.
    pub async fn sync_from_upstream(
        &self,
        override_url: Option<&str>,
    ) -> Result<CategoriesSyncReport, String> {
        let url = override_url
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| self.get_config().upstream_url);

        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(12))
            .user_agent(format!("silicon-omni/{}", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| format!("failed to build HTTP client: {e}"))?;

        let resp = client
            .get(&url)
            .send()
            .await
            .map_err(|e| format!("failed to fetch upstream categories from `{url}`: {e}"))?;

        if !resp.status().is_success() {
            return Err(format!(
                "upstream categories server `{url}` returned HTTP {}",
                resp.status()
            ));
        }

        let payload: UpstreamCategoriesPayload = resp
            .json()
            .await
            .map_err(|e| format!("invalid upstream categories JSON from `{url}`: {e}"))?;

        self.apply_upstream_payload(&url, &payload)
    }

    /// Peek or advance the turn counter for a family's accounts in `tier` (`None` = all tiers).
    pub fn next_rr_offset(&self, family: &str, tier: Option<PlanTier>, advance: bool) -> usize {
        let key = format!("{family}:{}", tier.map_or("all", |t| t.as_str()));
        let mut map = self.rr_counters.lock().unwrap_or_else(|e| e.into_inner());
        let entry = map.entry(key).or_insert(0);
        let current = *entry;
        if advance {
            *entry = current.wrapping_add(1);
        }
        current
    }
}

fn file_modified(paths: &OmniPaths) -> Option<SystemTime> {
    std::fs::metadata(paths.routing_file()).and_then(|m| m.modified()).ok()
}

fn read_routing_config(paths: &OmniPaths) -> Option<RoutingConfig> {
    let raw = std::fs::read_to_string(paths.routing_file()).ok()?;
    let mut cfg = serde_json::from_str::<RoutingConfig>(&raw).ok()?;
    if cfg.default_tier_order.is_empty() {
        cfg.default_tier_order = PlanTier::default_order();
    }
    if cfg.upstream_url.trim().is_empty() {
        cfg.upstream_url = DEFAULT_UPSTREAM_CATEGORIES_URL.to_owned();
    }
    cfg.normalize_switching();
    Some(cfg)
}

fn save_routing_config(paths: &OmniPaths, cfg: &RoutingConfig) -> Result<(), String> {
    paths.ensure_layout().map_err(|e| e.to_string())?;
    let bytes = serde_json::to_vec_pretty(cfg).map_err(|e| e.to_string())?;
    atomic_write_private(&paths.routing_file(), &bytes).map_err(|e| e.to_string())
}

// ============================================================================
// Canonical 4-key Model Classifier
// ============================================================================

/// Classify any plugin's `ModelDescriptor` into Omni's canonical 4-key representation
/// (`family`, `name`, `version`, `fixed_effort` + `supports_fast_mode`).
pub fn classify_model_descriptor(plugin_id: &str, model: &ModelDescriptor) -> CanonicalModelInfo {
    let raw_id = model.id.trim();
    let lower_id = raw_id.to_lowercase();
    let slot_lower = model.slot.as_deref().unwrap_or("").to_lowercase();

    let is_local = slot_lower == "ollama"
        || slot_lower == "local"
        || slot_lower == "mlx"
        || lower_id.starts_with("ollama/")
        || lower_id.starts_with("local/")
        || lower_id.starts_with("mlx/");
    let is_openrouter = slot_lower == "openrouter" || lower_id.starts_with("openrouter/");

    // Strip transport prefixes (`openrouter/`, `ollama/`, `anthropic/`, `openai/`, etc.)
    let mut vendor_hint: Option<String> = None;
    let mut slug = lower_id.as_str();
    loop {
        if let Some((prefix, rest)) = slug.split_once('/') {
            match prefix {
                "openrouter" | "ollama" | "local" | "mlx" | "opencode" | "pi" | "antigravity" => {
                    slug = rest;
                    continue;
                }
                "anthropic" | "openai" | "google" | "x-ai" | "xai" | "moonshotai" | "moonshot"
                | "deepseek" | "qwen" | "meta-llama" | "meta" | "mistralai" | "mistral"
                | "z-ai" | "zhipu" | "minimax" => {
                    vendor_hint = Some(normalize_family(prefix));
                    slug = rest;
                    continue;
                }
                _ => break,
            }
        } else {
            break;
        }
    }

    // Strip variant / parameter suffixes after `:` (e.g. `:free`, `:nitro`, `:32b`, `:latest`)
    // and bracketed context window suffixes like `[1m]` or `[200k]`.
    let slug_no_tag = slug.split(':').next().unwrap_or(slug);
    let slug_no_tag = slug_no_tag.split('[').next().unwrap_or(slug_no_tag);

    // Strip date stamp suffixes like `-20251101` or `-20260401`
    let slug_no_date = strip_trailing_date(slug_no_tag);

    // Extract fixed effort suffix if encoded on the model ID (e.g. Antigravity `gemini-4-neon-xhigh`).
    let (core_slug, fixed_effort) = extract_fixed_effort(slug_no_date, plugin_id, model);

    // Parse `(family, name, version)` from the cleaned core slug (with display-name fallback for bare aliases).
    let (family, name, mut version) = parse_family_name_version(
        core_slug,
        vendor_hint.as_deref(),
        &slot_lower,
        plugin_id,
    );

    // If the raw ID was a bare alias like `opus` / `sonnet` / `haiku` with no version,
    // check `model.name` (e.g. `"Claude Opus 4.6"` or `"Claude Opus 5.5"`) for an embedded version!
    if version.is_none() {
        version = extract_version_from_display_name(&model.name);
    }

    let version_str = version.as_ref().map(ToString::to_string);
    let canonical_id = match &version_str {
        Some(v) => format!("{family}/{name}/{v}"),
        None => format!("{family}/{name}"),
    };

    CanonicalModelInfo {
        family,
        name,
        version: version_str,
        fixed_effort,
        supports_fast_mode: model.supports_fast_mode,
        is_local,
        is_openrouter,
        canonical_id,
    }
}

fn strip_trailing_date(s: &str) -> &str {
    if let Some((head, tail)) = s.rsplit_once('-')
        && tail.len() == 8
        && tail.chars().all(|c| c.is_ascii_digit())
        && (tail.starts_with("202") || tail.starts_with("203"))
    {
        return head;
    }
    s
}

fn extract_fixed_effort<'a>(
    slug: &'a str,
    plugin_id: &str,
    model: &ModelDescriptor,
) -> (&'a str, Option<String>) {
    // Only extract trailing effort from IDs where effort is genuinely a variant suffix
    // (e.g. Antigravity `gemini-4-neon-xhigh`, `gemini-3.8-flash-high`, or single-effort variants).
    for (suffix, level) in [
        ("-xhigh", "xhigh"),
        ("-high", "high"),
        ("-medium", "medium"),
        ("-low", "low"),
        ("-max", "max"),
    ] {
        if let Some(base) = slug.strip_suffix(suffix) {
            if !base.is_empty()
                && (plugin_id == "antigravity"
                    || (model.efforts.len() == 1 && model.efforts[0] == level))
            {
                return (base, Some(level.to_owned()));
            }
        }
    }
    (slug, None)
}

fn parse_family_name_version(
    slug: &str,
    vendor_hint: Option<&str>,
    slot_lower: &str,
    plugin_id: &str,
) -> (String, String, Option<ModelVersion>) {
    // Handle bare Claude aliases from Claude Code (`opus`, `sonnet`, `haiku`).
    if matches!(slug, "opus" | "sonnet" | "haiku") {
        return ("claude".into(), slug.to_owned(), None);
    }

    // Claude family: `claude-opus-5-5`, `claude-opus-4.6`, `claude-3-7-sonnet`, `claude-3.5-sonnet`
    if let Some(rest) = slug.strip_prefix("claude-") {
        let parts: Vec<&str> = rest.split('-').filter(|p| !p.is_empty()).collect();
        for known in ["opus", "sonnet", "haiku", "fable"] {
            if let Some(pos) = parts.iter().position(|&p| p == known) {
                let mut ver_parts: Vec<&str> = Vec::new();
                for (i, &p) in parts.iter().enumerate() {
                    if i != pos && is_numeric_or_dotted(p) {
                        ver_parts.push(p);
                    }
                }
                let ver = join_version_tokens(&ver_parts);
                return ("claude".into(), known.to_owned(), ver);
            }
        }
        let (name, ver) = split_generic_name_version(&parts);
        return ("claude".into(), name, ver);
    }

    // Gemini family: `gemini-4-neon`, `gemini-3.8-flash`, `gemini-2.5-pro`, `gemini-4-carbon`
    if let Some(rest) = slug.strip_prefix("gemini-") {
        let parts: Vec<&str> = rest.split('-').filter(|p| !p.is_empty()).collect();
        let mut ver_tokens = Vec::new();
        let mut name_tokens = Vec::new();
        for p in parts {
            if matches!(p, "preview" | "exp" | "latest" | "thinking") {
                continue;
            }
            if is_numeric_or_dotted(p) && ver_tokens.is_empty() {
                ver_tokens.push(p);
            } else {
                name_tokens.push(p);
            }
        }
        let ver = join_version_tokens(&ver_tokens);
        let name = if name_tokens.is_empty() {
            "gemini".into()
        } else {
            name_tokens.join("-")
        };
        return ("gemini".into(), name, ver);
    }

    // GPT / ChatGPT / OpenAI family: `gpt-6-astra`, `gpt-6.1-sol`, `gpt-6.2-terra`, `gpt-5.3-codex`, `gpt-5`, `gpt-4o`
    if let Some(rest) = slug.strip_prefix("gpt-") {
        let parts: Vec<&str> = rest.split('-').filter(|p| !p.is_empty()).collect();
        if let Some(first) = parts.first() {
            if let Some(ver) = ModelVersion::parse(first) {
                let tail: Vec<&str> = parts[1..]
                    .iter()
                    .copied()
                    .filter(|p| !matches!(*p, "preview" | "latest"))
                    .collect();
                let name = if tail.is_empty() {
                    "gpt".into()
                } else {
                    tail.join("-")
                };
                return ("gpt".into(), name, Some(ver));
            }
            // e.g. `gpt-4o`, `gpt-4o-mini`
            if let Some(num_prefix) = leading_digits(first) {
                let ver = ModelVersion::parse(num_prefix);
                return ("gpt".into(), parts.join("-"), ver);
            }
        }
        return ("gpt".into(), rest.to_owned(), None);
    }

    // OpenAI o-series: `o4-mini`, `o3`, `o3-mini`, `o1`
    if (slug.starts_with("o1") || slug.starts_with("o3") || slug.starts_with("o4"))
        && slug
            .as_bytes()
            .get(2)
            .is_none_or(|b| *b == b'-' || *b == b'.')
    {
        let ver = slug
            .get(1..2)
            .and_then(|d| d.parse::<u32>().ok())
            .map(|n| ModelVersion(vec![n]));
        return ("gpt".into(), slug.to_owned(), ver);
    }

    // Kimi family: `kimi-k-pro-3.1`, `kimi-k2`, `kimi-k2.5`, `kimi-k2-thinking`
    if let Some(rest) = slug.strip_prefix("kimi-") {
        let parts: Vec<&str> = rest.split('-').filter(|p| !p.is_empty()).collect();
        if let Some(last) = parts.last()
            && let Some(ver) = ModelVersion::parse(last)
            && parts.len() >= 2
        {
            return ("kimi".into(), parts[..parts.len() - 1].join("-"), Some(ver));
        }
        // `kimi-k2`, `kimi-k2.5`
        if let Some(first) = parts.first()
            && let Some(num) = first.strip_prefix('k')
            && let Some(ver) = ModelVersion::parse(num)
        {
            let name = if parts.len() > 1 {
                format!("k-{}", parts[1..].join("-"))
            } else {
                "k".into()
            };
            return ("kimi".into(), name, Some(ver));
        }
        return ("kimi".into(), rest.to_owned(), None);
    }

    // DeepSeek family: `deepseek-r1`, `deepseek-v3.2`, `deepseek-chat`, `deepseek-coder-v2`
    if let Some(rest) = slug.strip_prefix("deepseek-") {
        if let Some(v) = rest.strip_prefix('r').and_then(|s| {
            let num = s.split('-').next().unwrap_or(s);
            ModelVersion::parse(num)
        }) {
            return ("deepseek".into(), "r1".into(), Some(v));
        }
        if let Some(v) = rest.strip_prefix('v').and_then(|s| {
            let num = s.split('-').next().unwrap_or(s);
            ModelVersion::parse(num)
        }) {
            let series = v
                .0
                .first()
                .map(|major| format!("v{major}"))
                .unwrap_or_else(|| "v3".into());
            return ("deepseek".into(), series, Some(v));
        }
        let parts: Vec<&str> = rest.split('-').filter(|p| !p.is_empty()).collect();
        let (name, ver) = split_generic_name_version(&parts);
        return ("deepseek".into(), name, ver);
    }

    // Qwen family: `qwen3-coder`, `qwen2.5-coder`, `qwen-3-235b`
    if let Some(rest) = slug.strip_prefix("qwen") {
        let rest_trimmed = rest.trim_start_matches('-');
        let parts: Vec<&str> = rest_trimmed.split('-').filter(|p| !p.is_empty()).collect();
        if let Some(first) = parts.first()
            && let Some(ver) = ModelVersion::parse(first)
        {
            let tail: Vec<&str> = parts[1..]
                .iter()
                .copied()
                .filter(|p| !is_param_size(p))
                .collect();
            let name = if tail.is_empty() {
                "qwen".into()
            } else {
                tail.join("-")
            };
            return ("qwen".into(), name, Some(ver));
        }
        let (name, ver) = split_generic_name_version(&parts);
        return ("qwen".into(), name, ver);
    }

    // Llama family: `llama-4-maverick`, `llama-3.3-70b-instruct`, `llama3.3`
    if let Some(rest) = slug.strip_prefix("llama") {
        let rest_trimmed = rest.trim_start_matches('-');
        let parts: Vec<&str> = rest_trimmed.split('-').filter(|p| !p.is_empty()).collect();
        if let Some(first) = parts.first()
            && let Some(ver) = ModelVersion::parse(first)
        {
            let tail: Vec<&str> = parts[1..]
                .iter()
                .copied()
                .filter(|p| !is_param_size(p) && !matches!(*p, "instruct" | "chat"))
                .collect();
            let name = if tail.is_empty() {
                "llama".into()
            } else {
                tail.join("-")
            };
            return ("llama".into(), name, Some(ver));
        }
        let (name, ver) = split_generic_name_version(&parts);
        return ("llama".into(), name, ver);
    }

    // Grok family: `grok-4`, `grok-3-mini`
    if let Some(rest) = slug.strip_prefix("grok-") {
        let parts: Vec<&str> = rest.split('-').filter(|p| !p.is_empty()).collect();
        if let Some(first) = parts.first()
            && let Some(ver) = ModelVersion::parse(first)
        {
            let name = if parts.len() > 1 {
                parts[1..].join("-")
            } else {
                "grok".into()
            };
            return ("grok".into(), name, Some(ver));
        }
        return ("grok".into(), rest.to_owned(), None);
    }

    // Generic fallback
    let parts: Vec<&str> = slug.split('-').filter(|p| !p.is_empty()).collect();
    if let Some(fam) = vendor_hint {
        let (name, ver) = split_generic_name_version(&parts);
        return (fam.to_owned(), name, ver);
    }
    if parts.len() >= 2 {
        let fam = normalize_family(parts[0]);
        let (name, ver) = split_generic_name_version(&parts[1..]);
        return (fam, name, ver);
    }

    let fallback_fam = if !slot_lower.is_empty() && !matches!(slot_lower, "openrouter" | "ollama" | "opencode") {
        normalize_family(slot_lower)
    } else {
        normalize_family(plugin_id)
    };
    (fallback_fam, slug.to_owned(), None)
}

fn is_numeric_or_dotted(s: &str) -> bool {
    !s.is_empty()
        && s.chars().all(|c| c.is_ascii_digit() || c == '.')
        && s.chars().any(|c| c.is_ascii_digit())
}

fn is_param_size(s: &str) -> bool {
    let lower = s.to_lowercase();
    if let Some(num) = lower.strip_suffix('b') {
        return !num.is_empty() && num.chars().all(|c| c.is_ascii_digit() || c == '.');
    }
    false
}

fn leading_digits(s: &str) -> Option<&str> {
    let end = s
        .bytes()
        .take_while(|b| b.is_ascii_digit() || *b == b'.')
        .count();
    if end > 0 { Some(&s[..end]) } else { None }
}

fn join_version_tokens(tokens: &[&str]) -> Option<ModelVersion> {
    if tokens.is_empty() {
        return None;
    }
    let joined = tokens.join(".");
    ModelVersion::parse(&joined)
}

fn split_generic_name_version(parts: &[&str]) -> (String, Option<ModelVersion>) {
    let mut name_parts = Vec::new();
    let mut ver_parts = Vec::new();
    for &p in parts {
        if is_numeric_or_dotted(p) && ver_parts.len() < 2 {
            ver_parts.push(p);
        } else if !is_param_size(p) {
            name_parts.push(p);
        }
    }
    let name = if name_parts.is_empty() {
        parts.join("-")
    } else {
        name_parts.join("-")
    };
    (name, join_version_tokens(&ver_parts))
}

fn extract_version_from_display_name(display_name: &str) -> Option<ModelVersion> {
    for tok in display_name.split(|c: char| c.is_whitespace() || matches!(c, '(' | ')' | ',' | '[' | ']')) {
        let t = tok.trim_start_matches('v');
        if is_numeric_or_dotted(t) && t.len() <= 8 {
            if let Some(v) = ModelVersion::parse(t) {
                return Some(v);
            }
        }
    }
    None
}

// ============================================================================
// Plan Tier Detection
// ============================================================================

/// Infer the subscription / billing tier for an account + model slot.
///
/// Default ladder: `20x > 10x > team > 1x > local > api`.
pub fn detect_plan_tier(
    account_id: &str,
    plugin_id: &str,
    model_slot: Option<&str>,
    is_local: bool,
    limits: Option<&AccountLimitsReport>,
    config: &RoutingConfig,
) -> PlanTier {
    if let Some(&override_tier) = config.account_tier_overrides.get(account_id) {
        return override_tier;
    }

    if is_local || model_slot.is_some_and(|s| s.eq_ignore_ascii_case("ollama")) {
        return PlanTier::Local;
    }

    if model_slot.is_some_and(|s| s.eq_ignore_ascii_case("openrouter")) {
        return PlanTier::Api;
    }

    if let Some(plan) = limits.and_then(|l| l.plan.as_ref()) {
        let tier_lower = plan.tier_id.as_deref().unwrap_or("").to_lowercase();
        let name_lower = plan.display_name.as_deref().unwrap_or("").to_lowercase();
        let combined = format!("{tier_lower} {name_lower}");

        if combined.contains("20x")
            || combined.contains("ultra")
            || (plugin_id == "codex" && tier_lower == "pro")
        {
            return PlanTier::Plan20x;
        }
        if combined.contains("10x") || combined.contains("5x") || combined.contains("max") {
            return PlanTier::Plan10x;
        }
        if combined.contains("team")
            || combined.contains("business")
            || combined.contains("enterprise")
        {
            return PlanTier::Team;
        }
        if tier_lower == "api_key"
            || matches!(
                plan.billing_model,
                BillingModel::PayAsYouGo | BillingModel::PrepaidCredits
            )
        {
            return PlanTier::Api;
        }
        if plan.billing_model == BillingModel::Local {
            return PlanTier::Local;
        }
        if matches!(
            plan.billing_model,
            BillingModel::Subscription | BillingModel::HybridOverage | BillingModel::Free
        ) {
            return PlanTier::Plan1x;
        }
    }

    // Sensible defaults before limits have been queried.
    match plugin_id {
        "opencode" | "pi" => PlanTier::Api,
        _ => PlanTier::Plan1x,
    }
}

/// Check if an account's cached limits indicate it is currently healthy (authenticated & not exhausted).
pub fn is_account_healthy(limits: Option<&AccountLimitsReport>) -> bool {
    let Some(rep) = limits else {
        return true;
    };
    if !rep.authenticated {
        return false;
    }
    let primary: Vec<_> = rep
        .meters
        .iter()
        .filter(|m| !m.is_overage && m.state != MeterState::Disabled && m.state != MeterState::Locked)
        .collect();
    if primary.is_empty() {
        return true;
    }
    !primary.iter().any(|m| {
        m.state == MeterState::Exhausted || m.used_ratio.is_some_and(|r| r >= 0.9999)
    })
}

// ============================================================================
// Replacement Rules Engine
// ============================================================================

#[derive(Debug, Clone)]
enum CapturedValue {
    Text(String),
    Version(VersionConstraint),
    Effort(EffortSpec),
    Fast(FastSpec),
}

/// Apply enabled replacement rules (e.g. `claude/opus/>4.5/x/y -> gemini/neon/4/x/y`) to a query.
///
/// Returns `(final_query, Option<(rule_id, rule_summary)>)`.
pub fn apply_replacement_rules(
    query: &ModelQuery,
    rules: &[ReplacementRule],
    latest_known_versions: &HashMap<(String, String), ModelVersion>,
) -> (ModelQuery, Option<(String, String)>) {
    let mut current = query.clone();
    let mut applied: Option<(String, String)> = None;
    let mut seen_signatures: HashSet<String> = HashSet::new();
    seen_signatures.insert(current.to_full_string());

    for _depth in 0..8 {
        let mut matched_any = false;
        for rule in rules {
            if !rule.enabled {
                continue;
            }
            let Ok(pattern) = ModelQuery::parse(&rule.from) else {
                continue;
            };
            let Ok(template) = ModelQuery::parse(&rule.to) else {
                continue;
            };

            let latest_known = current
                .name
                .as_ref()
                .and_then(|n| latest_known_versions.get(&(current.family.clone(), n.clone())));

            if let Some(captures) = match_query_pattern(&current, &pattern, latest_known) {
                let rewritten = substitute_template(&template, &captures);
                let sig = rewritten.to_full_string();
                if seen_signatures.insert(sig) {
                    applied = Some((rule.id.clone(), format!("{} -> {}", rule.from, rule.to)));
                    current = rewritten;
                    matched_any = true;
                    break;
                }
            }
        }
        if !matched_any {
            break;
        }
    }

    (current, applied)
}

fn match_query_pattern(
    incoming: &ModelQuery,
    pattern: &ModelQuery,
    latest_known: Option<&ModelVersion>,
) -> Option<HashMap<String, CapturedValue>> {
    let mut caps = HashMap::new();

    // 1. Family
    if pattern.family != "*" {
        if is_var_slot(&pattern.family) {
            caps.insert(
                var_name(&pattern.family),
                CapturedValue::Text(incoming.family.clone()),
            );
        } else if pattern.family != incoming.family {
            return None;
        }
    }

    // 2. Name
    if let Some(ref pat_name) = pattern.name {
        if pat_name != "*" {
            if is_var_slot(pat_name) {
                if let Some(ref inc_name) = incoming.name {
                    caps.insert(var_name(pat_name), CapturedValue::Text(inc_name.clone()));
                }
            } else if incoming.name.as_deref() != Some(pat_name.as_str()) {
                return None;
            }
        }
    }

    // 3. Version
    match &pattern.version {
        VersionConstraint::Any => {}
        VersionConstraint::Var(v) => {
            caps.insert(v.clone(), CapturedValue::Version(incoming.version.clone()));
        }
        pat_ver => {
            if !pat_ver.matches_query_constraint(&incoming.version, latest_known) {
                return None;
            }
        }
    }

    // 4. Effort
    match &pattern.effort {
        EffortSpec::Any => {}
        EffortSpec::Var(v) => {
            caps.insert(v.clone(), CapturedValue::Effort(incoming.effort.clone()));
        }
        EffortSpec::Default => {
            // If rule omits effort (default), match any incoming effort when rule has no explicit effort slot
            // unless user explicitly wrote `/default`? Allow matching any incoming effort for ergonomics.
        }
        EffortSpec::Exact(pat_eff) => {
            if incoming.effort.resolved_level() != pat_eff.as_str() {
                return None;
            }
        }
    }

    // 5. Fast
    match &pattern.fast {
        FastSpec::Any => {}
        FastSpec::Var(v) => {
            caps.insert(v.clone(), CapturedValue::Fast(incoming.fast.clone()));
        }
        FastSpec::Default => {}
        FastSpec::Exact(pat_fast) => {
            if incoming.fast.is_fast() != *pat_fast {
                return None;
            }
        }
    }

    Some(caps)
}

fn substitute_template(
    template: &ModelQuery,
    caps: &HashMap<String, CapturedValue>,
) -> ModelQuery {
    let family = if is_var_slot(&template.family) {
        match caps.get(&var_name(&template.family)) {
            Some(CapturedValue::Text(t)) => t.clone(),
            _ => template.family.clone(),
        }
    } else {
        template.family.clone()
    };

    let name = match &template.name {
        Some(n) if is_var_slot(n) => match caps.get(&var_name(n)) {
            Some(CapturedValue::Text(t)) => Some(t.clone()),
            _ => None,
        },
        other => other.clone(),
    };

    let version = match &template.version {
        VersionConstraint::Var(v) => match caps.get(v) {
            Some(CapturedValue::Version(vc)) => vc.clone(),
            _ => VersionConstraint::Latest,
        },
        other => other.clone(),
    };

    let effort = match &template.effort {
        EffortSpec::Var(v) => match caps.get(v) {
            Some(CapturedValue::Effort(e)) => e.clone(),
            _ => EffortSpec::Default,
        },
        other => other.clone(),
    };

    let fast = match &template.fast {
        FastSpec::Var(v) => match caps.get(v) {
            Some(CapturedValue::Fast(f)) => f.clone(),
            _ => FastSpec::Default,
        },
        other => other.clone(),
    };

    let mut out = ModelQuery {
        raw: String::new(),
        family,
        name,
        version,
        effort,
        fast,
    };
    out.raw = out.to_canonical_string();
    out
}

fn is_var_slot(s: &str) -> bool {
    (s.starts_with('$') && s.len() > 1) || (s.len() == 1 && s.as_bytes()[0].is_ascii_alphabetic())
}

fn var_name(s: &str) -> String {
    s.strip_prefix('$').unwrap_or(s).to_owned()
}

// ============================================================================
// Route Resolution
// ============================================================================

/// Resolve an ordered list of selectors (canonical queries, work categories, or explicit `<account>/<model>` targets)
/// into a ranked list of concrete `(account, model, effort, fast_mode)` candidates.
#[allow(clippy::too_many_arguments)]
pub fn resolve_route(
    selectors: &[String],
    explicit_effort_override: Option<&str>,
    explicit_fast_override: Option<bool>,
    models: &[AccountModelEntry],
    known_account_ids: &HashSet<String>,
    limits_by_account: &HashMap<String, AccountLimitsReport>,
    live: &LiveState,
    config: &RoutingConfig,
    routing_store: &RoutingStore,
    advance_round_robin: bool,
) -> RouteResolution {
    if selectors.is_empty() {
        return RouteResolution {
            matched: false,
            selected: None,
            candidates: Vec::new(),
            steps: Vec::new(),
            error: Some("no model selectors provided".into()),
        };
    }

    // Track `(family, tier)` pairs we already advanced RR for during this resolution call
    // so one session doesn't advance the same RR counter twice if multiple selectors touch the same tier.
    let mut rr_used: HashMap<(String, Option<PlanTier>), usize> = HashMap::new();
    let mut collect = |selectors: &[String],
                       effort: Option<&str>,
                       fast: Option<bool>,
                       models: &[AccountModelEntry]| {
        collect_candidates(
            selectors,
            effort,
            fast,
            models,
            known_account_ids,
            limits_by_account,
            live,
            config,
            routing_store,
            advance_round_robin,
            &mut rr_used,
        )
    };
    let (found, mut steps) =
        collect(selectors, explicit_effort_override, explicit_fast_override, models);

    // Apply each family's switching algorithm: a custom rule puts its destination in the
    // account's place, and accounts past their switch point go behind the others.
    let mut placed: Vec<Placed> = Vec::new();
    let mut seen: HashSet<(String, String)> = HashSet::new();
    let mut queue = VecDeque::from(found);
    while let Some(mut cand) = queue.pop_front() {
        if !seen.insert((cand.account_id.clone(), cand.model.clone())) {
            continue;
        }
        cand.healthy &= !live.refused.contains(&cand.spec);
        let algorithm =
            config.switch_algorithm_for(cand.canonical.as_ref().map(|c| c.family.as_str()));
        let slot = models
            .iter()
            .find(|m| m.account_id == cand.account_id && m.model.id == cand.model)
            .and_then(|m| m.model.slot.as_deref());
        let report = limits_by_account.get(&cand.account_id);
        let usage = |window| {
            if live.spent.as_ref() == Some(&cand.spec) {
                return Some(100.0);
            }
            used_percent(report, window, slot, cand.canonical.as_ref())
        };
        let rule = matching_rule(&algorithm, &cand.account_id, usage);
        let past_point = past_switch_point(&algorithm, &cand.account_id, usage).is_some();
        cand.used_percent = usage(algorithm.window_secs).map(|u| u as u8);
        let rank = if !cand.healthy { 2 } else { u8::from(past_point) };
        let Some((rule, reason)) = rule else {
            placed.push(Placed { rank, rule_targets: Vec::new(), cand });
            continue;
        };
        let effort = cand.effort.as_deref();
        let fast = Some(cand.fast_mode);
        let mut targets = if known_account_ids.contains(&rule.to) {
            // A bare account id: the same model there, otherwise that account's first model.
            // The exact id goes first, because canonical names do not tell `opus[1m]` from `opus`.
            let own: Vec<AccountModelEntry> = models
                .iter()
                .filter(|m| m.account_id == rule.to && !is_non_interactive_variant(&m.model.id))
                .cloned()
                .collect();
            let same_id = own.iter().find(|m| m.model.id == cand.model).map(|m| vec![m.spec.clone()]);
            let same_name = cand
                .canonical
                .as_ref()
                .map(|c| vec![c.canonical_id.clone(), format!("{}/{}", c.family, c.name)]);
            let first = own.first().map(|m| vec![m.spec.clone()]);
            [same_id, same_name, first]
                .iter()
                .flatten()
                .map(|selectors| {
                    let mut found = collect(selectors, effort, fast, &own).0;
                    // A family's own fallback list can name other accounts.
                    found.retain(|c| c.account_id == rule.to);
                    found
                })
                .find(|found| !found.is_empty())
                .unwrap_or_default()
        } else {
            collect(std::slice::from_ref(&rule.to), effort, fast, models).0
        };
        // The rule also points here, for example from Opus to Haiku on the same account. Then this
        // stays an option, whatever the switch point says, but other destinations go first.
        let offered = targets.len();
        targets.retain(|t| t.spec != cand.spec);
        let rank = if offered > targets.len() && cand.healthy { 0 } else { rank };
        if offered == 0 {
            steps.push(RouteStepTrace {
                input: rule.to.clone(),
                expanded_from_category: None,
                rewritten_to: None,
                rule_id: Some(rule.id.clone()),
                matched_count: 0,
                note: Some(format!("{reason}, but no available model matched its destination")),
            });
        }
        let rule_targets = targets.iter().map(|t| t.spec.clone()).collect();
        while let Some(mut target) = targets.pop() {
            target.switch_reason = Some(reason.clone());
            queue.push_front(target);
        }
        placed.push(Placed { rank, rule_targets, cand });
    }
    // A rule counts only if it leads, directly or through other rules, to an account that can
    // take the session. Otherwise (used up, deleted, a loop) its account keeps its own rank.
    let mut ready: HashMap<String, bool> = placed
        .iter()
        .filter(|p| p.rule_targets.is_empty())
        .map(|p| (p.cand.spec.clone(), p.rank == 0))
        .collect();
    loop {
        let before = ready.len();
        for p in placed.iter_mut() {
            if ready.contains_key(&p.cand.spec) {
                continue;
            }
            let targets: Vec<Option<bool>> =
                p.rule_targets.iter().map(|t| ready.get(t).copied()).collect();
            if targets.contains(&Some(true)) {
                p.rank = p.rank.max(1);
                ready.insert(p.cand.spec.clone(), true);
            } else if targets.iter().all(|t| *t == Some(false)) {
                ready.insert(p.cand.spec.clone(), p.rank == 0);
            }
        }
        if ready.len() == before {
            break;
        }
    }
    // Keep configured order within each group, trying known exhausted accounts last
    // across the whole chain, including explicit account/model selectors.
    placed.sort_by_key(|p| p.rank);
    let all_candidates: Vec<ResolvedCandidate> = placed.into_iter().map(|p| p.cand).collect();

    if all_candidates.is_empty() {
        let summary = selectors.join(" -> ");
        RouteResolution {
            matched: false,
            selected: None,
            candidates: Vec::new(),
            steps,
            error: Some(format!(
                "no available provider/model could satisfy route `{summary}` (check authenticated accounts, available local models, or version constraints)"
            )),
        }
    } else {
        let selected = all_candidates.first().cloned();
        RouteResolution {
            matched: true,
            selected,
            candidates: all_candidates,
            steps,
            error: None,
        }
    }
}

/// A candidate and its place: 0 ready, 1 only if nothing better is left, 2 used up or unavailable.
struct Placed {
    rank: u8,
    /// Where a custom rule sends sessions from this candidate.
    rule_targets: Vec<String>,
    cand: ResolvedCandidate,
}

/// Expand selectors into candidates in the order their selectors, tiers and strategy give.
#[allow(clippy::too_many_arguments)]
fn collect_candidates(
    selectors: &[String],
    explicit_effort_override: Option<&str>,
    explicit_fast_override: Option<bool>,
    models: &[AccountModelEntry],
    known_account_ids: &HashSet<String>,
    limits_by_account: &HashMap<String, AccountLimitsReport>,
    live: &LiveState,
    config: &RoutingConfig,
    routing_store: &RoutingStore,
    advance_round_robin: bool,
    rr_used: &mut HashMap<(String, Option<PlanTier>), usize>,
) -> (Vec<ResolvedCandidate>, Vec<RouteStepTrace>) {
    // Precompute highest known version per `(family, name)` across the live catalog
    // so replacement rules like `claude/opus/>4.5/x/y` also match `claude/opus/latest/high/fast`.
    let mut latest_known: HashMap<(String, String), ModelVersion> = HashMap::new();
    for entry in models {
        let info = entry
            .canonical
            .clone()
            .unwrap_or_else(|| classify_model_descriptor(&entry.plugin_id, &entry.model));
        if let Some(ver) = info.version.as_deref().and_then(ModelVersion::parse) {
            let key = (info.family, info.name);
            latest_known
                .entry(key)
                .and_modify(|cur| {
                    if ver > *cur {
                        *cur = ver.clone();
                    }
                })
                .or_insert(ver);
        }
    }

    let mut all_candidates: Vec<ResolvedCandidate> = Vec::new();
    let mut seen_keys: HashSet<(String, String)> = HashSet::new();
    let mut steps: Vec<RouteStepTrace> = Vec::new();

    // Expand top-level selectors (work categories expand into their ordered model lists).
    let mut expanded_work: Vec<(String, Option<String>)> = Vec::new();
    for raw_sel in selectors {
        let sel = raw_sel.trim();
        if sel.is_empty() {
            continue;
        }
        if let Some(cat_id) = match_category_selector(sel, config) {
            if let Some(cat) = config.categories.get(&cat_id) {
                if cat.models.is_empty() {
                    steps.push(RouteStepTrace {
                        input: sel.to_owned(),
                        expanded_from_category: Some(cat_id),
                        rewritten_to: None,
                        rule_id: None,
                        matched_count: 0,
                        note: Some("work category has no configured models".into()),
                    });
                } else {
                    for m in &cat.models {
                        expanded_work.push((m.clone(), Some(cat_id.clone())));
                    }
                }
                continue;
            }
        }
        expanded_work.push((sel.to_owned(), None));
    }

    // Explicit selectors take priority. Append each family's configured backups
    // once, even if its primary matched but later fails during a turn.
    let mut expanded_families = HashSet::new();
    let mut work = VecDeque::from(expanded_work);
    while let Some((selector, from_category)) = work.pop_front() {
        // 1. Check explicit `<account_id>/<model_id>` target (preserves 100% backward compatibility!).
        if let Some((acct_id, model_id)) = parse_explicit_account_target(&selector, known_account_ids) {
            let lim = limits_by_account.get(&acct_id);
            let healthy = is_account_healthy(lim);
            let existing = models
                .iter()
                .find(|m| m.account_id == acct_id && m.model.id == model_id);
            let plugin_id = existing
                .map(|m| m.plugin_id.clone())
                .unwrap_or_else(|| "unknown".into());
            let account_label = existing
                .map(|m| m.account_label.clone())
                .unwrap_or_else(|| acct_id.clone());
            let canonical = existing.and_then(|m| m.canonical.clone());
            let is_local = canonical.as_ref().is_some_and(|c| c.is_local);
            let slot = existing.and_then(|m| m.model.slot.as_deref());
            let tier = detect_plan_tier(&acct_id, &plugin_id, slot, is_local, lim, config);

            let key = (acct_id.clone(), model_id.clone());
            let mut matched = 0;
            if seen_keys.insert(key) {
                all_candidates.push(ResolvedCandidate {
                    spec: format!("{acct_id}/{model_id}"),
                    account_id: acct_id,
                    account_label,
                    plugin_id,
                    model: model_id,
                    effort: explicit_effort_override.map(ToOwned::to_owned),
                    fast_mode: explicit_fast_override.unwrap_or(false),
                    tier,
                    canonical,
                    matched_selector: selector.clone(),
                    rewritten_by: None,
                    category: from_category.clone(),
                    healthy,
                    used_percent: None,
                    switch_reason: None,
                });
                matched = 1;
            }
            steps.push(RouteStepTrace {
                input: selector,
                expanded_from_category: from_category,
                rewritten_to: None,
                rule_id: None,
                matched_count: matched,
                note: Some("explicit account/model target".into()),
            });
            continue;
        }

        // 2. Parse as canonical 4-key + fast `ModelQuery`.
        let parsed = match ModelQuery::parse(&selector) {
            Ok(q) => q,
            Err(err) => {
                steps.push(RouteStepTrace {
                    input: selector,
                    expanded_from_category: from_category,
                    rewritten_to: None,
                    rule_id: None,
                    matched_count: 0,
                    note: Some(err),
                });
                continue;
            }
        };

        // 3. Apply replacement rules!
        let (effective_query, rule_applied) =
            apply_replacement_rules(&parsed, &config.replacements, &latest_known);

        // Determine effective effort & fast mode (query explicit value wins; otherwise explicit session override; otherwise defaults).
        let requested_effort = match &effective_query.effort {
            EffortSpec::Exact(e) => e.clone(),
            _ => explicit_effort_override
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "medium".into()),
        };
        let requested_fast = match &effective_query.fast {
            FastSpec::Exact(b) => *b,
            _ => explicit_fast_override.unwrap_or(false),
        };

        // 4. Resolve against live available catalog (never installs local models!).
        let mut matched_for_selector = resolve_canonical_query(
            &effective_query,
            &requested_effort,
            requested_fast,
            models,
            &latest_known,
            limits_by_account,
            live,
            config,
            routing_store,
            advance_round_robin,
            rr_used,
            &selector,
            rule_applied.as_ref().map(|(_, desc)| desc.clone()),
            from_category.clone(),
        );

        let mut added = 0usize;
        for cand in matched_for_selector.drain(..) {
            let key = (cand.account_id.clone(), cand.model.clone());
            if seen_keys.insert(key) {
                all_candidates.push(cand);
                added += 1;
            }
        }

        if let Some(policy) = config.families.get(&effective_query.family)
            && expanded_families.insert(effective_query.family.clone())
        {
            for fallback in &policy.fallback_models {
                work.push_back((fallback.clone(), from_category.clone()));
            }
        }

        let note = if added == 0 {
            Some(format!(
                "no available model matched `{}`",
                effective_query.to_canonical_string()
            ))
        } else {
            None
        };
        steps.push(RouteStepTrace {
            input: selector,
            expanded_from_category: from_category,
            rewritten_to: rule_applied
                .as_ref()
                .map(|_| effective_query.to_canonical_string()),
            rule_id: rule_applied.map(|(id, _)| id),
            matched_count: added,
            note,
        });
    }

    (all_candidates, steps)
}

fn match_category_selector(sel: &str, config: &RoutingConfig) -> Option<String> {
    if let Some(rest) = sel.strip_prefix("category:") {
        let id = rest.trim().to_lowercase();
        return config.categories.contains_key(&id).then_some(id);
    }
    if let Some(rest) = sel.strip_prefix('@') {
        let id = rest.trim().to_lowercase();
        return config.categories.contains_key(&id).then_some(id);
    }
    let lower = sel.trim().to_lowercase();
    if !lower.contains('/') && !lower.contains(' ') && config.categories.contains_key(&lower) {
        return Some(lower);
    }
    None
}

fn parse_explicit_account_target(
    selector: &str,
    known_account_ids: &HashSet<String>,
) -> Option<(String, String)> {
    let stripped = selector.strip_prefix("account:");
    if let Some(spec) = stripped {
        let (acct, model) = spec.split_once('/')?;
        if !acct.is_empty() && !model.is_empty() {
            return Some((acct.to_owned(), model.to_owned()));
        }
        return None;
    }
    if let Some((acct, model)) = selector.split_once('/')
        && known_account_ids.contains(acct)
        && !model.is_empty()
    {
        return Some((acct.to_owned(), model.to_owned()));
    }
    None
}

fn is_non_interactive_variant(model_id: &str) -> bool {
    let lower = model_id.to_lowercase();
    lower.ends_with(":batch")
        || lower.ends_with(":embedding")
        || lower.ends_with(":rerank")
        || lower.contains("/batch/")
}

fn is_latest_tracking_alias(entry: &AccountModelEntry, info: &CanonicalModelInfo) -> bool {
    if info.version.is_some() {
        return false;
    }
    let id_lower = entry.model.id.trim().to_lowercase();
    let name_lower = entry.model.name.to_lowercase();
    (entry.plugin_id == "claude-code" && matches!(id_lower.as_str(), "opus" | "sonnet" | "haiku"))
        || name_lower.contains("(latest)")
}

fn variant_suffix_penalty(model_id: &str) -> usize {
    let lower = model_id.to_lowercase();
    if lower.contains(':') || lower.contains('[') {
        1
    } else {
        0
    }
}

#[allow(clippy::too_many_arguments)]
fn resolve_canonical_query(
    query: &ModelQuery,
    requested_effort: &str,
    requested_fast: bool,
    models: &[AccountModelEntry],
    latest_known: &HashMap<(String, String), ModelVersion>,
    limits_by_account: &HashMap<String, AccountLimitsReport>,
    live: &LiveState,
    config: &RoutingConfig,
    routing_store: &RoutingStore,
    advance_round_robin: bool,
    rr_used: &mut HashMap<(String, Option<PlanTier>), usize>,
    original_selector: &str,
    rewritten_by: Option<String>,
    category: Option<String>,
) -> Vec<ResolvedCandidate> {
    let policy = config
        .families
        .get(&query.family)
        .cloned()
        .unwrap_or_else(|| {
            let mut p = FamilyRoutingPolicy::default_for(&query.family);
            p.tier_order = config.default_tier_order.clone();
            p
        });

    let algorithm = config.switch_algorithm_for(Some(&query.family));
    // "One at a time" uses its accounts in the given order, ahead of the tier ladder.
    let mut pinned_accounts = policy.pinned_accounts.clone();
    if algorithm.strategy == SwitchStrategy::DrainFirst {
        pinned_accounts.extend(algorithm.account_order.iter().cloned());
    }

    let disabled: HashSet<&str> = policy.disabled_accounts.iter().map(String::as_str).collect();

    // Step 1: Filter matching catalog entries.
    struct ScoredEntry<'a> {
        entry: &'a AccountModelEntry,
        info: CanonicalModelInfo,
        version: Option<ModelVersion>,
        tier: PlanTier,
        tier_rank: usize,
        pinned_rank: usize,
        healthy: bool,
        effort_distance: usize,
        fast_match_bonus: usize,
    }

    let mut matched: Vec<ScoredEntry<'_>> = Vec::new();
    for entry in models {
        if disabled.contains(entry.account_id.as_str()) {
            continue;
        }
        let lim = limits_by_account.get(&entry.account_id);
        // Skip explicitly unauthenticated accounts (unless local).
        let info = entry
            .canonical
            .clone()
            .unwrap_or_else(|| classify_model_descriptor(&entry.plugin_id, &entry.model));

        if !info.is_local && lim.is_some_and(|l| !l.authenticated) {
            continue;
        }

        // Never route interactive sessions to OpenRouter `:batch` / `:embedding` endpoints.
        if is_non_interactive_variant(&entry.model.id) {
            continue;
        }

        // Family match (no cross-family fallback by default).
        if query.family != "*" && info.family != query.family {
            continue;
        }
        // Name match (no cross-model fallback by default when name is specified).
        if let Some(ref req_name) = query.name {
            if info.name != *req_name {
                continue;
            }
        }

        // Bare provider "latest" aliases (such as Claude Code's `opus`/`sonnet`/`haiku`)
        // track the current latest version for `(family, name)` — infer from `latest_known`
        // so they satisfy version ranges like `>4.5` and round-robin fairly within the same tier.
        let alias_tracks_latest = is_latest_tracking_alias(entry, &info);
        let ver = info
            .version
            .as_deref()
            .and_then(ModelVersion::parse)
            .or_else(|| {
                if alias_tracks_latest {
                    latest_known
                        .get(&(info.family.clone(), info.name.clone()))
                        .cloned()
                } else {
                    None
                }
            });

        let version_ok = if ver.is_none()
            && alias_tracks_latest
            && matches!(
                query.version,
                VersionConstraint::Latest | VersionConstraint::Gt(_) | VersionConstraint::Gte(_)
            )
        {
            true
        } else {
            query.version.matches_version(ver.as_ref())
        };
        if !version_ok {
            continue;
        }

        let tier = detect_plan_tier(
            &entry.account_id,
            &entry.plugin_id,
            entry.model.slot.as_deref(),
            info.is_local,
            lim,
            config,
        );
        let tier_rank = policy
            .tier_order
            .iter()
            .position(|&t| t == tier)
            .unwrap_or(policy.tier_order.len());
        let pinned_rank = pinned_accounts
            .iter()
            .position(|a| a == &entry.account_id)
            .unwrap_or(usize::MAX);
        let healthy = is_account_healthy(lim);

        let effort_distance = score_effort_distance(&info, &entry.model, requested_effort);
        let fast_match_bonus = if requested_fast && entry.model.supports_fast_mode {
            0
        } else if requested_fast {
            1
        } else {
            0
        };

        matched.push(ScoredEntry {
            entry,
            info,
            version: ver,
            tier,
            tier_rank,
            pinned_rank,
            healthy,
            effort_distance,
            fast_match_bonus,
        });
    }

    if matched.is_empty() {
        return Vec::new();
    }

    // Step 2: When `VersionConstraint::Latest` is requested and a specific `name` is set,
    // pick the highest numeric version available (while keeping unversioned aliases like
    // Claude Code's `opus` alongside the latest version since they track latest).
    if matches!(query.version, VersionConstraint::Latest) {
        let max_ver = matched
            .iter()
            .filter_map(|m| m.version.as_ref())
            .max()
            .cloned();
        if let Some(ref max_v) = max_ver {
            // Keep models at max version OR unversioned aliases (like Claude Code `opus`).
            matched.retain(|m| match &m.version {
                Some(v) => v == max_v,
                None => true,
            });
        }
    }

    // Step 3: For each `(account_id, canonical_id)` group (e.g. Antigravity exposing
    // `gemini-4-neon-low`, `-medium`, `-high`, `-xhigh` on the same account),
    // keep the single best-matching variant for the requested effort & fast mode.
    let mut best_per_acct_model: HashMap<(String, String), ScoredEntry<'_>> = HashMap::new();
    for item in matched {
        let key = (
            item.entry.account_id.clone(),
            item.info.canonical_id.clone(),
        );
        let replace = match best_per_acct_model.get(&key) {
            None => true,
            Some(cur) => (
                item.fast_match_bonus,
                item.effort_distance,
                variant_suffix_penalty(&item.entry.model.id),
                &item.entry.model.id,
            ) < (
                cur.fast_match_bonus,
                cur.effort_distance,
                variant_suffix_penalty(&cur.entry.model.id),
                &cur.entry.model.id,
            ),
        };
        if replace {
            best_per_acct_model.insert(key, item);
        }
    }

    let mut deduped: Vec<ScoredEntry<'_>> = best_per_acct_model.into_values().collect();

    // Step 4: Group by `(pinned_rank, tier_rank, healthy_rank, fast_match_bonus)`
    // and let the switching algorithm order the accounts within each bucket.
    //
    // Pinned accounts come first in explicit pinned order; then healthy tiers in `policy.tier_order`;
    // then exhausted accounts as last-resort fallback.
    let mut pinned: Vec<ScoredEntry<'_>> = Vec::new();
    let mut by_tier_healthy: BTreeMap<(usize, Option<PlanTier>), Vec<ScoredEntry<'_>>> = BTreeMap::new();
    let mut exhausted: Vec<ScoredEntry<'_>> = Vec::new();

    for item in deduped.drain(..) {
        if !item.healthy {
            exhausted.push(item);
        } else if item.pinned_rank != usize::MAX {
            pinned.push(item);
        } else {
            let bucket = if is_backup(&algorithm, &item.entry.account_id) {
                (usize::MAX, None)
            } else if algorithm.across_tiers {
                (0, None)
            } else {
                (item.tier_rank, Some(item.tier))
            };
            by_tier_healthy
                .entry(bucket)
                .or_default()
                .push(item);
        }
    }

    pinned.sort_by(|a, b| {
        a.pinned_rank
            .cmp(&b.pinned_rank)
            .then_with(|| b.version.cmp(&a.version))
            .then_with(|| a.fast_match_bonus.cmp(&b.fast_match_bonus))
            .then_with(|| a.effort_distance.cmp(&b.effort_distance))
            .then_with(|| a.entry.account_id.cmp(&b.entry.account_id))
    });

    let mut ordered: Vec<ScoredEntry<'_>> = Vec::new();
    ordered.extend(pinned);

    for ((_rank, tier), mut bucket) in by_tier_healthy {
        // Prefer highest version, then fast match, then closest effort, then stable account ID order.
        bucket.sort_by(|a, b| {
            b.version
                .cmp(&a.version)
                .then_with(|| a.fast_match_bonus.cmp(&b.fast_match_bonus))
                .then_with(|| a.effort_distance.cmp(&b.effort_distance))
                .then_with(|| a.entry.account_id.cmp(&b.entry.account_id))
                .then_with(|| a.entry.model.id.cmp(&b.entry.model.id))
        });

        if bucket.len() > 1 {
            // Reorder only equally good matches. A lower effort must not displace native Max.
            let mut i = 0;
            while i < bucket.len() {
                let mut j = i + 1;
                while j < bucket.len()
                    && bucket[j].version == bucket[i].version
                    && bucket[j].fast_match_bonus == bucket[i].fast_match_bonus
                    && bucket[j].effort_distance == bucket[i].effort_distance
                {
                    j += 1;
                }
                let slice = &mut bucket[i..j];
                if slice.len() > 1 {
                    let rr_key = (query.family.clone(), tier);
                    let offset = *rr_used.entry(rr_key).or_insert_with(|| {
                        routing_store.next_rr_offset(&query.family, tier, advance_round_robin)
                    });
                    order_accounts(slice, &algorithm, offset, limits_by_account, live, |s| s.entry);
                }
                i = j;
            }
        }

        ordered.extend(bucket);
    }

    exhausted.sort_by(|a, b| {
        a.tier_rank
            .cmp(&b.tier_rank)
            .then_with(|| b.version.cmp(&a.version))
            .then_with(|| a.entry.account_id.cmp(&b.entry.account_id))
    });
    ordered.extend(exhausted);

    ordered
        .into_iter()
        .map(|s| ResolvedCandidate {
            account_id: s.entry.account_id.clone(),
            account_label: s.entry.account_label.clone(),
            plugin_id: s.entry.plugin_id.clone(),
            model: s.entry.model.id.clone(),
            spec: s.entry.spec.clone(),
            effort: Some(requested_effort.to_owned()),
            fast_mode: requested_fast,
            tier: s.tier,
            canonical: Some(s.info),
            matched_selector: original_selector.to_owned(),
            rewritten_by: rewritten_by.clone(),
            category: category.clone(),
            healthy: s.healthy,
            used_percent: None,
            switch_reason: None,
        })
        .collect()
}

fn effort_rank(level: &str) -> isize {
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

fn score_effort_distance(
    info: &CanonicalModelInfo,
    model: &ModelDescriptor,
    requested: &str,
) -> usize {
    if let Some(ref fixed) = info.fixed_effort {
        return (effort_rank(fixed) - effort_rank(requested)).unsigned_abs();
    }
    if let Some(entry) = omni_protocol::resolve_effort_entry(&model.effort_map, requested) {
        if entry.supported {
            0
        } else {
            1 + (effort_rank(&entry.effective) - effort_rank(requested)).unsigned_abs()
        }
    } else {
        0
    }
}

// ============================================================================
// 3-Way Upstream Category Merge
// ============================================================================

/// Merge an upstream `categories.json` payload into the user's `RoutingConfig`.
///
/// Rules:
/// - New upstream categories are added automatically.
/// - Unmodified categories fast-forward to upstream.
/// - Locally customized categories whose upstream base didn't change are kept as-is.
/// - If BOTH local and upstream changed, attempt a clean non-conflicting 3-way merge;
///   if not cleanly mergeable, leave the user's local version untouched and record
///   the upstream version in `upstream_conflicts` so the dashboard can offer an opt-in adopt.
pub fn merge_upstream_categories(
    cfg: &mut RoutingConfig,
    source_url: &str,
    payload: &UpstreamCategoriesPayload,
    now_iso: &str,
) -> CategoriesSyncReport {
    let mut results = Vec::new();

    for incoming in &payload.categories {
        let id = incoming.id.clone();
        let mut up = incoming.clone();
        up.maintained = true;

        let base_opt = cfg.upstream_snapshot.get(&id).cloned();
        let current_opt = cfg.categories.get(&id).cloned();

        match (base_opt, current_opt) {
            // Brand new upstream category
            (None, None) => {
                cfg.categories.insert(id.clone(), up.clone());
                cfg.upstream_snapshot.insert(id.clone(), up);
                cfg.upstream_conflicts.remove(&id);
                results.push(CategoryMergeEntry {
                    id,
                    outcome: CategoryMergeOutcome::Added,
                    detail: "added new upstream category".into(),
                });
            }
            // User created a local category with the same ID before upstream ever shipped it
            (None, Some(cur)) => {
                if cur.models == up.models && cur.description == up.description {
                    cfg.upstream_snapshot.insert(id.clone(), up);
                    cfg.upstream_conflicts.remove(&id);
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::Unchanged,
                        detail: "already matches upstream".into(),
                    });
                } else {
                    cfg.upstream_conflicts.insert(id.clone(), up);
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::ConflictKeptLocal,
                        detail: "local category exists without shared base; kept your version"
                            .into(),
                    });
                }
            }
            // User deleted this category locally; respect their deletion unless upstream changed
            (Some(base), None) => {
                if base == up {
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::KeptLocal,
                        detail: "category was removed locally; kept removed".into(),
                    });
                } else {
                    cfg.upstream_conflicts.insert(id.clone(), up);
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::ConflictKeptLocal,
                        detail: "upstream updated a locally removed category; kept removed".into(),
                    });
                }
            }
            // Standard 3-way merge case
            (Some(base), Some(cur)) => {
                if cur.models == up.models && cur.description == up.description && cur.label == up.label
                {
                    cfg.upstream_snapshot.insert(id.clone(), up);
                    cfg.upstream_conflicts.remove(&id);
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::Unchanged,
                        detail: "already up to date".into(),
                    });
                } else if cur.models == base.models
                    && cur.description == base.description
                    && cur.label == base.label
                {
                    // User did not customize -> fast-forward cleanly.
                    cfg.categories.insert(id.clone(), up.clone());
                    cfg.upstream_snapshot.insert(id.clone(), up);
                    cfg.upstream_conflicts.remove(&id);
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::Updated,
                        detail: "updated to latest upstream defaults".into(),
                    });
                } else if up.models == base.models
                    && up.description == base.description
                    && up.label == base.label
                {
                    // Upstream did not change -> preserve user edits.
                    cfg.upstream_conflicts.remove(&id);
                    results.push(CategoryMergeEntry {
                        id,
                        outcome: CategoryMergeOutcome::KeptLocal,
                        detail: "upstream unchanged; kept your customizations".into(),
                    });
                } else {
                    // Both sides changed -> attempt clean 3-way list merge!
                    if let Some(merged_models) =
                        try_three_way_merge_list(&base.models, &cur.models, &up.models)
                    {
                        let merged_label = if cur.label != base.label {
                            cur.label.clone()
                        } else {
                            up.label.clone()
                        };
                        let merged_desc = if cur.description != base.description {
                            cur.description.clone()
                        } else {
                            up.description.clone()
                        };
                        let merged = WorkCategory {
                            id: id.clone(),
                            label: merged_label,
                            description: merged_desc,
                            models: merged_models,
                            maintained: true,
                        };
                        cfg.categories.insert(id.clone(), merged);
                        cfg.upstream_snapshot.insert(id.clone(), up);
                        cfg.upstream_conflicts.remove(&id);
                        results.push(CategoryMergeEntry {
                            id,
                            outcome: CategoryMergeOutcome::Merged,
                            detail: "merged upstream updates with your local customizations".into(),
                        });
                    } else {
                        // Cannot cleanly merge -> leave user's local version completely untouched.
                        cfg.upstream_conflicts.insert(id.clone(), up);
                        results.push(CategoryMergeEntry {
                            id,
                            outcome: CategoryMergeOutcome::ConflictKeptLocal,
                            detail:
                                "both local and upstream modified the same slots; kept your version"
                                    .into(),
                        });
                    }
                }
            }
        }
    }

    cfg.upstream_url = source_url.to_owned();
    cfg.upstream_revision = Some(payload.revision.clone());
    cfg.last_synced_at = Some(now_iso.to_owned());

    CategoriesSyncReport {
        source_url: source_url.to_owned(),
        revision: payload.revision.clone(),
        synced_at: now_iso.to_owned(),
        results,
    }
}

/// Attempt a clean non-conflicting 3-way merge of ordered model lists.
///
/// Succeeds when:
/// - Both sides didn't reorder shared base items in conflicting ways, AND
/// - Neither side removed an item that the other side relied on or both sides didn't both replace
///   the exact same base items differently.
fn try_three_way_merge_list(base: &[String], local: &[String], upstream: &[String]) -> Option<Vec<String>> {
    if local == base {
        return Some(upstream.to_vec());
    }
    if upstream == base {
        return Some(local.to_vec());
    }

    let base_set: HashSet<&String> = base.iter().collect();
    let local_set: HashSet<&String> = local.iter().collect();
    let up_set: HashSet<&String> = upstream.iter().collect();

    let local_removed: HashSet<&String> = base_set.difference(&local_set).copied().collect();
    let up_removed: HashSet<&String> = base_set.difference(&up_set).copied().collect();

    // Check if local reordered surviving base elements relative to base.
    let local_base_order: Vec<&String> = local.iter().filter(|x| base_set.contains(x)).collect();
    let base_for_local: Vec<&String> = base.iter().filter(|x| local_set.contains(x)).collect();
    let local_reordered = local_base_order != base_for_local;

    let up_base_order: Vec<&String> = upstream.iter().filter(|x| base_set.contains(x)).collect();
    let base_for_up: Vec<&String> = base.iter().filter(|x| up_set.contains(x)).collect();
    let up_reordered = up_base_order != base_for_up;

    // If BOTH sides reordered base items -> conflict, leave user's version untouched!
    if local_reordered && up_reordered {
        return None;
    }

    // If BOTH sides deleted overlapping or different base items while also adding replacements ->
    // only merge cleanly if the removals are disjoint from additions or one side only appended/prepended!
    let local_added: Vec<&String> = local.iter().filter(|x| !base_set.contains(x)).collect();
    let up_added: Vec<&String> = upstream.iter().filter(|x| !base_set.contains(x)).collect();

    // If both sides edited/replaced base items (both removed base items AND both added new ones),
    // treat as a conflict so we never surprise the user with an awkward combined order.
    if !local_removed.is_empty()
        && !up_removed.is_empty()
        && !local_added.is_empty()
        && !up_added.is_empty()
    {
        return None;
    }

    // Start from the side that reordered (or upstream if neither reordered, keeping local additions in place).
    let mut merged: Vec<String> = Vec::new();
    let mut emitted: HashSet<String> = HashSet::new();

    if local_reordered {
        // Keep user's exact ordering, drop items upstream removed (unless user re-added),
        // and append brand-new upstream additions at the end.
        for item in local {
            if !up_removed.contains(item) && emitted.insert(item.clone()) {
                merged.push(item.clone());
            }
        }
        for item in &up_added {
            if emitted.insert((*item).clone()) {
                merged.push((*item).clone());
            }
        }
    } else {
        // Preserve local items prepended before the first base item.
        let first_base_pos = local
            .iter()
            .position(|x| base_set.contains(x))
            .unwrap_or(local.len());
        for item in &local[..first_base_pos] {
            if emitted.insert(item.clone()) {
                merged.push(item.clone());
            }
        }
        // Take upstream's order for base + upstream additions, skipping anything the user explicitly removed.
        for item in upstream {
            if !local_removed.contains(item) && emitted.insert(item.clone()) {
                merged.push(item.clone());
            }
        }
        // Append any remaining local additions that appeared after the first base item.
        for item in &local[first_base_pos..] {
            if !base_set.contains(item) && emitted.insert(item.clone()) {
                merged.push(item.clone());
            }
        }
    }

    if merged.is_empty() {
        None
    } else {
        Some(merged)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use omni_protocol::{PlanInfo, QuotaKind, QuotaMeter};

    fn make_entry(
        acct: &str,
        plugin: &str,
        model_id: &str,
        model_name: &str,
        slot: Option<&str>,
        fast: bool,
    ) -> AccountModelEntry {
        let desc = ModelDescriptor {
            id: model_id.into(),
            name: model_name.into(),
            slot: slot.map(ToOwned::to_owned),
            efforts: vec![
                "low".into(),
                "medium".into(),
                "high".into(),
                "xhigh".into(),
                "max".into(),
            ],
            effort_map: omni_protocol::build_effort_map(
                &["low", "medium", "high", "xhigh", "max"],
                false,
                None,
                None,
                None,
            ),
            supports_vision: true,
            supports_thinking: true,
            supports_fast_mode: fast,
            fast_mode_note: None,
        };
        let canonical = classify_model_descriptor(plugin, &desc);
        AccountModelEntry {
            spec: format!("{acct}/{model_id}"),
            account_id: acct.into(),
            account_label: acct.into(),
            plugin_id: plugin.into(),
            model: desc,
            canonical: Some(canonical),
            plan_tier: None,
        }
    }

    fn make_limits(acct: &str, plugin: &str, tier_id: &str, billing: BillingModel) -> AccountLimitsReport {
        AccountLimitsReport {
            account_id: acct.into(),
            plugin_id: plugin.into(),
            authenticated: true,
            plan: Some(PlanInfo {
                tier_id: Some(tier_id.into()),
                display_name: Some(tier_id.into()),
                billing_model: billing,
                extra_usage_enabled: None,
            }),
            meters: vec![],
            error: None,
            fetched_at: None,
            expires_at: None,
            cache_ttl_secs: None,
            from_cache: false,
        }
    }

    #[test]
    fn classifies_models_across_all_plugins_openrouter_and_ollama() {
        let m1 = classify_model_descriptor(
            "claude-code",
            &ModelDescriptor {
                id: "claude-opus-5-5".into(),
                name: "Claude Opus 5.5".into(),
                slot: Some("anthropic".into()),
                efforts: vec![],
                effort_map: vec![],
                supports_vision: true,
                supports_thinking: true,
                supports_fast_mode: true,
                fast_mode_note: None,
            },
        );
        assert_eq!(m1.family, "claude");
        assert_eq!(m1.name, "opus");
        assert_eq!(m1.version.as_deref(), Some("5.5"));

        let m2 = classify_model_descriptor(
            "antigravity",
            &ModelDescriptor {
                id: "gemini-4-neon-xhigh".into(),
                name: "Gemini 4 Neon XHigh".into(),
                slot: Some("google".into()),
                efforts: vec!["xhigh".into()],
                effort_map: vec![],
                supports_vision: true,
                supports_thinking: true,
                supports_fast_mode: false,
                fast_mode_note: None,
            },
        );
        assert_eq!(m2.family, "gemini");
        assert_eq!(m2.name, "neon");
        assert_eq!(m2.version.as_deref(), Some("4"));
        assert_eq!(m2.fixed_effort.as_deref(), Some("xhigh"));

        let m3 = classify_model_descriptor(
            "opencode",
            &ModelDescriptor {
                id: "openrouter/anthropic/claude-opus-4.6:nitro".into(),
                name: "Claude Opus 4.6 (OpenRouter)".into(),
                slot: Some("openrouter".into()),
                efforts: vec![],
                effort_map: vec![],
                supports_vision: true,
                supports_thinking: true,
                supports_fast_mode: false,
                fast_mode_note: None,
            },
        );
        assert_eq!(m3.family, "claude");
        assert_eq!(m3.name, "opus");
        assert_eq!(m3.version.as_deref(), Some("4.6"));
        assert!(m3.is_openrouter);
        assert!(!m3.is_local);

        let m4 = classify_model_descriptor(
            "opencode",
            &ModelDescriptor {
                id: "ollama/qwen3-coder:32b".into(),
                name: "Ollama: qwen3-coder:32b".into(),
                slot: Some("ollama".into()),
                efforts: vec![],
                effort_map: vec![],
                supports_vision: false,
                supports_thinking: true,
                supports_fast_mode: false,
                fast_mode_note: None,
            },
        );
        assert_eq!(m4.family, "qwen");
        assert_eq!(m4.name, "coder");
        assert_eq!(m4.version.as_deref(), Some("3"));
        assert!(m4.is_local);

        let m5 = classify_model_descriptor(
            "codex",
            &ModelDescriptor {
                id: "gpt-6.2-terra".into(),
                name: "GPT 6.2 Terra".into(),
                slot: Some("openai".into()),
                efforts: vec![],
                effort_map: vec![],
                supports_vision: true,
                supports_thinking: true,
                supports_fast_mode: true,
                fast_mode_note: None,
            },
        );
        assert_eq!(m5.family, "gpt");
        assert_eq!(m5.name, "terra");
        assert_eq!(m5.version.as_deref(), Some("6.2"));
    }

    #[test]
    fn maintained_categories_prefer_latest_astra_with_task_specific_effort() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let models = [
            make_entry("studio", "claude-code", "claude-opus-5-5", "Opus", Some("anthropic"), true),
            make_entry("studio", "claude-code", "claude-fable-5-2", "Fable", Some("anthropic"), true),
            make_entry("work", "codex", "gpt-6.2-astra", "Astra", Some("openai"), true),
            make_entry("work", "codex", "gpt-6.3-astra", "Astra", Some("openai"), true),
        ];
        let known = HashSet::from(["studio".to_owned(), "work".to_owned()]);
        for (category, effort, fallback) in [
            ("code", "high", "claude-opus-5-5"),
            ("design", "max", "claude-opus-5-5"),
            ("research", "max", "claude-fable-5-2"),
        ] {
            let route = resolve_route(
                &[category.into()],
                None,
                None,
                &models,
                &known,
                &HashMap::new(),
                &LiveState::default(),
                &store.get_config(),
                &store,
                false,
            );
            let selected = route.selected.unwrap();
            assert_eq!(selected.model, "gpt-6.3-astra", "{category}");
            assert_eq!(selected.effort.as_deref(), Some(effort), "{category}");
            assert_eq!(route.candidates[1].model, fallback, "{category}");
            assert_eq!(route.candidates[1].effort.as_deref(), Some("max"), "{category}");
        }
    }

    #[test]
    fn round_robin_keeps_native_max_ahead_of_lower_effort_variants() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let models = [
            make_entry("a", "antigravity", "claude-opus-5-5-high", "Opus High", None, false),
            make_entry("b", "claude-code", "claude-opus-5-5", "Opus", None, false),
        ];
        let known = HashSet::from(["a".to_owned(), "b".to_owned()]);
        for _ in 0..3 {
            let route = resolve_route(
                &["design".into()], None, None, &models, &known,
                &HashMap::new(), &LiveState::default(), &store.get_config(), &store, true,
            );
            assert_eq!(route.candidates.len(), 2);
            assert_eq!(route.selected.unwrap().account_id, "b");
        }
    }

    #[test]
    fn codex_astra_routes_latest_and_pinned_versions() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let models = ["gpt-6.2-astra", "gpt-6.3-astra"].map(|id| {
            make_entry("work", "codex", id, id, Some("openai"), true)
        });
        let known = HashSet::from(["work".to_owned()]);
        for (selector, expected) in [
            ("gpt/astra/latest/max", "gpt-6.3-astra"),
            ("gpt/astra/6.3/max", "gpt-6.3-astra"),
            ("gpt/astra/6.2/max", "gpt-6.2-astra"),
        ] {
            let route = resolve_route(
                &[selector.into()],
                None,
                None,
                &models,
                &known,
                &HashMap::new(),
                &LiveState::default(),
                &store.get_config(),
                &store,
                false,
            );
            let selected = route.selected.unwrap();
            assert_eq!(selected.model, expected);
            assert_eq!(selected.effort.as_deref(), Some("max"));
        }
    }

    #[test]
    fn ranks_tiers_20x_10x_team_1x_api_and_round_robins_same_tier() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let cfg = store.get_config();

        let models = vec![
            make_entry("or-api", "opencode", "openrouter/anthropic/claude-opus-5.5", "Opus 5.5", Some("openrouter"), false),
            make_entry("c-1x", "claude-code", "claude-opus-5-5", "Claude Opus 5.5", Some("anthropic"), true),
            make_entry("c-team", "claude-code", "claude-opus-5-5", "Claude Opus 5.5", Some("anthropic"), true),
            make_entry("c-10x", "claude-code", "claude-opus-5-5", "Claude Opus 5.5", Some("anthropic"), true),
            make_entry("c-20x-a", "claude-code", "claude-opus-5-5", "Claude Opus 5.5", Some("anthropic"), true),
            make_entry("c-20x-b", "claude-code", "claude-opus-5-5", "Claude Opus 5.5", Some("anthropic"), true),
        ];

        let mut limits = HashMap::new();
        limits.insert("or-api".into(), make_limits("or-api", "opencode", "openrouter", BillingModel::PrepaidCredits));
        limits.insert("c-1x".into(), make_limits("c-1x", "claude-code", "pro", BillingModel::Subscription));
        limits.insert("c-team".into(), make_limits("c-team", "claude-code", "team", BillingModel::Subscription));
        limits.insert("c-10x".into(), make_limits("c-10x", "claude-code", "max_10x", BillingModel::Subscription));
        limits.insert("c-20x-a".into(), make_limits("c-20x-a", "claude-code", "max_20x", BillingModel::Subscription));
        limits.insert("c-20x-b".into(), make_limits("c-20x-b", "claude-code", "max_20x", BillingModel::Subscription));

        let known: HashSet<String> = limits.keys().cloned().collect();

        // Session 1: 20x-a first, then 20x-b, then 10x, team, 1x, api
        let r1 = resolve_route(
            &["claude/opus/>4.5/high".into()],
            None,
            None,
            &models,
            &known,
            &limits,
            &LiveState::default(),
            &cfg,
            &store,
            true,
        );
        assert!(r1.matched);
        let ids1: Vec<&str> = r1.candidates.iter().map(|c| c.account_id.as_str()).collect();
        assert_eq!(ids1, vec!["c-20x-a", "c-20x-b", "c-10x", "c-team", "c-1x", "or-api"]);

        // Session 2: round-robin rotates same-tier 20x accounts -> 20x-b first!
        let r2 = resolve_route(
            &["claude/opus/>4.5/high".into()],
            None,
            None,
            &models,
            &known,
            &limits,
            &LiveState::default(),
            &cfg,
            &store,
            true,
        );
        let ids2: Vec<&str> = r2.candidates.iter().map(|c| c.account_id.as_str()).collect();
        assert_eq!(ids2, vec!["c-20x-b", "c-20x-a", "c-10x", "c-team", "c-1x", "or-api"]);
    }

    fn usage(acct: &str, plugin: &str, used: f64, resets_in_hours: i64) -> (String, AccountLimitsReport) {
        let mut report = make_limits(acct, plugin, "max_20x", BillingModel::Subscription);
        let mut week = omni_protocol::QuotaMeter::new(
            "7d", "7-day window", omni_protocol::QuotaKind::RollingWindow, now_iso(),
        );
        week.window_secs = Some(604_800);
        week.used_ratio = Some(used / 100.0);
        week.reset_at = Some((chrono::Utc::now() + chrono::Duration::hours(resets_in_hours)).to_rfc3339());
        report.meters = vec![week];
        (acct.to_owned(), report)
    }

    /// Two Claude accounts and two Codex accounts, resolved with `cfg` for `sessions` new sessions.
    fn first_accounts(
        cfg: &RoutingConfig,
        limits: &HashMap<String, AccountLimitsReport>,
        live: &LiveState,
        sessions: usize,
    ) -> Vec<String> {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let models = switching_models();
        let known = models.iter().map(|m| m.account_id.clone()).collect();
        (0..sessions)
            .map(|_| {
                resolve_route(
                    &["claude/opus".into()], None, None, &models, &known, limits, live, cfg, &store, true,
                )
                .selected
                .unwrap()
                .account_id
            })
            .collect()
    }

    fn switching_models() -> Vec<AccountModelEntry> {
        vec![
            make_entry("claude-1", "claude-code", "claude-opus-5-5", "Opus", Some("anthropic"), true),
            make_entry("claude-2", "claude-code", "claude-opus-5-5", "Opus", Some("anthropic"), true),
            make_entry("codex-1", "codex", "gpt-6.3-astra", "Astra", Some("openai"), true),
            make_entry("codex-2", "codex", "gpt-6.3-astra", "Astra", Some("openai"), true),
        ]
    }

    #[test]
    fn each_builtin_algorithm_picks_its_own_account() {
        let mut cfg = default_routing_config();
        assert_eq!(cfg.switch_algorithm, "round_robin");
        let limits = HashMap::from([usage("claude-1", "claude-code", 60.0, 2), usage("claude-2", "claude-code", 10.0, 90)]);
        let mut live = LiveState::default();
        live.running.insert("claude-1".into(), 1);

        assert_eq!(first_accounts(&cfg, &limits, &live, 4), ["claude-1", "claude-2", "claude-1", "claude-2"]);
        for (algorithm, expected) in [
            ("most_left", "claude-2"),
            ("drain_first", "claude-1"),
            ("reset_soonest", "claude-1"),
            ("least_busy", "claude-2"),
        ] {
            cfg.switch_algorithm = algorithm.into();
            assert_eq!(first_accounts(&cfg, &limits, &live, 3), [expected; 3], "{algorithm}");
        }

        cfg.switch_algorithm = "weighted".into();
        cfg.switch_algorithms.get_mut("weighted").unwrap().weights = BTreeMap::from([("claude-2".into(), 2)]);
        assert_eq!(first_accounts(&cfg, &limits, &live, 3), ["claude-2", "claude-1", "claude-2"]);

        // Weight 0 is a backup even in a better plan tier.
        cfg.switch_algorithms.get_mut("weighted").unwrap().weights = BTreeMap::from([("claude-1".into(), 0)]);
        cfg.account_tier_overrides.insert("claude-2".into(), PlanTier::Plan1x);
        assert_eq!(first_accounts(&cfg, &limits, &live, 2), ["claude-2", "claude-2"]);
        cfg.account_tier_overrides.clear();

        // An account that reports no usage is not assumed to be unused.
        cfg.switch_algorithm = "most_left".into();
        let only_first = HashMap::from([usage("claude-1", "claude-code", 60.0, 2)]);
        assert_eq!(first_accounts(&cfg, &only_first, &live, 2), ["claude-1", "claude-1"]);

        // A family's own choice beats the default.
        cfg.families.get_mut("claude").unwrap().switch_algorithm = Some("drain_first".into());
        assert_eq!(first_accounts(&cfg, &limits, &live, 2), ["claude-1", "claude-1"]);
    }

    #[test]
    fn switch_point_and_account_order_move_new_sessions_across_tiers() {
        let mut cfg = default_routing_config();
        cfg.switch_algorithm = "drain_first".into();
        cfg.account_tier_overrides.insert("claude-2".into(), PlanTier::Plan1x);
        let live = LiveState::default();
        let at = |used| HashMap::from([usage("claude-1", "claude-code", used, 5), usage("claude-2", "claude-code", 0.0, 5)]);
        assert_eq!(first_accounts(&cfg, &at(89.0), &live, 1), ["claude-1"]);
        assert_eq!(first_accounts(&cfg, &at(90.0), &live, 1), ["claude-2"]);

        cfg.switch_algorithms.get_mut("drain_first").unwrap().account_order = vec!["claude-2".into()];
        assert_eq!(first_accounts(&cfg, &at(0.0), &live, 1), ["claude-2"]);

        // Tiers normally come first. `across_tiers` lets the 1x account take its turn.
        cfg.switch_algorithm = "round_robin".into();
        assert_eq!(first_accounts(&cfg, &at(0.0), &live, 2), ["claude-1", "claude-1"]);
        cfg.switch_algorithms.get_mut("round_robin").unwrap().across_tiers = true;
        assert_eq!(first_accounts(&cfg, &at(0.0), &live, 2), ["claude-1", "claude-2"]);
    }

    #[test]
    fn custom_rules_cross_providers_chain_and_never_loop() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let models = switching_models();
        let known: HashSet<String> = models.iter().map(|m| m.account_id.clone()).collect();
        let rule = |account: &str, used_percent, to: &str| omni_protocol::SwitchRule {
            id: format!("{account}-{to}"),
            enabled: true,
            account: account.into(),
            used_percent,
            window_secs: None,
            to: to.into(),
        };
        let mut cfg = default_routing_config();
        let mut mine = omni_protocol::SwitchAlgorithm::builtin(SwitchStrategy::DrainFirst);
        mine.switch_at_percent = 100;
        mine.rules = vec![rule("claude-1", 20, "codex-2")];
        cfg.switch_algorithms.insert("mine".into(), mine);
        cfg.switch_algorithm = "mine".into();
        let route = |cfg: &RoutingConfig, claude: f64, codex: f64, spent: Option<&str>| {
            // The second Claude account is nearly full, so moving there would be a mistake.
            let limits = HashMap::from([
                usage("claude-1", "claude-code", claude, 5),
                usage("claude-2", "claude-code", 95.0, 5),
                usage("codex-2", "codex", codex, 5),
            ]);
            let live = LiveState { spent: spent.map(Into::into), ..Default::default() };
            resolve_route(
                &["claude/opus/latest/high".into()], None, None, &models, &known, &limits, &live, cfg, &store, false,
            )
        };
        let order = |r: &RouteResolution| r.candidates.iter().map(|c| c.account_id.clone()).collect::<Vec<_>>();

        assert_eq!(order(&route(&cfg, 19.0, 0.0, None)), ["claude-1", "claude-2"]);
        let moved = route(&cfg, 20.0, 0.0, None);
        assert_eq!(order(&moved), ["codex-2", "claude-2", "claude-1"]);
        let selected = moved.selected.unwrap();
        assert_eq!(selected.spec, "codex-2/gpt-6.3-astra");
        assert_eq!(selected.effort.as_deref(), Some("high"), "the session keeps its effort");
        assert_eq!(selected.switch_reason.as_deref(), Some("claude-1 is at 20% (your rule: 20%)"));
        // A provider refusing for its limit counts as used up, whatever the last reading said.
        assert_eq!(order(&route(&cfg, 5.0, 0.0, Some("claude-1/claude-opus-5-5")))[0], "codex-2");
        // A rule whose destination has run out does nothing.
        assert_eq!(order(&route(&cfg, 50.0, 100.0, None)), ["claude-1", "claude-2", "codex-2"]);
        cfg.switch_algorithms.get_mut("mine").unwrap().switch_at_percent = 90;
        assert_eq!(order(&route(&cfg, 25.0, 100.0, None)), ["claude-1", "claude-2", "codex-2"]);
        cfg.switch_algorithms.get_mut("mine").unwrap().switch_at_percent = 100;

        // Rules chain, and two that point at each other leave the session where it is.
        let rules = &mut cfg.switch_algorithms.get_mut("mine").unwrap().rules;
        rules.push(rule("codex-2", 50, "codex-1/gpt-6.3-astra"));
        // The Codex rule lives in the same algorithm, which is the default for both families.
        assert_eq!(order(&route(&cfg, 30.0, 60.0, None))[0], "codex-1");
        cfg.switch_algorithms.get_mut("mine").unwrap().rules[1].to = "claude-1".into();
        assert_eq!(order(&route(&cfg, 30.0, 60.0, None))[0], "claude-1");
        // The Codex account's own rule leads nowhere, so that account still takes the session.
        cfg.switch_algorithms.get_mut("mine").unwrap().rules[1].to = "gone".into();
        assert_eq!(order(&route(&cfg, 30.0, 60.0, None))[0], "codex-2");

        // A deleted destination is reported and ignored.
        cfg.switch_algorithms.get_mut("mine").unwrap().rules[0].to = "gone".into();
        let missing = route(&cfg, 30.0, 0.0, None);
        assert_eq!(order(&missing), ["claude-1", "claude-2"]);
        assert!(missing.steps.iter().any(|s| s.note.as_deref().is_some_and(|n| n.contains("no available model"))));
    }

    #[test]
    fn rules_keep_the_exact_model_and_can_change_only_the_model() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let claude = |acct: &str, id: &str, name: &str| make_entry(acct, "claude-code", id, name, Some("anthropic"), true);
        let models = vec![
            claude("claude-1", "opus", "Opus 5.5"),
            claude("claude-1", "opus[1m]", "Opus 5.5 (1M)"),
            claude("claude-1", "haiku", "Haiku 4.5"),
            claude("claude-1", "sonnet", "Sonnet 5"),
            claude("claude-2", "haiku", "Haiku 4.5"),
            claude("claude-2", "opus", "Opus 5.5"),
            claude("claude-2", "opus[1m]", "Opus 5.5 (1M)"),
            make_entry("codex-2", "codex", "gpt-6.3-astra", "Astra", Some("openai"), true),
        ];
        let known: HashSet<String> = models.iter().map(|m| m.account_id.clone()).collect();
        let limits = HashMap::from([usage("claude-1", "claude-code", 60.0, 5)]);
        let mut cfg = default_routing_config();
        let mut route = |to: &str, query: &str, fallbacks: &[&str]| {
            cfg.switch_algorithms.get_mut("round_robin").unwrap().rules = vec![omni_protocol::SwitchRule {
                id: "r".into(),
                enabled: true,
                account: "claude-1".into(),
                used_percent: 20,
                window_secs: None,
                to: to.into(),
            }];
            cfg.families.get_mut("claude").unwrap().fallback_models = fallbacks.iter().map(|f| f.to_string()).collect();
            resolve_route(
                &[query.into()], None, None, &models, &known, &limits, &LiveState::default(), &cfg, &store, false,
            )
            .selected
            .unwrap()
            .spec
        };
        // A long conversation must not lose its 1M context window on the way.
        assert_eq!(route("claude-2", "claude-1/opus[1m]", &[]), "claude-2/opus[1m]");
        // Same account, cheaper model. Once there, the session stays there.
        assert_eq!(route("claude-1/haiku", "claude-1/opus", &[]), "claude-1/haiku");
        assert_eq!(route("claude-1/haiku", "claude-1/haiku", &[]), "claude-1/haiku");
        assert_eq!(route("claude/sonnet", "claude-1/opus", &[]), "claude-1/sonnet");
        assert_eq!(route("claude/sonnet", "claude-1/sonnet", &[]), "claude-1/sonnet");
        // Another account that has the model goes first, since the rule is about leaving this one.
        assert_eq!(route("claude/opus", "claude-1/opus", &[]), "claude-2/opus");
        // The family's own fallback list does not redirect a rule that names an account.
        assert_eq!(route("codex-2", "claude-1/opus", &["claude-2/opus"]), "codex-2/gpt-6.3-astra");
    }

    #[test]
    fn switching_config_upgrades_validates_and_reloads_from_disk() {
        let tmp = tempfile::tempdir().unwrap();
        let paths = OmniPaths::new(tmp.path());
        // An older file has no switching settings and may have rotation turned off.
        let mut old = serde_json::to_value(default_routing_config()).unwrap();
        for key in ["switchAlgorithm", "switchAlgorithms"] {
            old.as_object_mut().unwrap().remove(key);
        }
        old["families"]["gpt"]["roundRobinSameTier"] = false.into();
        old["families"]["claude"]["roundRobinSameTier"] = true.into();
        paths.ensure_layout().unwrap();
        std::fs::write(paths.routing_file(), old.to_string()).unwrap();

        let store = RoutingStore::open(paths.clone());
        let cfg = store.get_config();
        assert_eq!(cfg.switch_algorithm, "round_robin");
        assert_eq!(cfg.switch_algorithms.len(), 6);
        assert_eq!(cfg.switch_algorithm_for(Some("gpt")).strategy, SwitchStrategy::DrainFirst);
        assert_eq!(cfg.switch_algorithm_for(Some("claude")).strategy, SwitchStrategy::RoundRobin);

        let mut bad = cfg.clone();
        bad.switch_algorithm = "typo".into();
        assert!(store.update_config(bad).unwrap_err().contains("typo"));
        let mut bad = cfg.clone();
        bad.switch_algorithms.get_mut("weighted").unwrap().switch_at_percent = 0;
        assert!(store.update_config(bad).is_err());

        let mut bad = cfg.clone();
        bad.switch_algorithms.get_mut("weighted").unwrap().rules.push(omni_protocol::SwitchRule {
            id: "r".into(),
            enabled: true,
            account: "claude-1".into(),
            used_percent: 20,
            window_secs: None,
            to: "claude-1".into(),
        });
        assert!(store.update_config(bad).unwrap_err().contains("itself"));

        // Another process (the CLI) saves: this store sees it without a restart.
        let cli = RoutingStore::open(paths.clone());
        let mut next = cli.get_config();
        next.switch_algorithm = "most_left".into();
        cli.update_config(next).unwrap();
        assert_eq!(store.get_config().switch_algorithm, "most_left");
        // A half-written or broken file never replaces the working config.
        std::fs::write(paths.routing_file(), "{").unwrap();
        assert_eq!(store.get_config().switch_algorithm, "most_left");
    }

    #[test]
    fn replacement_rule_redirects_version_range_with_captured_effort_and_fast() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let mut cfg = store.get_config();
        cfg.replacements.push(ReplacementRule {
            id: "r1".into(),
            enabled: true,
            from: "claude/opus/>4.5/x/y".into(),
            to: "gemini/neon/4/x/y".into(),
            note: Some("Redirect Opus >4.5 to Gemini Neon 4".into()),
        });

        let models = vec![
            make_entry("c1", "claude-code", "claude-opus-5-5", "Claude Opus 5.5", Some("anthropic"), true),
            make_entry("c1", "claude-code", "claude-opus-4-0", "Claude Opus 4.0", Some("anthropic"), false),
            make_entry("agy", "antigravity", "gemini-4-neon-high", "Gemini 4 Neon High", Some("google"), false),
            make_entry("agy", "antigravity", "gemini-4-neon-medium", "Gemini 4 Neon Medium", Some("google"), false),
        ];
        let known: HashSet<String> = ["c1", "agy"].into_iter().map(String::from).collect();
        let limits = HashMap::new();

        // claude/opus/5.5/high/fast -> redirected to gemini/neon/4/high/fast!
        let res = resolve_route(
            &["claude/opus/5.5/high/fast".into()],
            None,
            None,
            &models,
            &known,
            &limits,
            &LiveState::default(),
            &cfg,
            &store,
            false,
        );
        assert!(res.matched);
        let sel = res.selected.unwrap();
        assert_eq!(sel.account_id, "agy");
        assert_eq!(sel.model, "gemini-4-neon-high");
        assert_eq!(sel.effort.as_deref(), Some("high"));
        assert!(sel.fast_mode);
        assert!(sel.rewritten_by.is_some());

        // claude/opus/4.0/high -> NOT >4.5, so stays on Claude Opus 4.0!
        let res2 = resolve_route(
            &["claude/opus/4.0/high".into()],
            None,
            None,
            &models,
            &known,
            &limits,
            &LiveState::default(),
            &cfg,
            &store,
            false,
        );
        assert!(res2.matched);
        let sel2 = res2.selected.unwrap();
        assert_eq!(sel2.account_id, "c1");
        assert_eq!(sel2.model, "claude-opus-4-0");
        assert!(sel2.rewritten_by.is_none());
    }

    #[test]
    fn no_cross_model_fallback_by_default_and_errors_when_unmatched() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let cfg = store.get_config();

        // Only sonnet is available; asking for claude/opus MUST NOT silently fall back to sonnet!
        let models = vec![make_entry(
            "c1",
            "claude-code",
            "claude-sonnet-5-5",
            "Claude Sonnet 5.5",
            Some("anthropic"),
            false,
        )];
        let known: HashSet<String> = ["c1".into()].into_iter().collect();
        let res = resolve_route(
            &["claude/opus".into()],
            None,
            None,
            &models,
            &known,
            &HashMap::new(),
            &LiveState::default(),
            &cfg,
            &store,
            false,
        );
        assert!(!res.matched);
        assert!(res.error.is_some());

        // But passing an explicit fallback list `[claude/opus, claude/sonnet]` matches sonnet!
        let res2 = resolve_route(
            &["claude/opus".into(), "claude/sonnet".into()],
            None,
            None,
            &models,
            &known,
            &HashMap::new(),
            &LiveState::default(),
            &cfg,
            &store,
            false,
        );
        assert!(res2.matched);
        assert_eq!(res2.selected.unwrap().model, "claude-sonnet-5-5");
    }

    #[test]
    fn three_way_category_merge_merges_cleanly_and_preserves_local_on_conflict() {
        let mut cfg = default_routing_config();
        let orig_design = cfg.categories.get("design").unwrap().clone();

        // Customize `design` by prepending a user model (cleanly mergeable with upstream append!)
        cfg.categories
            .get_mut("design")
            .unwrap()
            .models
            .insert(0, "gpt/astra/6/high".into());

        // Customize `code` by completely reordering & replacing models (conflict!)
        cfg.categories.get_mut("code").unwrap().models = vec![
            "gemini/neon/4/high".into(),
            "kimi/k-pro/3.1/high".into(),
        ];

        // Incoming upstream updates `design` (appends new model), `code` (reorders & replaces), and leaves `fast` untouched.
        let mut up_design = orig_design.clone();
        up_design.models.push("deepseek/r1/latest/high".into());

        let mut up_code = cfg.upstream_snapshot.get("code").unwrap().clone();
        up_code.models = vec![
            "gpt/astra/6.2/max".into(),
            "claude/opus/5.6/max".into(),
        ];

        let mut up_economy = cfg.upstream_snapshot.get("economy").unwrap().clone();
        up_economy.models.push("qwen/coder/latest/low".into());

        let payload = UpstreamCategoriesPayload {
            revision: "rev-2026-11-27".into(),
            updated_at: Some("2026-11-27T00:00:00Z".into()),
            categories: vec![up_design, up_code.clone(), up_economy],
        };

        let report = merge_upstream_categories(
            &mut cfg,
            DEFAULT_UPSTREAM_CATEGORIES_URL,
            &payload,
            "2026-11-27T00:00:00Z",
        );

        let by_id: HashMap<&str, &CategoryMergeOutcome> = report
            .results
            .iter()
            .map(|r| (r.id.as_str(), &r.outcome))
            .collect();

        // `design`: cleanly merged (keeps user prepended model + adds upstream appended model)
        assert_eq!(by_id["design"], &CategoryMergeOutcome::Merged);
        let merged_design = &cfg.categories["design"].models;
        assert_eq!(merged_design[0], "gpt/astra/6/high");
        assert!(merged_design.contains(&"deepseek/r1/latest/high".to_owned()));

        // `code`: conflicting edits -> kept user's local version untouched!
        assert_eq!(by_id["code"], &CategoryMergeOutcome::ConflictKeptLocal);
        assert_eq!(
            cfg.categories["code"].models,
            vec!["gemini/neon/4/high", "kimi/k-pro/3.1/high"]
        );
        assert!(cfg.upstream_conflicts.contains_key("code"));

        // `economy`: unmodified locally -> fast-forwarded cleanly
        assert_eq!(by_id["economy"], &CategoryMergeOutcome::Updated);
        assert!(cfg.categories["economy"].models.contains(&"qwen/coder/latest/low".to_owned()));
    }

    #[test]
    fn configured_backups_follow_explicit_choices_even_when_primary_matches() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let mut cfg = store.get_config();
        let mut policy = FamilyRoutingPolicy::default_for("gpt");
        policy.fallback_models = vec!["gpt/sol".into(), "gpt/astra".into()];
        cfg.families.insert("gpt".into(), policy);
        let models = ["gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-luna"]
            .map(|id| make_entry("work", "codex", id, id, Some("openai"), true));
        let route = resolve_route(
            &["gpt/astra".into(), "gpt/luna".into()],
            None,
            None,
            &models,
            &HashSet::from(["work".to_owned()]),
            &HashMap::new(),
            &LiveState::default(),
            &cfg,
            &store,
            false,
        );
        let order: Vec<_> = route.candidates.iter().map(|c| c.model.as_str()).collect();
        assert_eq!(order, ["gpt-6.3-astra", "gpt-6-luna", "gpt-6.2-sol"]);
    }

    #[test]
    fn exhausted_account_deprioritized_within_tier() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let cfg = store.get_config();
        let models = vec![
            make_entry("c-exhausted", "claude-code", "claude-opus-5-5", "Opus 5.5", Some("anthropic"), true),
            make_entry("c-healthy", "claude-code", "claude-opus-5-5", "Opus 5.5", Some("anthropic"), true),
        ];
        let mut m = QuotaMeter::new("5h", "5h", QuotaKind::RollingWindow, "2026-11-27T00:00:00Z");
        m.used_ratio = Some(1.0);
        m.state = MeterState::Exhausted;
        let mut lim_ex = make_limits("c-exhausted", "claude-code", "max_20x", BillingModel::Subscription);
        lim_ex.meters = vec![m];
        let lim_ok = make_limits("c-healthy", "claude-code", "max_20x", BillingModel::Subscription);

        let mut limits = HashMap::new();
        limits.insert("c-exhausted".into(), lim_ex);
        limits.insert("c-healthy".into(), lim_ok);
        let known: HashSet<String> = limits.keys().cloned().collect();

        let res = resolve_route(
            &["claude/opus".into()],
            None,
            None,
            &models,
            &known,
            &limits,
            &LiveState::default(),
            &cfg,
            &store,
            false,
        );
        assert!(res.matched);
        assert_eq!(res.selected.unwrap().account_id, "c-healthy");
        let chain = resolve_route(
            &["c-exhausted/claude-opus-5-5".into(), "c-healthy/claude-sonnet-5-5".into()],
            None, None, &models, &known, &limits, &LiveState::default(), &cfg, &store, false,
        );
        assert_eq!(chain.selected.unwrap().account_id, "c-healthy");
        assert_eq!(chain.candidates.last().unwrap().account_id, "c-exhausted");
    }

    #[test]
    fn multi_user_heterogeneous_accounts_aliases_batch_exclusion_and_cross_plugin_rr() {
        let tmp = tempfile::tempdir().unwrap();
        let store = RoutingStore::open(OmniPaths::new(tmp.path()));
        let cfg = store.get_config();

        // Simulate a real user with arbitrary account names across Claude Code (bare alias `opus`),
        // Antigravity (versioned `claude-opus-5-5-high`), and OpenRouter (base + `:batch` variant).
        let models = vec![
            make_entry("alice-claude-max", "claude-code", "opus", "Claude Opus", Some("anthropic"), true),
            make_entry("alice-agy", "antigravity", "claude-opus-5-5-high", "Claude Opus 5.5 (High)", Some("anthropic"), false),
            make_entry("alice-or", "opencode", "openrouter/anthropic/claude-opus-5.5:batch", "Claude Opus 5.5 (batch)", Some("openrouter"), false),
            make_entry("alice-or", "opencode", "openrouter/anthropic/claude-opus-5.5", "Claude Opus 5.5 (OpenRouter)", Some("openrouter"), false),
            make_entry("alice-claude-max", "claude-code", "claude-fable-5-2[1m]", "Claude Fable 5.2 [1m]", Some("anthropic"), false),
        ];

        // Verify `[1m]` context suffix strips cleanly
        let fable = models[4].canonical.as_ref().unwrap();
        assert_eq!(fable.family, "claude");
        assert_eq!(fable.name, "fable");
        assert_eq!(fable.version.as_deref(), Some("5.2"));

        let known: HashSet<String> = ["alice-claude-max", "alice-agy", "alice-or"]
            .into_iter()
            .map(String::from)
            .collect();
        let mut limits = HashMap::new();
        limits.insert(
            "alice-claude-max".into(),
            make_limits("alice-claude-max", "claude-code", "max_20x", BillingModel::Subscription),
        );
        limits.insert(
            "alice-agy".into(),
            make_limits("alice-agy", "antigravity", "google_ai", BillingModel::Subscription),
        );
        limits.insert(
            "alice-or".into(),
            make_limits("alice-or", "opencode", "openrouter", BillingModel::PrepaidCredits),
        );

        // Query `claude/opus/>4.5/high/fast`:
        // 1. Bare `opus` alias on 20x Claude Max MUST match `>4.5` and rank FIRST (20x > 1x > api)
        // 2. `:batch` endpoint MUST be excluded completely
        let res = resolve_route(
            &["claude/opus/>4.5/high/fast".into()],
            None,
            None,
            &models,
            &known,
            &limits,
            &LiveState::default(),
            &cfg,
            &store,
            true,
        );
        assert!(res.matched);
        assert_eq!(res.selected.as_ref().unwrap().spec, "alice-claude-max/opus");
        assert_eq!(res.selected.as_ref().unwrap().tier, PlanTier::Plan20x);
        assert!(
            res.candidates.iter().all(|c| !c.model.ends_with(":batch")),
            "batch endpoint must never be selected for interactive sessions"
        );
        assert_eq!(res.candidates.len(), 3);
        assert_eq!(res.candidates[1].spec, "alice-agy/claude-opus-5-5-high");
        assert_eq!(res.candidates[2].spec, "alice-or/openrouter/anthropic/claude-opus-5.5");

        // Now give Antigravity 20x (Ultra) too -> Claude Code bare `opus` and Antigravity `claude-opus-5-5-high`
        // are both 20x and should round-robin across new sessions when fast isn't breaking the tie!
        limits.insert(
            "alice-agy".into(),
            make_limits("alice-agy", "antigravity", "ultra", BillingModel::Subscription),
        );
        let r1 = resolve_route(&["claude/opus/latest/high".into()], None, None, &models, &known, &limits, &LiveState::default(), &cfg, &store, true);
        let r2 = resolve_route(&["claude/opus/latest/high".into()], None, None, &models, &known, &limits, &LiveState::default(), &cfg, &store, true);
        assert_ne!(
            r1.selected.as_ref().unwrap().account_id,
            r2.selected.as_ref().unwrap().account_id,
            "same-tier Claude Code and Antigravity accounts must round-robin per session"
        );
    }
}
