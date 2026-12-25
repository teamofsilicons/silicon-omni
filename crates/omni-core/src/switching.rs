//! Switching algorithms: how full an account is, which account goes first, and when to leave one.

use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::DateTime;
use omni_protocol::{
    AccountLimitsReport, CanonicalModelInfo, MeterState, QuotaMeter, QuotaScope, SwitchAlgorithm,
    SwitchRule, SwitchStrategy,
};

use crate::engine::AccountModelEntry;

/// What the engine knows right now that provider limits do not show.
#[derive(Debug, Default)]
pub struct LiveState {
    /// Turns running now, by account id.
    pub running: HashMap<String, usize>,
    /// `<account>/<model>` that a provider just refused for its limit, so it counts as 100% used.
    pub spent: Option<String>,
    /// `<account>/<model>` targets that refused this session recently, so they count as unavailable.
    pub refused: HashSet<String>,
}

/// Limits that count for this model: no overage budgets, other sign-in slots or other models' pools.
fn relevant_meters<'a>(
    report: &'a AccountLimitsReport,
    slot: Option<&'a str>,
    model: Option<&'a CanonicalModelInfo>,
) -> impl Iterator<Item = &'a QuotaMeter> {
    let mentions = move |pool: &str| model.is_some_and(|m| names_model(pool, &m.name));
    report.meters.iter().filter(move |m| {
        !m.is_overage
            && !matches!(m.state, MeterState::Disabled | MeterState::Locked)
            && (m.slot.is_none() || slot.is_none() || m.slot.as_deref() == slot)
            && match &m.scope {
                QuotaScope::Account => true,
                QuotaScope::Model { model } => mentions(model),
                QuotaScope::ModelGroup { name, models } => {
                    mentions(name) || models.iter().any(|m| mentions(m))
                }
                QuotaScope::Surface { .. } | QuotaScope::Feature { .. } => false,
            }
    })
}

/// Whether a pool such as "Claude Opus 4.6" or "GPT-6.3-Codex-Spark" is for the model `name`.
/// The name must end the pool's name, so the Spark pool does not count for `codex`.
fn names_model(pool: &str, name: &str) -> bool {
    let words = |text: &str| -> Vec<String> {
        text.split(|c: char| !c.is_alphanumeric())
            .filter(|w| !w.is_empty() && !w.chars().all(|c| c.is_ascii_digit()))
            .map(str::to_lowercase)
            .collect()
    };
    let (mut pool, name) = (words(pool), words(name).concat());
    while pool.last().is_some_and(|w| {
        matches!(w.as_str(), "low" | "medium" | "high" | "thinking" | "preview" | "latest")
    }) {
        pool.pop();
    }
    !name.is_empty() && pool.concat().ends_with(&name)
}

/// Percentage used of the fullest limit that counts, or `None` when the provider reports none.
pub fn used_percent(
    report: Option<&AccountLimitsReport>,
    window_secs: Option<u64>,
    slot: Option<&str>,
    model: Option<&CanonicalModelInfo>,
) -> Option<f64> {
    relevant_meters(report.filter(|r| r.authenticated)?, slot, model)
        .filter(|m| window_secs.is_none() || m.window_secs.is_none() || m.window_secs == window_secs)
        .filter_map(|m| match m.state {
            MeterState::Exhausted => Some(100.0),
            _ => m.used_ratio.map(|r| r * 100.0),
        })
        .reduce(f64::max)
}

/// Unix time when the counted window resets. Without a chosen window, the longest one counts,
/// because that is the quota that is lost if it goes unused.
fn resets_at(
    report: Option<&AccountLimitsReport>,
    window_secs: Option<u64>,
    slot: Option<&str>,
    model: Option<&CanonicalModelInfo>,
) -> Option<i64> {
    let resets: Vec<(Option<u64>, i64)> = relevant_meters(report?, slot, model)
        .filter(|m| window_secs.is_none() || m.window_secs == window_secs)
        .filter_map(|m| {
            let at = DateTime::parse_from_rfc3339(m.reset_at.as_deref()?).ok()?;
            Some((m.window_secs, at.timestamp()))
        })
        .collect();
    let longest = resets.iter().map(|(window, _)| *window).max()?;
    resets.iter().filter(|(window, _)| *window == longest).map(|(_, at)| *at).min()
}

/// Order equally good accounts by the algorithm. `turn` advances once per new session.
/// `items` must arrive sorted by account id.
pub fn order_accounts<T>(
    items: &mut [T],
    algorithm: &SwitchAlgorithm,
    turn: usize,
    limits: &HashMap<String, AccountLimitsReport>,
    live: &LiveState,
    entry: impl Fn(&T) -> &AccountModelEntry,
) {
    if items.len() < 2 || algorithm.strategy == SwitchStrategy::DrainFirst {
        return;
    }
    if algorithm.strategy == SwitchStrategy::Weighted {
        let mut accounts: Vec<&str> = items.iter().map(|i| entry(i).account_id.as_str()).collect();
        accounts.dedup();
        let pick = weighted_pick(&accounts, &algorithm.weights, turn).map(str::to_owned);
        items.sort_by_key(|i| {
            let id = &entry(i).account_id;
            (pick.as_ref() != Some(id), std::cmp::Reverse(weight(&algorithm.weights, id)))
        });
        return;
    }
    // Rotating first means accounts that tie below still take turns.
    let len = items.len();
    items.rotate_left(turn % len);
    let rank = |item: &T| -> f64 {
        let e = entry(item);
        let report = limits.get(&e.account_id);
        let (slot, model) = (e.model.slot.as_deref(), e.canonical.as_ref());
        match algorithm.strategy {
            SwitchStrategy::MostLeft => {
                // Unknown is not "unused": it is often an API key that is billed per token.
                used_percent(report, algorithm.window_secs, slot, model).unwrap_or(f64::INFINITY)
            }
            SwitchStrategy::ResetSoonest => resets_at(report, algorithm.window_secs, slot, model)
                .map_or(f64::INFINITY, |at| at as f64),
            SwitchStrategy::LeastBusy => {
                live.running.get(&e.account_id).copied().unwrap_or(0) as f64
            }
            _ => 0.0,
        }
    };
    items.sort_by(|a, b| rank(a).total_cmp(&rank(b)));
}

/// Weight 0 keeps an account as a backup.
pub fn is_backup(algorithm: &SwitchAlgorithm, account: &str) -> bool {
    algorithm.strategy == SwitchStrategy::Weighted && weight(&algorithm.weights, account) == 0
}

fn weight(weights: &BTreeMap<String, u32>, account: &str) -> u32 {
    weights.get(account).copied().unwrap_or(1)
}

/// Smooth weighted round robin: weights 3 and 1 give A A B A, not A A A B.
fn weighted_pick<'a>(
    accounts: &[&'a str],
    weights: &BTreeMap<String, u32>,
    turn: usize,
) -> Option<&'a str> {
    let total: i64 = accounts.iter().map(|a| i64::from(weight(weights, a))).sum();
    if total == 0 {
        return None;
    }
    let mut credit = vec![0_i64; accounts.len()];
    let mut pick = 0;
    for _ in 0..=turn % total as usize {
        for (c, account) in credit.iter_mut().zip(accounts) {
            *c += i64::from(weight(weights, account));
        }
        pick = (0..credit.len()).rev().max_by_key(|&i| credit[i])?;
        credit[pick] -= total;
    }
    Some(accounts[pick])
}

/// The custom rule that applies to `account`, given its usage per window, and the reason to show.
pub fn matching_rule<'a>(
    algorithm: &'a SwitchAlgorithm,
    account: &str,
    usage: impl Fn(Option<u64>) -> Option<f64>,
) -> Option<(&'a SwitchRule, String)> {
    let (rule, used) = algorithm
        .rules
        .iter()
        .filter(|r| r.enabled && r.account == account && r.to != account)
        .filter_map(|r| {
            let used = usage(r.window_secs)?;
            (used >= f64::from(r.used_percent)).then_some((r, used))
        })
        .min_by_key(|(r, _)| std::cmp::Reverse(r.used_percent))?;
    Some((rule, format!("{account} is at {}% (your rule: {}%)", used.floor(), rule.used_percent)))
}

/// The reason to show when `account` is past the algorithm's own switch point.
pub fn past_switch_point(
    algorithm: &SwitchAlgorithm,
    account: &str,
    usage: impl Fn(Option<u64>) -> Option<f64>,
) -> Option<String> {
    let used = usage(algorithm.window_secs)?;
    let limit = algorithm.switch_at_percent;
    (limit < 100 && used >= f64::from(limit))
        .then(|| format!("{account} is at {}% (switches at {limit}%)", used.floor()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use omni_protocol::QuotaKind;

    fn meter(id: &str, window: u64, used: f64, scope: QuotaScope) -> QuotaMeter {
        let mut m = QuotaMeter::new(id, id, QuotaKind::RollingWindow, "2026-12-25T00:00:00Z");
        m.window_secs = Some(window);
        m.used_ratio = Some(used);
        m.scope = scope;
        m
    }

    fn report(meters: Vec<QuotaMeter>) -> AccountLimitsReport {
        AccountLimitsReport {
            account_id: "a".into(),
            plugin_id: "claude-code".into(),
            authenticated: true,
            plan: None,
            meters,
            error: None,
            fetched_at: None,
            expires_at: None,
            cache_ttl_secs: None,
            from_cache: false,
        }
    }

    fn model(name: &str) -> CanonicalModelInfo {
        CanonicalModelInfo {
            family: "claude".into(),
            name: name.into(),
            version: None,
            fixed_effort: None,
            supports_fast_mode: false,
            is_local: false,
            is_openrouter: false,
            canonical_id: format!("claude/{name}"),
        }
    }

    #[test]
    fn usage_counts_only_limits_that_apply_to_the_model() {
        let mut overage = meter("extra", 604_800, 0.99, QuotaScope::Account);
        overage.is_overage = true;
        let mut other_slot = meter("openrouter", 86_400, 0.97, QuotaScope::Account);
        other_slot.slot = Some("openrouter".into());
        let group = QuotaScope::ModelGroup { name: "Gemini".into(), models: vec!["Gemini Neon".into()] };
        let rep = report(vec![
            meter("5h", 18_000, 0.2, QuotaScope::Account),
            meter("7d", 604_800, 0.4, QuotaScope::Account),
            meter("7d_opus", 604_800, 0.8, QuotaScope::Model { model: "Opus".into() }),
            meter("group", 604_800, 0.9, group),
            meter("chat", 604_800, 0.95, QuotaScope::Surface { surface: "Chat".into() }),
            overage,
            other_slot,
        ]);
        let used = |window, name| {
            used_percent(Some(&rep), window, Some("anthropic"), Some(&model(name))).unwrap().round()
        };
        assert_eq!(used(None, "opus"), 80.0);
        assert_eq!(used(None, "sonnet"), 40.0);
        assert_eq!(used(None, "neon"), 90.0);
        assert_eq!(used(Some(18_000), "opus"), 20.0);

        // Codex names its extra pools like this. They are not the plain model's limit.
        assert!(names_model("GPT-6.3-Codex-Spark", "codex-spark"));
        assert!(!names_model("GPT-6.3-Codex-Spark", "codex"));
        assert!(!names_model("GPT-6.3-Codex-Spark", "gpt"));
        assert!(names_model("Claude Opus 4.6 (Thinking)", "opus"));
        assert!(names_model("GPT-4o mini", "4o-mini"));

        let mut signed_out = rep.clone();
        signed_out.authenticated = false;
        assert_eq!(used_percent(Some(&signed_out), None, None, None), None);
        assert_eq!(used_percent(Some(&report(vec![])), None, None, None), None);
    }

    #[test]
    fn weights_spread_sessions_and_zero_is_backup_only() {
        let weights = BTreeMap::from([("a".to_owned(), 3), ("c".to_owned(), 0)]);
        let picks: String = (0..8)
            .map(|turn| weighted_pick(&["a", "b", "c"], &weights, turn).unwrap())
            .collect();
        assert_eq!(picks, "aabaaaba");
        assert_eq!(weighted_pick(&["c"], &weights, 5), None);
    }

    #[test]
    fn the_highest_matching_rule_wins() {
        let rule = |id: &str, at, window_secs, to: &str| SwitchRule {
            id: id.into(),
            enabled: true,
            account: "claude-1".into(),
            used_percent: at,
            window_secs,
            to: to.into(),
        };
        let mut algorithm = SwitchAlgorithm::builtin(SwitchStrategy::RoundRobin);
        algorithm.rules = vec![
            rule("low", 20, None, "codex-2"),
            rule("high", 50, None, "claude-1/haiku"),
            rule("weekly", 70, Some(604_800), "codex-3"),
        ];
        let picked = |five_hour: f64, weekly: f64| {
            matching_rule(&algorithm, "claude-1", |window| match window {
                Some(604_800) => Some(weekly),
                _ => Some(five_hour.max(weekly)),
            })
            .map(|(rule, _)| rule.id.clone())
        };
        assert_eq!(picked(19.9, 0.0), None);
        assert_eq!(picked(20.0, 0.0).as_deref(), Some("low"));
        assert_eq!(picked(95.0, 10.0).as_deref(), Some("high"));
        assert_eq!(picked(0.0, 70.0).as_deref(), Some("weekly"));

        let past = |algorithm: &SwitchAlgorithm, used| past_switch_point(algorithm, "claude-1", |_| used);
        assert_eq!(past(&algorithm, Some(100.0)), None, "at 100% the account simply runs out");
        algorithm.switch_at_percent = 80;
        assert_eq!(past(&algorithm, Some(79.0)), None);
        assert_eq!(past(&algorithm, None), None);
        assert_eq!(past(&algorithm, Some(80.4)).unwrap(), "claude-1 is at 80% (switches at 80%)");
    }
}
