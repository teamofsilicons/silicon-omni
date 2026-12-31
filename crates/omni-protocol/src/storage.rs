//! How much of a session Omni keeps, and for how long.

use serde::{Deserialize, Serialize};

/// How much is left of an older part of a session. Each level keeps less than the one before.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, Default,
)]
#[serde(rename_all = "snake_case")]
pub enum StorageLevel {
    /// Everything, as plain text.
    #[default]
    Full,
    /// Everything, compressed.
    Packed,
    /// Long tool texts keep their start and end. Reasoning and housekeeping lines are gone.
    Trimmed,
    /// Per tool call: its name, a short input, whether it worked, and how much it returned.
    Steps,
    /// Prompts, answers, and one line per turn such as "14 commands, 3 edits".
    Talk,
    /// The first request, the last answer, dates and counts.
    Summary,
    /// Nothing.
    Deleted,
}

impl StorageLevel {
    /// Every level that takes something away or compresses, mildest first.
    pub const STEPS: [Self; 6] = [
        Self::Packed,
        Self::Trimmed,
        Self::Steps,
        Self::Talk,
        Self::Summary,
        Self::Deleted,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::Packed => "packed",
            Self::Trimmed => "trimmed",
            Self::Steps => "steps",
            Self::Talk => "talk",
            Self::Summary => "summary",
            Self::Deleted => "deleted",
        }
    }

    pub fn parse(name: &str) -> Result<Self, String> {
        std::iter::once(Self::Full)
            .chain(Self::STEPS)
            .find(|level| level.name() == name)
            .ok_or_else(|| {
                format!(
                    "unknown storage level `{name}`: use full, packed, trimmed, steps, talk, \
                     summary or deleted"
                )
            })
    }

    /// True if nothing is lost.
    pub fn is_lossless(self) -> bool {
        self <= Self::Packed
    }
}

/// What a session is for. Work that somebody handed off is finished once it goes quiet, so its
/// history can shrink sooner than the conversation a person or an agent comes back to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SessionRole {
    #[default]
    Main,
    /// Started by another session to do one part of its work.
    Subagent,
    /// Runs once, such as a heartbeat or a scheduled task.
    Job,
}

/// What an app has said about storing one session. Saved with the session.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct SessionStorage {
    /// The storage profile of this session. Without one, Omni's own setting counts.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    pub role: SessionRole,
    /// Never shrink this session.
    #[serde(skip_serializing_if = "is_false")]
    pub pin: bool,
    /// Since when the app counts this session as archived.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archived_at: Option<String>,
    /// The least an archived session shrinks to, whatever its profile says.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archive_level: Option<StorageLevel>,
}

impl SessionStorage {
    /// True if this says nothing that is not the default.
    pub fn is_default(&self) -> bool {
        *self == Self::default()
    }
}

/// `_meta.omni.storage` of `session/new`, and the changes `_omni/sessions/storage` makes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct SessionStorageOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub profile: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<SessionRole>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pin: Option<bool>,
}

impl SessionStorageOptions {
    pub fn apply_to(self, storage: &mut SessionStorage) {
        if let Some(profile) = self.profile {
            storage.profile = Some(profile).filter(|p| !p.is_empty());
        }
        if let Some(role) = self.role {
            storage.role = role;
        }
        if let Some(pin) = self.pin {
            storage.pin = pin;
        }
    }
}

/// `[storage]` in `plugin.toml`: where a provider keeps its files, relative to the account's
/// folder. `*` stands for any part of one name, and `{id}` for the provider's session ID. Omni uses
/// this to measure, limit and delete them. It never leaves the account's folder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(default)]
pub struct StorageLayout {
    /// The files and folders of one conversation, such as `projects/*/{id}.jsonl`.
    pub conversations: Vec<String>,
    /// What may stay while the same work goes on elsewhere, such as long tool results that the
    /// history still points to. Deleted with the conversation once nobody needs it.
    pub attachments: Vec<String>,
    /// Logs that nobody reads again, such as `log/*.log`. Limited by age and size.
    pub logs: Vec<String>,
    /// What a run leaves behind, such as the prompt file it was started with. Limited by age only,
    /// because a run may still need it.
    pub leftovers: Vec<String>,
    /// SQLite databases that keep their size when their rows are deleted.
    pub databases: Vec<String>,
}

fn is_false(b: &bool) -> bool {
    !*b
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn levels_are_ordered_and_named() {
        let mut last = StorageLevel::Full;
        for level in StorageLevel::STEPS {
            assert!(level > last);
            assert_eq!(StorageLevel::parse(level.name()).unwrap(), level);
            assert_eq!(serde_json::to_value(level).unwrap(), level.name());
            last = level;
        }
        assert!(StorageLevel::parse("tiny").is_err());
    }

    #[test]
    fn a_session_without_its_own_setting_stays_as_it_was() {
        assert_eq!(serde_json::from_str::<SessionStorage>("{}").unwrap(), SessionStorage::default());
        assert!(serde_json::from_str::<SessionStorageOptions>(r#"{"profil":"agent"}"#).is_err());
    }
}
