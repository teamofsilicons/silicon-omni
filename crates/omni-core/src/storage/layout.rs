//! Where providers keep their files inside an account's folder.
//!
//! Plugins say so in `[storage]` of their `plugin.toml`. The official ones have done that since
//! 2.6.0. Omni knows it for their older versions too, because plugins are updated on their own.
//! Nothing here follows a symbolic link or looks at anything outside the account's folder.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;

use omni_protocol::{IsolationMode, PluginManifest, StorageLayout};

const ID: &str = "{id}";

/// A provider's file or folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Found {
    pub path: PathBuf,
    /// The conversation it belongs to.
    pub id: Option<String>,
    pub bytes: u64,
    /// The last change to it, or to anything in it.
    pub changed: SystemTime,
}

/// The files of one account.
#[derive(Debug, Clone)]
pub struct AccountFiles {
    root: PathBuf,
    layout: StorageLayout,
}

impl AccountFiles {
    /// `None` if Omni does not own this folder, or does not know what is in it.
    pub fn open(root: PathBuf, plugin_id: &str, manifest: Option<&PluginManifest>) -> Option<Self> {
        // An account that lives in the person's own home, or a link to there, is not Omni's.
        if manifest.is_some_and(|m| m.isolation == IsolationMode::SystemHome)
            || !fs::symlink_metadata(&root).is_ok_and(|md| md.is_dir())
        {
            return None;
        }
        let layout = manifest.and_then(|m| m.storage.clone()).or_else(|| known_layout(plugin_id))?;
        Some(Self { root, layout })
    }

    /// True if conversations are files here, so that Omni can see and delete them itself.
    pub fn has_conversation_files(&self) -> bool {
        !self.layout.conversations.is_empty()
    }

    pub fn conversations(&self) -> Vec<Found> {
        self.find(&self.layout.conversations)
    }

    pub fn attachments(&self) -> Vec<Found> {
        self.find(&self.layout.attachments)
    }

    pub fn logs(&self) -> Vec<Found> {
        self.find(&self.layout.logs)
    }

    pub fn leftovers(&self) -> Vec<Found> {
        self.find(&self.layout.leftovers)
    }

    pub fn databases(&self) -> Vec<Found> {
        self.find(&self.layout.databases)
    }

    fn find(&self, patterns: &[String]) -> Vec<Found> {
        let mut found: Vec<Found> = Vec::new();
        for pattern in patterns {
            let parts: Vec<_> = Path::new(pattern).components().collect();
            let names: Option<Vec<&str>> = parts
                .iter()
                .map(|part| match part {
                    Component::Normal(name) => name.to_str(),
                    _ => None,
                })
                .collect();
            // A pattern that leaves the folder, or one that is the whole folder, is a mistake.
            if let Some(names) = names.filter(|names| !names.is_empty()) {
                walk(&self.root, &names, None, &mut found);
            }
        }
        found.sort_by(|a, b| a.path.cmp(&b.path));
        found.dedup_by(|a, b| a.path == b.path);
        found
    }
}

/// By conversation, what belongs to it.
pub fn by_id(found: Vec<Found>) -> HashMap<String, Vec<Found>> {
    let mut map: HashMap<String, Vec<Found>> = HashMap::new();
    for one in found {
        if let Some(id) = one.id.clone() {
            map.entry(id).or_default().push(one);
        }
    }
    map
}

/// Delete a file, or a folder and what is in it.
pub fn remove(path: &Path) -> io::Result<()> {
    let result = match fs::symlink_metadata(path) {
        Ok(md) if md.is_dir() => fs::remove_dir_all(path),
        Ok(_) => fs::remove_file(path),
        Err(err) => Err(err),
    };
    match result {
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        other => other,
    }
}

fn walk(dir: &Path, names: &[&str], id: Option<String>, found: &mut Vec<Found>) {
    let Some((pattern, rest)) = names.split_first() else {
        return;
    };
    let mut visit = |path: PathBuf, id: Option<String>| {
        let Ok(md) = fs::symlink_metadata(&path) else { return };
        if md.is_symlink() {
            return;
        }
        if !rest.is_empty() {
            if md.is_dir() {
                walk(&path, rest, id, found);
            }
            return;
        }
        let (bytes, changed) = measure(&path, &md);
        found.push(Found { path, id, bytes, changed });
    };
    if !pattern.contains('*') && !pattern.contains(ID) {
        visit(dir.join(pattern), id);
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        if let Some(new) = entry.file_name().to_str().and_then(|name| matches(pattern, name)) {
            visit(entry.path(), new.or_else(|| id.clone()));
        }
    }
}

/// The size of a file or folder and its last change.
fn measure(path: &Path, md: &fs::Metadata) -> (u64, SystemTime) {
    let changed = md.modified().unwrap_or_else(|_| SystemTime::now());
    if !md.is_dir() {
        return (md.len(), changed);
    }
    let mut sum = (0, changed);
    for entry in fs::read_dir(path).into_iter().flatten().flatten() {
        if let Ok(md) = fs::symlink_metadata(entry.path()) {
            let (bytes, changed) = measure(&entry.path(), &md);
            sum = (sum.0 + bytes, sum.1.max(changed));
        }
    }
    sum
}

/// The size of a folder, without following links.
pub fn size_of(path: &Path) -> u64 {
    fs::symlink_metadata(path).map_or(0, |md| measure(path, &md).0)
}

/// `Some` if the name fits, with the conversation's ID if the pattern asks for one.
fn matches(pattern: &str, name: &str) -> Option<Option<String>> {
    let Some((before, after)) = pattern.split_once(ID) else {
        return fits(pattern, name).then_some(None);
    };
    let is_id = |c: char| c.is_ascii_alphanumeric() || c == '-' || c == '_';
    let bounds = || (0..=name.len()).filter(|at| name.is_char_boundary(*at));
    let starts: Vec<_> = bounds().filter(|at| fits(before, &name[..*at])).collect();
    let ends: Vec<_> = bounds().filter(|at| fits(after, &name[*at..])).collect();
    let ids = starts.iter().flat_map(|start| ends.iter().map(move |end| (*start, *end)));
    // In `rollout-*-{id}` both parts may contain a dash. An ID that is a UUID settles it.
    let (_, start, end) = ids
        .filter(|(start, end)| start < end && name[*start..*end].chars().all(is_id))
        .map(|(start, end)| (uuid::Uuid::parse_str(&name[start..end]).is_err(), start, end))
        .min_by_key(|(no_uuid, start, end)| (*no_uuid, end - start))?;
    Some(Some(name[start..end].to_owned()))
}

/// `*` stands for anything, also for nothing.
fn fits(pattern: &str, name: &str) -> bool {
    match pattern.split_once('*') {
        None => pattern == name,
        Some((start, rest)) => name.strip_prefix(start).is_some_and(|name| {
            (0..=name.len()).filter(|at| name.is_char_boundary(*at)).any(|at| fits(rest, &name[at..]))
        }),
    }
}

/// What the official plugins had in their folders before they said so themselves.
fn known_layout(plugin_id: &str) -> Option<StorageLayout> {
    let list = |of: &[&str]| of.iter().map(|s| (*s).to_owned()).collect();
    Some(match plugin_id {
        "claude-code" => StorageLayout {
            conversations: list(&["projects/*/{id}.jsonl"]),
            attachments: list(&["projects/*/{id}", "session-env/{id}", "file-history/{id}"]),
            logs: list(&["telemetry/*", "debug/*"]),
            leftovers: list(&["sessions/*", "shell-snapshots/*", "backups/*", "prompts/*"]),
            databases: vec![],
        },
        "codex" => StorageLayout {
            conversations: list(&[
                "sessions/*/*/*/rollout-*-{id}.jsonl",
                "archived_sessions/rollout-*-{id}.jsonl",
            ]),
            attachments: list(&["thread-writer-locks/{id}.lock"]),
            logs: list(&["log/*"]),
            leftovers: list(&["shell_snapshots/*", ".tmp/plugins-clone-*", "prompts/*"]),
            databases: list(&["*.sqlite"]),
        },
        "antigravity" => StorageLayout {
            conversations: list(&["agy-home/.gemini/antigravity-cli/conversations/{id}.db*"]),
            attachments: list(&["agy-home/.gemini/antigravity-cli/brain/{id}"]),
            logs: list(&[
                "agy-home/.gemini/antigravity-cli/log/*",
                "agy-home/.gemini/antigravity-cli/crashes/*",
            ]),
            ..Default::default()
        },
        "opencode" => StorageLayout {
            logs: list(&["data/opencode/log/*"]),
            leftovers: list(&["config/opencode/prompts/*"]),
            ..Default::default()
        },
        "pi" => StorageLayout {
            conversations: list(&["sessions/*_{id}.jsonl"]),
            leftovers: list(&["prompts/*"]),
            ..Default::default()
        },
        _ => return None,
    })
}

/// The name of a folder, for people.
pub fn name_of(path: &Path) -> &str {
    path.file_name().and_then(OsStr::to_str).unwrap_or("?")
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: &str = "019b1f7e-1111-7000-8000-00000000000a";
    const B: &str = "019b1f7e-1111-7000-8000-00000000000b";

    fn write(root: &Path, name: &str, text: &str) {
        let path = root.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    #[test]
    fn plugins_say_the_same_as_omni_knows() {
        for id in ["claude-code", "codex", "antigravity", "opencode", "pi"] {
            let file = format!("{}/../../plugins/{id}/plugin.toml", env!("CARGO_MANIFEST_DIR"));
            let manifest: PluginManifest = toml::from_str(&fs::read_to_string(file).unwrap()).unwrap();
            assert_eq!(manifest.storage, known_layout(id), "{id}");
        }
    }

    #[test]
    fn names_give_the_id() {
        let id = |pattern: &str, name: &str| matches(pattern, name).flatten();
        assert_eq!(id("rollout-*-{id}.jsonl", &format!("rollout-2026-12-05T10-11-12-{A}.jsonl")).as_deref(), Some(A));
        assert_eq!(id("*_{id}.jsonl", &format!("2026-12-05T10_{A}.jsonl")).as_deref(), Some(A));
        assert_eq!(id("{id}.db*", "abc.db-wal").as_deref(), Some("abc"));
        assert_eq!(id("ses-{id}", "ses-ses_01").as_deref(), Some("ses_01"));
        assert_eq!(matches("{id}.jsonl", ".jsonl"), None);
        assert_eq!(matches("{id}.jsonl", "a b.jsonl"), None);
        assert_eq!(matches("cli-*.log", "cli-1.log"), Some(None));
        assert_eq!(matches("cli-*.log", "cli-1.txt"), None);
    }

    #[test]
    fn finds_conversations_of_older_plugins_and_nothing_else() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("account");
        write(&root, &format!("projects/-w/{A}.jsonl"), "12345");
        write(&root, &format!("projects/-w/{A}/tool-results/x.txt"), "123");
        write(&root, &format!("projects/-w/{B}.jsonl"), "1");
        write(&root, "projects/-w/memory/MEMORY.md", "keep");
        write(&root, ".credentials.json", "keep");
        write(&root, "sessions/12.json", "{}");
        let files = AccountFiles::open(root.clone(), "claude-code", None).unwrap();
        let found = by_id(files.conversations());
        assert_eq!((found.len(), found[A][0].bytes), (2, 5));
        let attached = files.attachments();
        assert_eq!(attached.iter().map(|f| (f.id.as_deref(), f.bytes)).collect::<Vec<_>>(), [
            (Some(A), 3),
            // Not a conversation, but it looks like one by its name alone. Only known IDs count.
            (Some("memory"), 4),
        ]);
        assert_eq!((files.logs().len(), files.leftovers().len()), (0, 1));
        assert!(AccountFiles::open(root, "somebody-elses", None).is_none());
    }

    #[test]
    fn never_leaves_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let outside = dir.path().join("own");
        write(&outside, &format!("p/{A}.jsonl"), "mine");
        let root = dir.path().join("account");
        write(&root, "x", "");
        std::os::unix::fs::symlink(&outside, root.join("projects")).unwrap();
        let files = |root: PathBuf, layout: &[&str]| AccountFiles {
            root,
            layout: StorageLayout {
                conversations: layout.iter().map(|s| (*s).to_owned()).collect(),
                ..Default::default()
            },
        };
        for pattern in ["projects/*/{id}.jsonl", "../own/p/{id}.jsonl", "/tmp/*", "", "."] {
            assert!(files(root.clone(), &[pattern]).conversations().is_empty(), "{pattern}");
        }
        // The whole account may be a link to the person's own folder.
        let link = dir.path().join("link");
        std::os::unix::fs::symlink(&outside, &link).unwrap();
        assert!(AccountFiles::open(link, "claude-code", None).is_none());

        remove(&root.join("projects")).unwrap();
        assert!(outside.join(format!("p/{A}.jsonl")).exists(), "only the link goes");
    }
}
