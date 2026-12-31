//! `provider-copies.json`: every conversation Omni has opened with a provider, until it is deleted
//! there. A session names the ones it uses now; all others in this list are of no use any more.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead};
use std::path::PathBuf;
use std::time::Duration;

use omni_protocol::{AccountBinding, DiscardSessionParams, Event, EventPayload, MetaKind};
use serde::{Deserialize, Serialize};

use super::layout::{self, AccountFiles, Found, by_id};
use super::quietly;
use crate::paths::{OmniPaths, atomic_write_private};
use crate::plugin_client::PluginClientPool;
use crate::registry::Registry;
use crate::store::{SessionStore, StoreError};

/// So many conversations a plugin gets to delete in one request.
const AT_ONCE: usize = 200;
/// How long to wait before a provider is asked again to delete what it could not.
const ASK_AGAIN: i64 = 24 * 3_600_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct ProviderCopy {
    pub plugin_id: String,
    pub session_id: String,
    pub cwd: String,
    /// When Omni wrote it down, in milliseconds since 1970.
    pub since: i64,
    /// When its session stopped using it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub let_go: Option<i64>,
    /// The conversation is deleted. What it left next to it, such as long tool results, is not.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub only_attachments: bool,
    /// When deleting it failed the last time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub failed: Option<i64>,
}

/// By account, then by the provider's ID.
pub type Copies = BTreeMap<String, BTreeMap<String, ProviderCopy>>;

#[derive(Debug, Serialize, Deserialize, Default)]
#[serde(default)]
struct Book {
    /// Everything that older sessions name is in here.
    complete: bool,
    copies: Copies,
}

/// The list on disk. Each change reads and writes the file under a lock, because commands may run
/// next to the daemon.
#[derive(Debug, Clone)]
pub struct CopyBook {
    paths: OmniPaths,
}

impl CopyBook {
    pub fn new(paths: OmniPaths) -> Self {
        Self { paths }
    }

    fn path(&self) -> PathBuf {
        self.paths.root.join("provider-copies.json")
    }

    fn change<T>(&self, change: impl FnOnce(&mut Book) -> T) -> io::Result<T> {
        let lock = OpenOptions::new()
            .create(true)
            .append(true)
            .open(self.paths.root.join(".provider-copies.lock"))?;
        fs2::FileExt::lock_exclusive(&lock)?;
        // A damaged list is made again from the sessions.
        let old = fs::read(self.path()).unwrap_or_default();
        let mut book: Book = serde_json::from_slice(&old).unwrap_or_default();
        let result = change(&mut book);
        let new = serde_json::to_vec(&book)?;
        if new != old {
            atomic_write_private(&self.path(), &new)?;
        }
        Ok(result)
    }

    /// Write down a conversation that Omni has just opened.
    pub fn note(&self, account_id: &str, native_id: &str, copy: ProviderCopy) {
        let result = self.change(|book| {
            let account = book.copies.entry(account_id.to_owned()).or_default();
            account.entry(native_id.to_owned()).or_insert(copy);
        });
        if let Err(err) = result {
            tracing::warn!("could not write down a provider's conversation: {err}");
        }
    }

    /// Its session does not use this one any more, since `at`. It can be deleted.
    pub fn let_go(&self, account_id: &str, native_id: &str, copy: ProviderCopy, at: i64) {
        let result = self.change(|book| {
            let account = book.copies.entry(account_id.to_owned()).or_default();
            let known = account.entry(native_id.to_owned()).or_insert(copy);
            known.let_go.get_or_insert(at);
        });
        if let Err(err) = result {
            tracing::warn!("could not write down a provider's conversation: {err}");
        }
    }

    pub fn rename_session(&self, old: &str, new: &str) {
        let _ = self.change(|book| {
            for copy in book.copies.values_mut().flat_map(BTreeMap::values_mut) {
                if copy.session_id == old {
                    copy.session_id = new.to_owned();
                }
            }
        });
    }

    pub fn all(&self) -> io::Result<Copies> {
        self.change(|book| book.copies.clone())
    }

    pub fn is_complete(&self) -> bool {
        self.change(|book| book.complete).unwrap_or(false)
    }

    /// Add every conversation that the sessions of older versions name. Their logs say which ones
    /// Omni opened. This has to happen before those lines are cut.
    pub fn complete(&self, store: &SessionStore) -> Result<(), StoreError> {
        if self.is_complete() {
            return Ok(());
        }
        let mut found = Copies::new();
        let mut unread = 0;
        for meta in store.all_metas()? {
            let id = &meta.session_id;
            if let Err(err) = named_in(store, id, &meta.cwd, &mut found) {
                tracing::warn!(session_id = %id, "could not look for provider conversations: {err}");
                unread += 1;
            }
        }
        tracing::info!(copies = found.values().map(BTreeMap::len).sum::<usize>(), unread, "listed provider conversations");
        self.change(|book| {
            for (account, copies) in found {
                let known = book.copies.entry(account).or_default();
                for (id, copy) in copies {
                    known.entry(id).or_insert(copy);
                }
            }
            book.complete = true;
        })?;
        Ok(())
    }

    /// Everything a session has opened, now or before. Its own log counts, because an older list may
    /// not have it all.
    pub fn of_session(&self, store: &SessionStore, session_id: &str, cwd: &str) -> Copies {
        let mut all = Copies::new();
        let _ = named_in(store, session_id, cwd, &mut all);
        for (account, copies) in self.all().unwrap_or_default() {
            for (id, copy) in copies {
                if copy.session_id == session_id {
                    all.entry(account.clone()).or_default().insert(id, copy);
                } else if let Some(named) = all.get_mut(&account) {
                    // The log of a fork also names what the session it comes from has opened.
                    named.remove(&id);
                }
            }
        }
        all
    }

    /// Note what became of an attempt to delete these.
    fn settle(&self, account_id: &str, results: HashMap<String, Outcome>) {
        let result = self.change(|book| {
            let Some(account) = book.copies.get_mut(account_id) else { return };
            for (id, outcome) in results {
                match (outcome, account.get_mut(&id)) {
                    (Outcome::Gone, _) => {
                        account.remove(&id);
                    }
                    (Outcome::OnlyAttachments, Some(copy)) => {
                        copy.only_attachments = true;
                        copy.failed = None;
                    }
                    (Outcome::Failed, Some(copy)) => copy.failed = Some(now()),
                    (_, None) => {}
                }
            }
            book.copies.retain(|_, copies| !copies.is_empty());
        });
        if let Err(err) = result {
            tracing::warn!("could not update the list of provider conversations: {err}");
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Outcome {
    Gone,
    OnlyAttachments,
    Failed,
}

pub fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// The provider conversations that a session's log and metadata name.
fn named_in(store: &SessionStore, session_id: &str, cwd: &str, found: &mut Copies) -> Result<(), StoreError> {
    let mut add = |account: &str, native: &str, plugin: &str, since: i64| {
        let copy = ProviderCopy {
            plugin_id: plugin.to_owned(),
            session_id: session_id.to_owned(),
            cwd: cwd.to_owned(),
            since,
            ..Default::default()
        };
        found.entry(account.to_owned()).or_default().entry(native.to_owned()).or_insert(copy);
    };
    // Only the plain part: packing never drops these lines without the list being complete.
    if let Ok(file) = File::open(store.paths().session_log(session_id)) {
        for line in io::BufReader::new(file).split(b'\n') {
            let line = line?;
            if !String::from_utf8_lossy(&line).contains("\"nativeSessionId\"") {
                continue;
            }
            let Ok(event) = serde_json::from_slice::<Event>(&line) else { continue };
            let EventPayload::Meta { kind: MetaKind::SessionBound | MetaKind::Seeded, detail, .. } = &event.payload
            else {
                continue;
            };
            if let (Some(account), Some(plugin), Some(native)) =
                (&event.account_id, &event.plugin_id, detail["nativeSessionId"].as_str())
            {
                add(account, native, plugin, super::policy::millis(&event.at).unwrap_or(0));
            }
        }
    }
    for (account, binding) in store.load_meta(session_id)?.bindings {
        add(&account, &binding.native_session_id, &binding.plugin_id, now());
    }
    Ok(())
}

impl ProviderCopy {
    pub fn of(binding: &AccountBinding, session_id: &str, cwd: &str) -> Self {
        Self {
            plugin_id: binding.plugin_id.clone(),
            session_id: session_id.to_owned(),
            cwd: cwd.to_owned(),
            since: now(),
            ..Default::default()
        }
    }

    /// True if deleting it is worth a try.
    pub fn can_be_tried(&self, now: i64) -> bool {
        self.failed.is_none_or(|at| now - at >= ASK_AGAIN)
    }
}

/// What is needed to delete conversations at their providers.
#[derive(Clone)]
pub struct Remover {
    pub registry: Registry,
    pub plugins: PluginClientPool,
    pub book: CopyBook,
}

/// What [`Remover::remove`] has done.
#[derive(Debug, Default)]
pub struct Removed {
    /// The IDs that are still there.
    pub left: Vec<String>,
    /// How many had files, and the bytes that are free now.
    pub count: usize,
    pub bytes: u64,
}

impl Remover {
    pub fn files(&self, account_id: &str, plugin_id: &str) -> Option<AccountFiles> {
        let manifest = self.registry.get_plugin(plugin_id).ok().map(|p| p.manifest);
        AccountFiles::open(self.registry.account_dir(account_id), plugin_id, manifest.as_ref())
    }

    /// Delete these conversations of one account at its provider. With `attachments` also what they
    /// left next to them.
    pub async fn remove(
        &self,
        account_id: &str,
        copies: &BTreeMap<String, ProviderCopy>,
        attachments: bool,
    ) -> Removed {
        let Some(first) = copies.values().next() else {
            return Removed::default();
        };
        let ids: HashSet<String> = copies.keys().cloned().collect();
        if !self.registry.account_dir(account_id).exists() {
            // The account was deleted, and its folder with it.
            self.book.settle(account_id, ids.into_iter().map(|id| (id, Outcome::Gone)).collect());
            return Removed::default();
        }
        let files = self.files(account_id, &first.plugin_id).filter(AccountFiles::has_conversation_files);
        let find = |files: AccountFiles, ids: HashSet<String>| {
            quietly(move || {
                let mut chats = by_id(files.conversations());
                let mut more = by_id(files.attachments());
                chats.retain(|id, _| ids.contains(id));
                more.retain(|id, _| ids.contains(id));
                (chats, more)
            })
        };
        let before = match &files {
            Some(files) => Some(find(files.clone(), ids.clone()).await),
            None => None,
        };

        // The plugin first: it also knows about databases and lists.
        let told = self.ask_plugin(account_id, copies, files.is_some()).await;
        let (Some(files), Some(before)) = (files, before) else {
            let left: Vec<String> = ids.iter().filter(|id| !told.contains(*id)).cloned().collect();
            let outcome = |id: &String| if told.contains(id) { Outcome::Gone } else { Outcome::Failed };
            self.book.settle(account_id, ids.iter().map(|id| (id.clone(), outcome(id))).collect());
            return Removed { left, count: told.len(), bytes: 0 };
        };

        let after = find(files, ids.clone()).await;
        let (results, count, bytes) = quietly(move || {
            let (mut count, mut freed) = (0, 0);
            let mut results = HashMap::new();
            for id in ids {
                let there = |map: &HashMap<String, Vec<Found>>| map.get(&id).cloned().unwrap_or_default();
                let mut clear = |was: Vec<Found>, now: Vec<Found>| {
                    let failed: u64 = now.iter().map(|file| match layout::remove(&file.path) {
                        Ok(()) => 0,
                        Err(err) => {
                            tracing::warn!("could not delete {}: {err}", file.path.display());
                            1
                        }
                    }).sum();
                    if failed == 0 {
                        freed += was.iter().map(|file| file.bytes).sum::<u64>();
                    }
                    failed == 0
                };
                let outcome = if !clear(there(&before.0), there(&after.0)) {
                    Outcome::Failed
                } else if there(&after.1).is_empty() {
                    Outcome::Gone
                } else if !attachments {
                    Outcome::OnlyAttachments
                } else if clear(there(&before.1), there(&after.1)) {
                    Outcome::Gone
                } else {
                    Outcome::Failed
                };
                let was_there = !there(&before.0).is_empty() || (attachments && !there(&before.1).is_empty());
                count += usize::from(was_there && outcome != Outcome::Failed);
                results.insert(id, outcome);
            }
            (results, count, freed)
        })
        .await;
        let left = results.iter().filter(|(_, o)| **o == Outcome::Failed).map(|(id, _)| id.clone()).collect();
        self.book.settle(account_id, results);
        Removed { left, count, bytes }
    }

    /// Returns the IDs that the plugin has deleted.
    async fn ask_plugin(
        &self,
        account_id: &str,
        copies: &BTreeMap<String, ProviderCopy>,
        own_files: bool,
    ) -> HashSet<String> {
        let mut gone = HashSet::new();
        let ask: Vec<_> = copies.iter().filter(|(_, copy)| !copy.only_attachments).collect();
        let Some(plugin) = ask.first().and_then(|(_, copy)| self.registry.get_plugin(&copy.plugin_id).ok()) else {
            return gone;
        };
        let params = |chunk: &[(&String, &ProviderCopy)]| DiscardSessionParams {
            account_dir: self.registry.account_dir(account_id).display().to_string(),
            cwd: chunk[0].1.cwd.clone(),
            native_session_id: chunk[0].0.clone(),
            also: chunk[1..].iter().map(|(id, _)| (*id).clone()).collect(),
        };
        // Plugins delete as many as they can in ten seconds, older ones only the first.
        let (mut rest, mut in_vain) = (ask, 0);
        while !rest.is_empty() && in_vain < 3 {
            let chunk = &rest[..rest.len().min(AT_ONCE)];
            let first = chunk[0].0.clone();
            let time = Duration::from_secs(15) + Duration::from_millis(100) * chunk.len() as u32;
            let mut now = HashSet::new();
            match self.plugins.discard_session(&plugin, &params(chunk), time).await {
                Ok(done) => {
                    if done.discarded {
                        now.insert(first.clone());
                    }
                    if done.all.is_none() && own_files {
                        // Omni deletes the files of the others itself.
                        return now;
                    }
                    now.extend(done.all.into_iter().flatten().filter(|id| copies.contains_key(id)));
                }
                Err(err) => {
                    tracing::debug!(plugin = %plugin.manifest.id, "could not delete conversations: {err}");
                }
            }
            in_vain = if now.is_empty() { in_vain + 1 } else { 0 };
            rest.retain(|(id, _)| **id != first && !now.contains(*id));
            gone.extend(now);
        }
        gone
    }
}
