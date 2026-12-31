//! Storage settings: the profiles, `storage.toml`, and when a part of a session is due.

use std::fs;
use std::path::PathBuf;

use omni_protocol::{SessionRole, SessionStorage, StorageLevel};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::paths::{OmniPaths, atomic_write_private};

const MINUTE: i64 = 60_000;
const HOUR: i64 = 60 * MINUTE;
const DAY: i64 = 24 * HOUR;
const MB: u64 = 1_000_000;

pub const DEFAULT_PROFILE: &str = "agent";

/// After how many milliseconds each of [`StorageLevel::STEPS`] applies.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Ages([Option<i64>; 6]);

impl Ages {
    const fn new(ages: [Option<i64>; 6]) -> Self {
        Self(ages)
    }

    pub fn after(&self, level: StorageLevel) -> Option<i64> {
        StorageLevel::STEPS.iter().position(|l| *l == level).and_then(|at| self.0[at])
    }

    fn describe(&self) -> Value {
        StorageLevel::STEPS
            .iter()
            .zip(self.0)
            .filter_map(|(level, after)| Some((level.name().to_owned(), json!(show_age(after?)))))
            .collect()
    }
}

/// A named set of storage settings.
#[derive(Debug, Clone, Copy)]
pub struct Profile {
    pub name: &'static str,
    pub made_for: &'static str,
    pub what_it_does: &'static str,
    /// What is left where `complete` needs 100 GB for the same work: after a year, and after a
    /// month. Worked out from 26 days of a server with 1,095 sessions. The share gets smaller with
    /// time, because what is recent stays whole.
    pub gb_of_100: [u32; 2],
    /// Counted from each event, so that a conversation that never ends shrinks from its old end.
    history: Ages,
    /// Subagents and one-off jobs, counted from their last event.
    finished: Ages,
    /// Counted from when the app archived the session.
    archived: Ages,
    /// How long a provider's copy stays after its last turn. `None` keeps it.
    copies: Option<i64>,
    logs_age: i64,
    logs_bytes: u64,
}

pub const PROFILES: [Profile; 4] = [
    Profile {
        name: "agent",
        made_for: "Agents that work on their own and keep long conversations. The default.",
        what_it_does: "Today stays complete. After a day, long tool output keeps only its start \
                       and end. After three days, one short line per tool call is left. After a \
                       week, every prompt and answer stays, plus one line per turn that says which \
                       tools ran. Finished subagents and jobs are deleted after a week.",
        gb_of_100: [4, 22],
        history: Ages::new([None, Some(DAY), Some(3 * DAY), Some(7 * DAY), None, None]),
        finished: Ages::new([None, None, None, Some(3 * HOUR), None, Some(7 * DAY)]),
        archived: Ages::new([Some(0), None, None, Some(DAY), None, None]),
        copies: Some(DAY),
        logs_age: 3 * DAY,
        logs_bytes: 50 * MB,
    },
    Profile {
        name: "editor",
        made_for: "Apps where a person works in the session and scrolls back, such as a code editor.",
        what_it_does: "Everything can be read and continued exactly as it was for two weeks. After \
                       that, long tool output keeps only its start and end. Prompts, answers and \
                       tool calls stay.",
        gb_of_100: [12, 91],
        history: Ages::new([Some(DAY), Some(14 * DAY), None, None, None, None]),
        finished: Ages::new([None, Some(3 * DAY), None, None, None, None]),
        archived: Ages::new([Some(0), Some(7 * DAY), None, None, None, None]),
        copies: Some(30 * DAY),
        logs_age: 3 * DAY,
        logs_bytes: 50 * MB,
    },
    Profile {
        name: "ephemeral",
        made_for: "Many short sessions that nobody comes back to, such as a chat on a website, a \
                   bot, or a build job.",
        what_it_does: "After an hour, only prompts, answers and one line per turn are left. \
                       Everything is deleted after 30 days, finished subagents and jobs after one.",
        gb_of_100: [1, 12],
        history: Ages::new([None, None, None, Some(HOUR), None, Some(30 * DAY)]),
        finished: Ages::new([None, None, None, Some(HOUR), None, Some(DAY)]),
        archived: Ages::new([Some(0), None, None, Some(0), None, None]),
        copies: Some(0),
        logs_age: DAY,
        logs_bytes: 20 * MB,
    },
    Profile {
        name: "complete",
        made_for: "Audits and debugging, where every detail may be needed again.",
        what_it_does: "Nothing is lost. Older history is only compressed, and the providers keep \
                       their own copies too.",
        gb_of_100: [100, 100],
        history: Ages::new([Some(7 * DAY), None, None, None, None, None]),
        finished: Ages::new([Some(DAY), None, None, None, None, None]),
        archived: Ages::new([Some(0), None, None, None, None, None]),
        copies: None,
        logs_age: 30 * DAY,
        logs_bytes: 500 * MB,
    },
];

pub fn profile(name: &str) -> Result<&'static Profile, String> {
    PROFILES.iter().find(|p| p.name == name).ok_or_else(|| {
        let names: Vec<_> = PROFILES.iter().map(|p| p.name).collect();
        format!("unknown storage profile `{name}`: use {}", names.join(", "))
    })
}

impl Profile {
    pub fn describe(&self) -> Value {
        json!({
            "name": self.name,
            "madeFor": self.made_for,
            "whatItDoes": self.what_it_does,
            "default": self.name == DEFAULT_PROFILE,
            "gbOf100": self.gb_of_100[0],
            "gbOf100AfterAMonth": self.gb_of_100[1],
            "history": self.history.describe(),
            "finished": self.finished.describe(),
            "archived": self.archived.describe(),
            "providerCopies": self.copies.map_or("forever".into(), show_age),
            "logs": { "keep": show_age(self.logs_age), "maxSize": show_size(self.logs_bytes) },
        })
    }
}

/// `storage.toml`. Every value is optional and changes the one of the profile.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct StorageConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    /// Shrink sooner, oldest first, until everything Omni keeps fits.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_total: Option<String>,
    /// False: sessions from before Omni first cleaned up here keep every detail.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub apply_to_past: Option<bool>,
    /// Count which old parts of sessions are read again, in `storage-reads.json`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub count_reads: Option<bool>,
    #[serde(skip_serializing_if = "AgesConfig::is_empty")]
    pub history: AgesConfig,
    #[serde(skip_serializing_if = "AgesConfig::is_empty")]
    pub finished: AgesConfig,
    #[serde(skip_serializing_if = "AgesConfig::is_empty")]
    pub archived: AgesConfig,
    #[serde(skip_serializing_if = "CopiesConfig::is_empty")]
    pub provider_copies: CopiesConfig,
    #[serde(skip_serializing_if = "LogsConfig::is_empty")]
    pub logs: LogsConfig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct AgesConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub packed_after: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trimmed_after: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub steps_after: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub talk_after: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary_after: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub deleted_after: Option<String>,
}

impl AgesConfig {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    fn change(&self, mut ages: Ages) -> Result<Ages, String> {
        let set = [
            &self.packed_after,
            &self.trimmed_after,
            &self.steps_after,
            &self.talk_after,
            &self.summary_after,
            &self.deleted_after,
        ];
        for (age, text) in ages.0.iter_mut().zip(set) {
            if let Some(text) = text {
                *age = parse_age(text)?;
            }
        }
        Ok(ages)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct CopiesConfig {
    /// How long after its last turn: `1d`, `0` for as soon as the provider's process ends, or
    /// `forever`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep: Option<String>,
}

impl CopiesConfig {
    fn is_empty(&self) -> bool {
        self.keep.is_none()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct LogsConfig {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keep: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_size: Option<String>,
}

impl LogsConfig {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// The settings that count, with every age in milliseconds.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Policy {
    pub profile: &'static str,
    history: Ages,
    finished: Ages,
    archived: Ages,
    copies: Option<i64>,
    pub logs_age: i64,
    pub logs_bytes: u64,
    pub max_total: Option<u64>,
    pub apply_to_past: bool,
    pub count_reads: bool,
    /// Every age is divided by this. Above 1 while everything together is over `max_total`.
    pub hurry: i64,
    /// Sessions cannot choose a profile of their own. See [`Policy::now`].
    only: bool,
}

impl StorageConfig {
    pub fn path(paths: &OmniPaths) -> PathBuf {
        paths.root.join("storage.toml")
    }

    /// Without a file, the defaults count. A file that cannot be understood is an error: guessing
    /// could throw away what somebody wanted to keep.
    pub fn load(paths: &OmniPaths) -> Result<Self, String> {
        let path = Self::path(paths);
        let raw = match fs::read_to_string(&path) {
            Ok(raw) => raw,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(Self::default()),
            Err(err) => return Err(format!("cannot read {}: {err}", path.display())),
        };
        let config: Self = toml::from_str(&raw)
            .map_err(|err| format!("{} has a mistake: {}", path.display(), err.message()))?;
        config.policy().map_err(|err| format!("{} has a mistake: {err}", path.display()))?;
        Ok(config)
    }

    pub fn save(&self, paths: &OmniPaths) -> Result<(), String> {
        self.policy()?;
        let body = toml::to_string_pretty(self).map_err(|e| e.to_string())?;
        let text = format!(
            "# How much of old sessions Omni keeps. `omni storage profiles` explains the choices.\n{body}"
        );
        atomic_write_private(&Self::path(paths), text.as_bytes()).map_err(|e| e.to_string())
    }

    pub fn policy(&self) -> Result<Policy, String> {
        let base = profile(self.profile.as_deref().unwrap_or(DEFAULT_PROFILE))?;
        let logs_age = match &self.logs.keep {
            Some(text) => parse_age(text)?.unwrap_or(i64::MAX / 4),
            None => base.logs_age,
        };
        Ok(Policy {
            profile: base.name,
            history: self.history.change(base.history)?,
            finished: self.finished.change(base.finished)?,
            archived: self.archived.change(base.archived)?,
            copies: match &self.provider_copies.keep {
                Some(text) => parse_age(text)?,
                None => base.copies,
            },
            logs_age,
            logs_bytes: self.logs.max_size.as_deref().map_or(Ok(base.logs_bytes), parse_size)?,
            max_total: self.max_total.as_deref().map(parse_size).transpose()?,
            apply_to_past: self.apply_to_past.unwrap_or(true),
            count_reads: self.count_reads.unwrap_or(false),
            hurry: 1,
            only: false,
        })
    }
}

impl Policy {
    /// The settings at this moment, and what is wrong with them. While they cannot be read, nothing
    /// is cut in any session: what a person wanted to keep is not known then.
    pub fn now(paths: &OmniPaths) -> (Self, Option<String>) {
        let read = StorageConfig::load(paths).and_then(|config| config.policy());
        match read {
            Ok(policy) => (policy, None),
            Err(err) => {
                let careful = StorageConfig { profile: Some("complete".into()), ..Default::default() };
                let policy = Self { only: true, ..careful.policy().expect("`complete` is a profile") };
                (policy, Some(format!("{err}. Until this is fixed, Omni cuts nothing.")))
            }
        }
    }

    /// The policy of one session, which may have chosen another profile.
    pub fn for_session(&self, storage: Option<&SessionStorage>) -> Self {
        let own = storage.and_then(|s| s.profile.as_deref()).and_then(|name| profile(name).ok());
        match own {
            Some(own) if own.name != self.profile && !self.only => Self {
                profile: own.name,
                history: own.history,
                finished: own.finished,
                archived: own.archived,
                copies: own.copies,
                ..self.clone()
            },
            _ => self.clone(),
        }
    }

    /// How long a provider's copy of this session stays after its last turn.
    pub fn copies_for(&self, storage: Option<&SessionStorage>) -> Option<i64> {
        let storage = storage.cloned().unwrap_or_default();
        if storage.pin {
            return None;
        }
        // Somebody who archives a session does not expect to go on right away. When they do, the
        // provider gets the history from Omni.
        let keep = self.copies?;
        Some(if storage.archived_at.is_some() { 0 } else { keep / self.hurry })
    }

    /// When an event turns each of [`StorageLevel::STEPS`], in milliseconds since 1970.
    pub fn due(&self, storage: &SessionStorage, session_end: i64, event: i64, exact: bool) -> [i64; 6] {
        let mut due = [i64::MAX; 6];
        if storage.pin {
            return due;
        }
        let archived = storage.archived_at.as_deref().and_then(millis);
        for (at, due) in due.iter_mut().enumerate() {
            let mut add = |from: Option<i64>, after: Option<i64>| {
                if let (Some(from), Some(after)) = (from, after) {
                    *due = (*due).min(due_at(from, after / self.hurry, exact));
                }
            };
            add(Some(event), self.history.0[at]);
            add((storage.role != SessionRole::Main).then_some(session_end), self.finished.0[at]);
            add(archived, self.archived.0[at]);
            let asked = storage.archive_level.is_some_and(|l| l >= StorageLevel::STEPS[at]);
            add(archived, asked.then_some(0));
        }
        due
    }
}

/// `from + after`, moved to the next full step. Without that, a conversation that goes on all day
/// would be rewritten every few minutes, for a few lines each time.
fn due_at(from: i64, after: i64, exact: bool) -> i64 {
    let due = from.saturating_add(after);
    if exact {
        return due;
    }
    let step = (after / 8).clamp(MINUTE, 12 * HOUR);
    due.div_euclid(step).saturating_add(1).saturating_mul(step)
}

/// The time of an event in milliseconds since 1970.
pub fn millis(at: &str) -> Option<i64> {
    chrono::DateTime::parse_from_rfc3339(at).ok().map(|t| t.timestamp_millis())
}

/// `90m`, `3h`, `1d`, `2w`, `0`, or `never` / `forever`.
pub fn parse_age(text: &str) -> Result<Option<i64>, String> {
    let text = text.trim();
    if matches!(text, "never" | "forever") {
        return Ok(None);
    }
    let digits = text.trim_end_matches(|c: char| c.is_ascii_alphabetic());
    let unit = match text[digits.len()..].trim() {
        "m" | "min" => Some(MINUTE),
        "h" => Some(HOUR),
        "d" => Some(DAY),
        "w" => Some(7 * DAY),
        "" if digits.trim() == "0" => Some(0),
        _ => None,
    };
    digits
        .trim()
        .parse::<i64>()
        .ok()
        .filter(|n| *n >= 0)
        .zip(unit)
        .and_then(|(n, unit)| n.checked_mul(unit))
        .map(Some)
        .ok_or_else(|| format!("`{text}` is not a time: write 90m, 3h, 1d, 2w or never"))
}

pub fn show_age(ms: i64) -> String {
    for (unit, name) in [(DAY, "d"), (HOUR, "h"), (MINUTE, "m")] {
        if ms > 0 && ms % unit == 0 {
            return format!("{}{name}", ms / unit);
        }
    }
    if ms <= 0 { "0".into() } else { format!("{}m", ms / MINUTE + 1) }
}

/// `50MB`, `2GB`, `800KB`, or a number of bytes.
pub fn parse_size(text: &str) -> Result<u64, String> {
    let text = text.trim();
    let digits = text.trim_end_matches(|c: char| c.is_ascii_alphabetic());
    let unit = match text[digits.len()..].to_ascii_uppercase().as_str() {
        "" | "B" => 1.0,
        "KB" | "K" => 1e3,
        "MB" | "M" => 1e6,
        "GB" | "G" => 1e9,
        "TB" | "T" => 1e12,
        _ => 0.0,
    };
    match digits.trim().parse::<f64>() {
        Ok(n) if n.is_finite() && n >= 0.0 && unit > 0.0 => Ok((n * unit) as u64),
        _ => Err(format!("`{text}` is not a size: write 800KB, 50MB or 2GB")),
    }
}

pub fn show_size(bytes: u64) -> String {
    let size = bytes as f64;
    for (unit, name) in [(1e9, "GB"), (1e6, "MB"), (1e3, "KB")] {
        if size >= unit {
            let n = size / unit;
            return if n >= 10.0 || n.fract() < 0.05 {
                format!("{n:.0} {name}")
            } else {
                format!("{n:.1} {name}")
            };
        }
    }
    format!("{bytes} B")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_and_sizes_are_read_and_shown() {
        assert_eq!(parse_age("90m").unwrap(), Some(90 * MINUTE));
        assert_eq!(parse_age(" 2w ").unwrap(), Some(14 * DAY));
        assert_eq!(parse_age("0").unwrap(), Some(0));
        assert_eq!(parse_age("never").unwrap(), None);
        for wrong in ["", "5", "-1d", "1y", "d", "1.5d", "99999999999999999d"] {
            assert!(parse_age(wrong).is_err(), "{wrong}");
        }
        assert_eq!(show_age(14 * DAY), "14d");
        assert_eq!(show_age(90 * MINUTE), "90m");
        assert_eq!(parse_size("2GB").unwrap(), 2_000_000_000);
        assert_eq!(parse_size("1.5 mb").unwrap(), 1_500_000);
        assert!(parse_size("lots").is_err());
        assert_eq!(show_size(1_500_000), "1.5 MB");
        assert_eq!(show_size(50_000_000), "50 MB");
        assert_eq!(show_size(12), "12 B");
    }

    #[test]
    fn a_single_value_changes_the_profile_and_a_mistake_is_an_error() {
        let config: StorageConfig =
            toml::from_str("profile = \"agent\"\n[history]\ntalk_after = \"14d\"\nsteps_after = \"never\"").unwrap();
        let policy = config.policy().unwrap();
        assert_eq!(policy.history.after(StorageLevel::Talk), Some(14 * DAY));
        assert_eq!(policy.history.after(StorageLevel::Steps), None);
        assert_eq!(policy.history.after(StorageLevel::Trimmed), Some(DAY));

        let dir = tempfile::tempdir().unwrap();
        let paths = OmniPaths::new(dir.path());
        assert_eq!(StorageConfig::load(&paths).unwrap().policy().unwrap().profile, "agent");
        for wrong in ["profil = \"agent\"", "profile = \"tiny\"", "[history]\ntalk_after = \"soon\""] {
            fs::write(StorageConfig::path(&paths), wrong).unwrap();
            assert!(StorageConfig::load(&paths).is_err(), "{wrong}");
        }
        config.save(&paths).unwrap();
        assert_eq!(StorageConfig::load(&paths).unwrap(), config);
    }

    #[test]
    fn events_are_due_by_their_own_age_the_session_end_or_the_archive() {
        let policy = StorageConfig::default().policy().unwrap();
        let [_, trimmed, steps, talk, summary, deleted] =
            policy.due(&SessionStorage::default(), 50 * DAY, 10 * DAY, true);
        assert_eq!((trimmed, steps, talk), (11 * DAY, 13 * DAY, 17 * DAY));
        assert_eq!((summary, deleted), (i64::MAX, i64::MAX));

        let job = SessionStorage { role: SessionRole::Job, ..Default::default() };
        let due = policy.due(&job, 50 * DAY, 49 * DAY, true);
        assert_eq!((due[3], due[5]), (50 * DAY + 3 * HOUR, 57 * DAY));

        let archived = SessionStorage {
            archived_at: Some("1970-01-13T00:00:00Z".into()),
            archive_level: Some(StorageLevel::Trimmed),
            ..Default::default()
        };
        let due = policy.due(&archived, 50 * DAY, 11 * DAY + HOUR, true);
        assert_eq!((due[0], due[1], due[3]), (12 * DAY, 12 * DAY, 13 * DAY));
        assert_eq!(policy.copies_for(Some(&archived)), Some(0));

        let pinned = SessionStorage { pin: true, ..job };
        assert_eq!(policy.due(&pinned, 0, 0, true), [i64::MAX; 6]);
        assert_eq!(policy.copies_for(Some(&pinned)), None);
    }

    #[test]
    fn work_is_done_in_steps_and_never_early() {
        for after in [0, HOUR, DAY, 7 * DAY, 30 * DAY] {
            for from in [0, 1, 12_345_678, 3 * DAY + 7] {
                let due = due_at(from, after, false);
                assert!(due > from + after && due <= from + after + (after / 8).clamp(MINUTE, 12 * HOUR));
            }
        }
    }
}
