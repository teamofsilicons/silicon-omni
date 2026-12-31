//! The clean-up: a round every hour while the daemon runs, or one when somebody asks for it.
//!
//! A round first lists what Omni has opened with providers, then lets go of what is idle, deletes
//! what no session uses, shrinks sessions, and limits logs. A backlog, such as the first round after
//! an update, is worked off in one go. Everything that takes the disk's time gives way to turns.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use omni_protocol::{AccountBinding, SessionMeta, SessionStorage, StorageLevel};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::copies::{Copies, ProviderCopy, Remover, now};
use super::layout::{Found, by_id, size_of};
use super::policy::{PROFILES, Policy, StorageConfig, millis, profile, show_size};
use super::shrink::Rules;
use super::{logs, packed, quietly};
use crate::conductor::idle_bindings;
use crate::engine::{OmniEngine, PowerState};
use crate::paths::{OmniPaths, atomic_write_private};
use crate::store::now_iso;
use crate::turn_file::is_running;

const FIRST_ROUND: Duration = Duration::from_secs(30);
const EVERY: Duration = Duration::from_secs(3600);
const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;
/// How much sooner things may be cut to stay within `max_total`. A day becomes 22 minutes.
const MOST_HURRY: i64 = 64;

/// `storage-state.json`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StorageState {
    /// When Omni first cleaned up here, in milliseconds since 1970. What is older is the past that
    /// `apply_to_past` is about.
    pub first_run: Option<i64>,
    pub freed_so_far: u64,
    pub last_check: String,
    /// The last round that anything was done in.
    pub last_round: Option<Round>,
    pub last_blob_check: i64,
}

impl StorageState {
    fn path(paths: &OmniPaths) -> PathBuf {
        paths.root.join("storage-state.json")
    }

    pub fn load(paths: &OmniPaths) -> Self {
        fs::read(Self::path(paths)).ok().and_then(|raw| serde_json::from_slice(&raw).ok()).unwrap_or_default()
    }

    fn save(&self, paths: &OmniPaths) {
        if let Ok(bytes) = serde_json::to_vec_pretty(self)
            && let Err(err) = atomic_write_private(&Self::path(paths), &bytes)
        {
            tracing::warn!("could not save the state of the clean-up: {err}");
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Freed {
    pub count: usize,
    pub bytes: u64,
}

impl Freed {
    fn add(&mut self, count: usize, bytes: u64) {
        self.count += count;
        self.bytes += bytes;
    }
}

/// What one round has done, or would do.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Round {
    pub at: String,
    pub dry_run: bool,
    pub profile: String,
    pub duration_ms: u64,
    /// Sessions that got smaller.
    pub sessions: Freed,
    /// Sessions whose time was over.
    pub deleted_sessions: Freed,
    pub pictures: Freed,
    /// Conversations deleted at providers.
    pub provider_copies: Freed,
    pub logs: Freed,
    pub freed_bytes: u64,
    pub problems: Vec<String>,
}

/// What to do in a round.
#[derive(Debug, Clone, Copy, Default)]
pub struct CleanOptions {
    pub dry_run: bool,
    /// Everything that is due now, not only what is worth a rewrite.
    pub exact: bool,
    /// Also cut what is older than Omni's clean-up, whatever `apply_to_past` says.
    pub past: bool,
}

/// Kept between rounds, so that a session nothing happens to is not read again.
#[derive(Debug, Default)]
pub struct Memory {
    next: HashMap<String, (String, i64)>,
}

/// Every session at one moment.
#[derive(Default)]
struct Sessions {
    metas: BTreeMap<String, SessionMeta>,
    busy: HashSet<String>,
    /// The account and the provider's ID of every conversation in use.
    bound: HashSet<(String, String)>,
}

impl OmniEngine {
    /// Clean up now and then until the engine is gone. Only the daemon does this.
    pub fn start_cleaning(self: &Arc<Self>) {
        let weak = Arc::downgrade(self);
        tokio::spawn(async move {
            tokio::time::sleep(FIRST_ROUND).await;
            let mut last: Option<Instant> = None;
            loop {
                let Some(engine) = weak.upgrade() else { return };
                if last.is_none_or(|at| at.elapsed() >= EVERY) {
                    last = Some(Instant::now());
                    engine.clean_storage(CleanOptions::default()).await;
                } else {
                    engine.drop_idle_copies_soon().await;
                }
                drop(engine);
                tokio::time::sleep(Duration::from_secs(60)).await;
            }
        });
    }

    fn storage_policy(&self) -> (Policy, Option<String>) {
        let (policy, problem) = Policy::now(&self.paths);
        self.store.reads.set(policy.count_reads);
        (policy, problem)
    }

    /// One round. Rounds never overlap.
    pub async fn clean_storage(&self, options: CleanOptions) -> Round {
        let mut memory = self.storage_memory.lock().await;
        let started = Instant::now();
        let (mut policy, problem) = self.storage_policy();
        policy.apply_to_past |= options.past;
        let mut round = Round {
            at: now_iso(),
            dry_run: options.dry_run,
            profile: policy.profile.into(),
            problems: problem.into_iter().collect(),
            ..Default::default()
        };
        let mut state = StorageState::load(&self.paths);
        let first_run = *state.first_run.get_or_insert_with(now);
        if !options.dry_run {
            state.save(&self.paths);
        }

        // Before anything is cut, because the lines that name them may go.
        let store = self.store.clone();
        if let Err(err) = quietly(move || store.copies.complete(&store)).await {
            round.problems.push(format!("could not list the providers' conversations: {err}"));
            return round;
        }

        let mut pictures = HashSet::new();
        self.clean_sessions(&policy, first_run, options, &mut memory, &mut round, &mut pictures).await;
        self.limit_logs(&policy, options, &mut round).await;
        if let Some(max) = policy.max_total {
            while !options.dry_run && self.total_size().await > max {
                if policy.hurry >= MOST_HURRY {
                    round.problems.push(format!(
                        "everything is as small as `{}` allows and still over max_total ({})",
                        policy.profile,
                        show_size(max)
                    ));
                    break;
                }
                policy.hurry *= 2;
                let options = CleanOptions { exact: true, ..options };
                self.clean_sessions(&policy, first_run, options, &mut memory, &mut round, &mut pictures).await;
            }
        }

        // Pictures of sessions that were cut, and once a day all that nobody names any more.
        let store = self.store.clone();
        let check_all = now() - state.last_blob_check >= DAY;
        if options.dry_run {
            for id in &pictures {
                round.pictures.add(1, size_of(&self.paths.blob_path(id)));
            }
        } else {
            let freed = quietly(move || {
                if check_all {
                    let yesterday = SystemTime::now() - Duration::from_secs(86_400);
                    pictures.extend(store.old_blobs(yesterday));
                    remove_unfinished(store.paths(), yesterday);
                }
                let count = pictures.len();
                (count, store.prune_blobs(pictures))
            })
            .await;
            if freed.1 > 0 {
                round.pictures.add(freed.0, freed.1);
            }
            if check_all {
                state.last_blob_check = now();
            }
            self.store.reads.save(&self.paths);
        }

        // Plugins that were only started for this do not have to stay.
        if self.power_state() == PowerState::Sleeping {
            self.plugins.shutdown_all().await;
        }
        round.duration_ms = started.elapsed().as_millis() as u64;
        round.freed_bytes = [&round.sessions, &round.deleted_sessions, &round.pictures, &round.provider_copies, &round.logs]
            .iter()
            .map(|part| part.bytes)
            .sum();
        for problem in &round.problems {
            tracing::warn!("storage: {problem}");
        }
        if options.dry_run {
            return round;
        }
        // Once everything is small, a round frees a few KB. That is not news.
        if round.freed_bytes >= 1_000_000 {
            tracing::info!(
                freed = %show_size(round.freed_bytes),
                sessions = round.sessions.count,
                provider_copies = round.provider_copies.count,
                ms = round.duration_ms,
                "cleaned up"
            );
        }
        state.last_check = round.at.clone();
        if round.freed_bytes > 0 || !round.problems.is_empty() {
            state.freed_so_far += round.freed_bytes;
            state.last_round = Some(round.clone());
        }
        state.save(&self.paths);
        if round.sessions.count + round.deleted_sessions.count > 0 {
            self.notify_state("sessions");
        }
        round
    }

    fn remover(&self) -> Remover {
        Remover {
            registry: self.registry.clone(),
            plugins: self.plugins.clone(),
            book: self.store.copies.clone(),
        }
    }

    async fn all_sessions(&self) -> Result<Sessions, String> {
        let mut open = Vec::new();
        for conductor in self.open_sessions().await {
            open.push((conductor.meta_snapshot().await, conductor.is_busy().await));
        }
        let store = self.store.clone();
        quietly(move || {
            let mut sessions = Sessions::default();
            let mut bind = |meta: &SessionMeta| {
                for binding in meta.bindings.values() {
                    sessions.bound.insert((binding.account_id.clone(), binding.native_session_id.clone()));
                }
            };
            for meta in store.all_metas()? {
                bind(&meta);
                if is_running(&store.paths().turns_dir(), &meta.session_id) {
                    sessions.busy.insert(meta.session_id.clone());
                }
                sessions.metas.insert(meta.session_id.clone(), meta);
            }
            for (meta, busy) in open {
                bind(&meta);
                let id = meta.session_id.clone();
                // An open session knows more than its file does, unless another process has gone on
                // with it.
                let ahead = store.is_ahead(&id, meta.next_seq).unwrap_or(true);
                if busy || ahead {
                    sessions.busy.insert(id.clone());
                }
                if !ahead || !sessions.metas.contains_key(&id) {
                    sessions.metas.insert(id, meta);
                }
            }
            Ok::<_, crate::store::StoreError>(sessions)
        })
        .await
        .map_err(|e| e.to_string())
    }

    /// One session as it is right now, or `None` if nothing may be done with it. A round takes a
    /// while, and somebody may have pinned it, archived it or gone on with it since the round began.
    async fn idle_session(&self, id: &str) -> Option<SessionMeta> {
        let mut open = None;
        if let Some(conductor) = self.conductor_of(id).await {
            open = Some(conductor.meta_snapshot().await);
            if conductor.is_busy().await {
                return None;
            }
        }
        let (store, id) = (self.store.clone(), id.to_owned());
        quietly(move || {
            if is_running(&store.paths().turns_dir(), &id) {
                return None;
            }
            match open {
                Some(meta) if store.is_ahead(&id, meta.next_seq).unwrap_or(true) => None,
                Some(meta) => Some(meta),
                None => store.load_meta(&id).ok(),
            }
        })
        .await
    }

    async fn clean_sessions(
        &self,
        policy: &Policy,
        first_run: i64,
        options: CleanOptions,
        memory: &mut Memory,
        round: &mut Round,
        pictures: &mut HashSet<String>,
    ) {
        let mut sessions = match self.all_sessions().await {
            Ok(sessions) => sessions,
            Err(err) => return round.problems.push(format!("could not list the sessions: {err}")),
        };
        self.drop_idle(policy, options, &mut sessions).await;
        if !options.dry_run {
            sessions = match self.all_sessions().await {
                Ok(sessions) => sessions,
                Err(err) => return round.problems.push(format!("could not list the sessions: {err}")),
            };
        }
        self.delete_unused_copies(policy, options, &sessions, round).await;

        let kept_by = move |policy: &Policy| (!policy.apply_to_past).then_some(first_run);
        let mut over = Copies::new();
        for (id, meta) in &sessions.metas {
            if sessions.busy.contains(id) {
                continue;
            }
            let state = state_of(&self.paths, meta, policy, kept_by(policy));
            let known = memory.next.get(id).filter(|(at, _)| *at == state).map(|(_, next)| *next);
            if !options.exact && known.is_some_and(|next| next > now()) {
                continue;
            }
            let fresh = if options.dry_run { Some(meta.clone()) } else { self.idle_session(id).await };
            let Some(meta) = fresh else { continue };
            let (store, own) = (self.store.clone(), policy_now(&self.paths, policy, options));
            let (result, state, meta) = quietly(move || {
                let keep_before = kept_by(&own);
                let rules = Rules {
                    policy: &own,
                    now: now(),
                    keep_before,
                    exact: options.exact,
                    dry_run: options.dry_run,
                    still: &|| policy_now(store.paths(), &own, options) == own,
                };
                let result = store.shrink(&meta, &rules);
                (result, state_of(store.paths(), &meta, &own, keep_before), meta)
            })
            .await;
            let shrunk = match result {
                Ok(shrunk) => shrunk,
                Err(err) => {
                    round.problems.push(format!("session `{id}` was left as it is: {err}"));
                    memory.next.insert(id.clone(), (state, now() + DAY));
                    continue;
                }
            };
            pictures.extend(shrunk.blobs);
            if shrunk.gone {
                if options.dry_run {
                    round.deleted_sessions.add(1, shrunk.before);
                    continue;
                }
                // Only if nobody has said or changed anything since.
                let same = |now: SessionMeta| now.next_seq == meta.next_seq && now.storage == meta.storage;
                if !self.idle_session(id).await.is_some_and(same) {
                    continue;
                }
                round.deleted_sessions.add(1, shrunk.before);
                match self.delete_history(id).await {
                    Ok(copies) => {
                        self.let_go_of(&copies).await;
                        for (account, copies) in copies {
                            over.entry(account).or_default().extend(copies);
                        }
                    }
                    Err(err) => round.problems.push(format!("could not delete session `{id}`: {err}")),
                }
                continue;
            }
            if shrunk.after < shrunk.before {
                round.sessions.add(1, shrunk.before - shrunk.after);
            }
            if !options.dry_run && !options.exact {
                memory.next.insert(id.clone(), (state, shrunk.next));
            }
        }
        // Those a provider still has are tried again by a later round.
        self.delete_copies(over).await;
        memory.next.retain(|id, _| sessions.metas.contains_key(id));
    }

    /// Let go of provider conversations that were not used for as long as the settings say.
    async fn drop_idle(&self, policy: &Policy, options: CleanOptions, sessions: &mut Sessions) {
        for (id, meta) in &mut sessions.metas {
            let idle_since = |policy: &Policy, meta: &SessionMeta| {
                let keep = policy.for_session(meta.storage.as_ref()).copies_for(meta.storage.as_ref())?;
                let before = now() - keep;
                (!idle_bindings(meta, before, |_| false).is_empty()).then_some(before)
            };
            let Some(before) = idle_since(policy, meta).filter(|_| !sessions.busy.contains(id)) else {
                continue;
            };
            let dropped = if options.dry_run {
                idle_bindings(meta, before, |_| false)
            } else {
                let Some(meta) = self.idle_session(id).await else { continue };
                let Some(before) = idle_since(&policy_now(&self.paths, policy, options), &meta) else { continue };
                match self.drop_idle_bindings(id, before).await {
                    Ok(dropped) => dropped,
                    Err(err) => {
                        tracing::warn!(session_id = %id, "could not let go of a provider's conversation: {err}");
                        continue;
                    }
                }
            };
            for binding in &dropped {
                meta.bindings.remove(&binding.account_id);
                sessions.bound.remove(&(binding.account_id.clone(), binding.native_session_id.clone()));
            }
            if !options.dry_run {
                self.write_off(meta, &dropped).await;
            }
        }
    }

    async fn write_off(&self, meta: &SessionMeta, dropped: &[AccountBinding]) {
        let book = self.store.copies.clone();
        let list: Vec<_> = dropped
            .iter()
            .map(|binding| {
                let used = millis(&binding.updated_at).unwrap_or_else(now);
                (binding.clone(), ProviderCopy::of(binding, &meta.session_id, &meta.cwd), used)
            })
            .collect();
        quietly(move || {
            for (binding, copy, used) in list {
                book.let_go(&binding.account_id, &binding.native_session_id, copy, used);
            }
        })
        .await;
    }

    /// Between rounds: with a setting such as `keep = "0"`, a conversation goes as soon as the
    /// provider's process has ended.
    async fn drop_idle_copies_soon(&self) {
        let (policy, _) = self.storage_policy();
        for conductor in self.open_sessions().await {
            let meta = conductor.meta_snapshot().await;
            let Some(keep) = policy.for_session(meta.storage.as_ref()).copies_for(meta.storage.as_ref()) else {
                continue;
            };
            if keep >= HOUR || meta.bindings.is_empty() {
                continue;
            }
            let dropped = conductor.drop_idle_copies(now() - keep).await.unwrap_or_default();
            if !dropped.is_empty() {
                self.write_off(&meta, &dropped).await;
                self.delete_now(&meta, &dropped).await;
            }
        }
    }

    /// Delete these at their providers without waiting for the next round.
    async fn delete_now(&self, meta: &SessionMeta, dropped: &[AccountBinding]) -> u64 {
        let mut freed = 0;
        for binding in dropped {
            let copy = ProviderCopy::of(binding, &meta.session_id, &meta.cwd);
            let one = [(binding.native_session_id.clone(), copy)].into();
            freed += self.remover().remove(&binding.account_id, &one, true).await.bytes;
        }
        freed
    }

    /// Delete every provider conversation that no session uses.
    async fn delete_unused_copies(
        &self,
        policy: &Policy,
        options: CleanOptions,
        sessions: &Sessions,
        round: &mut Round,
    ) {
        let is_bound = |account: &str, id: &str| sessions.bound.contains(&(account.to_owned(), id.to_owned()));
        let known = match self.store.copies.all() {
            Ok(known) => known,
            Err(err) => return round.problems.push(format!("could not read the list of provider conversations: {err}")),
        };
        let remover = self.remover();
        let (mut left, mut plugins) = (0, BTreeSet::new());
        // Those whose session has gone or has not used them for long go with everything they left.
        // Of the others, what the history may still point to stays for now.
        let (mut whole, mut chats) = (Copies::new(), Copies::new());
        for (account, copies) in &known {
            for (id, copy) in copies {
                let meta = sessions.metas.get(&copy.session_id);
                let in_use = is_bound(account, id)
                    // Just opened, and its session is not saved yet.
                    || (copy.let_go.is_none() && now() - copy.since < HOUR)
                    // This version cannot read the session, so it cannot tell.
                    || (meta.is_none() && self.paths.session_meta(&copy.session_id).exists());
                if in_use || !(options.dry_run || copy.can_be_tried(now())) {
                    continue;
                }
                let keep = match meta {
                    None => Some(0),
                    Some(meta) => policy.for_session(meta.storage.as_ref()).copies_for(meta.storage.as_ref()),
                };
                let is_over = keep.is_some_and(|keep| copy.let_go.unwrap_or(copy.since) + keep <= now());
                let list = if is_over {
                    &mut whole
                } else if copy.only_attachments {
                    continue;
                } else {
                    &mut chats
                };
                list.entry(account.clone()).or_default().insert(id.clone(), copy.clone());
            }
        }
        // Files in an account's folder that no session has ever named, such as those of a
        // provider's own helpers. Only Omni uses these folders.
        if let Some(keep) = policy.copies_for(None) {
            let since = SystemTime::now() - Duration::from_millis(keep.max(7 * DAY) as u64);
            let mut unnamed = Copies::new();
            for account in self.registry.list_accounts().unwrap_or_default() {
                let Some(files) = remover.files(&account.id, &account.plugin_id) else { continue };
                for (id, files) in by_id(quietly(move || files.conversations()).await) {
                    let named = known.get(&account.id).is_some_and(|copies| copies.contains_key(&id))
                        || is_bound(&account.id, &id);
                    if !named && files.iter().all(|file| file.changed < since) {
                        let copy = ProviderCopy { plugin_id: account.plugin_id.clone(), ..Default::default() };
                        unnamed.entry(account.id.clone()).or_default().insert(id, copy);
                    }
                }
            }
            let paths = self.paths.clone();
            match quietly(move || without_foreign(&paths, unnamed)).await {
                Ok(unnamed) => {
                    for (account, copies) in unnamed {
                        whole.entry(account).or_default().extend(copies);
                    }
                }
                Err(err) => tracing::warn!("left conversations that no session names: {err}"),
            }
        }

        for (list, attachments) in [(whole, true), (chats, false)] {
            for (account, copies) in list {
                if options.dry_run {
                    let plugin_id = copies.values().next().map(|c| c.plugin_id.clone()).unwrap_or_default();
                    if let Some(files) = remover.files(&account, &plugin_id) {
                        let (count, bytes) = quietly(move || {
                            let mut found = files.conversations();
                            if attachments {
                                found.extend(files.attachments());
                            }
                            found.retain(|file| file.id.as_ref().is_some_and(|id| copies.contains_key(id)));
                            (by_id(found.clone()).len(), sum(&found))
                        })
                        .await;
                        round.provider_copies.add(count, bytes);
                    }
                    continue;
                }
                let removed = remover.remove(&account, &copies, attachments).await;
                round.provider_copies.add(removed.count, removed.bytes);
                left += removed.left.len();
                plugins.extend(removed.left.iter().filter_map(|id| Some(copies.get(id)?.plugin_id.clone())));
            }
        }
        if left > 0 {
            round.problems.push(format!(
                "{left} old conversations could not be deleted. Omni tries again tomorrow. Newer versions of these plugins may help: {}",
                plugins.iter().map(|id| format!("`omni add {id}`")).collect::<Vec<_>>().join(", ")
            ));
        }
    }

    async fn limit_logs(&self, policy: &Policy, options: CleanOptions, round: &mut Round) {
        let age = Duration::from_millis(policy.logs_age as u64);
        let (max, since) = (policy.logs_bytes, now().saturating_sub(policy.logs_age));
        let remover = self.remover();
        let accounts: Vec<_> = self
            .registry
            .list_accounts()
            .unwrap_or_default()
            .into_iter()
            .filter_map(|account| remover.files(&account.id, &account.plugin_id))
            .collect();
        let (traces, dir) = (self.traces.clone(), self.paths.logs_dir());
        let freed = quietly(move || {
            let mut freed = 0;
            let mut found = Vec::new();
            let mut leftovers = Vec::new();
            for files in &accounts {
                found.extend(files.logs());
                leftovers.extend(files.leftovers());
                for file in files.databases().iter().filter(|_| !options.dry_run) {
                    match logs::tidy_database(&file.path, since) {
                        Ok(bytes) => freed += bytes,
                        Err(err) => tracing::debug!("left {} alone: {err}", file.path.display()),
                    }
                }
            }
            let time = SystemTime::now();
            // Four tenths for the providers, half for the request history, the rest for Omni's log.
            freed += logs::limit_files(found, time, age, max / 10 * 4, options.dry_run);
            let a_day = Duration::from_secs(86_400);
            freed += logs::limit_files(leftovers, time, age.max(a_day), u64::MAX, options.dry_run);
            if !options.dry_run {
                freed += traces.limit(chrono::Duration::milliseconds(age.as_millis() as i64), max / 2);
                for file in fs::read_dir(dir).into_iter().flatten().flatten() {
                    if file.path().is_file() {
                        freed += logs::keep_end(&file.path(), max / 20, since).unwrap_or(0);
                    }
                }
            }
            freed
        })
        .await;
        if freed > 0 {
            round.logs.add(1, freed);
        }
    }

    /// Bytes of everything that `max_total` is about.
    async fn total_size(&self) -> u64 {
        let usage = self.storage_usage().await;
        ["sessions", "pictures", "providerCopies", "logs"]
            .iter()
            .map(|part| usage[*part]["bytes"].as_u64().unwrap_or(0))
            .sum()
    }

    /// How much each kind of data takes.
    pub async fn storage_usage(&self) -> Value {
        let remover = self.remover();
        let accounts: Vec<_> = self
            .registry
            .list_accounts()
            .unwrap_or_default()
            .into_iter()
            .map(|account| {
                let files = remover.files(&account.id, &account.plugin_id);
                (self.registry.account_dir(&account.id), account.id, files)
            })
            .collect();
        let bound = self.all_sessions().await.map(|sessions| sessions.bound).unwrap_or_default();
        let paths = self.paths.clone();
        quietly(move || {
            let (mut copies, mut used, mut logs, mut other) = (Freed::default(), Freed::default(), 0, 0);
            for (dir, account, files) in accounts {
                let mut known = 0;
                if let Some(files) = files {
                    let mut all = files.conversations();
                    all.extend(files.attachments());
                    let ids = by_id(all.clone());
                    // By its name alone, an attachment can be something else.
                    let real: HashSet<_> = files.conversations().into_iter().filter_map(|f| f.id).collect();
                    for (id, found) in ids.iter().filter(|(id, _)| real.contains(*id)) {
                        copies.add(1, sum(found));
                        if bound.contains(&(account.clone(), id.clone())) {
                            used.add(1, sum(found));
                        }
                        known += sum(found);
                    }
                    let run = [files.logs(), files.leftovers(), files.databases()].concat();
                    logs += sum(&run);
                    known += sum(&run);
                }
                other += size_of(&dir).saturating_sub(known);
            }
            for own in ["traces.db", "traces.db-wal", "traces.db-shm", "logs"] {
                logs += size_of(&paths.root.join(own));
            }
            let (mut sessions, mut packed, mut old) = (Freed::default(), 0, Freed::default());
            for entry in fs::read_dir(paths.sessions_dir()).into_iter().flatten().flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                let bytes = entry.metadata().map_or(0, |md| md.len());
                let is_current = is_current(&paths.session_meta(session_of(&name)));
                let count = usize::from(name.ends_with(".meta.json"));
                if is_current { sessions.add(count, bytes) } else { old.add(count, bytes) }
                packed += if name.ends_with(".zst") { bytes } else { 0 };
            }
            let programs = size_of(&paths.plugins_dir()) + size_of(&paths.bin_dir());
            let total = size_of(&paths.root);
            json!({
                "sessions": { "count": sessions.count, "bytes": sessions.bytes, "packedBytes": packed },
                "pictures": { "bytes": size_of(&paths.blobs_dir()) },
                "providerCopies": {
                    "count": copies.count, "bytes": copies.bytes,
                    "inUseCount": used.count, "inUseBytes": used.bytes,
                },
                "logs": { "bytes": logs },
                "providerSettings": { "bytes": other },
                "programs": { "bytes": programs },
                "olderVersions": { "count": old.count, "bytes": old.bytes },
                "total": { "bytes": total },
            })
        })
        .await
    }

    /// Everything about storage: the settings, the choices, what is used and what was done.
    pub async fn storage_report(&self) -> Value {
        let (policy, problem) = self.storage_policy();
        let config = StorageConfig::load(&self.paths).unwrap_or_default();
        let state = StorageState::load(&self.paths);
        json!({
            "profile": policy.profile,
            "config": config,
            "configPath": StorageConfig::path(&self.paths),
            "problem": problem,
            "profiles": PROFILES.iter().map(|p| p.describe()).collect::<Vec<_>>(),
            "usage": self.storage_usage().await,
            "freedSoFar": state.freed_so_far,
            "lastCheck": state.last_check,
            "lastRound": state.last_round,
        })
    }

    /// Mark a session as archived. Its provider copies go and its history is packed right away.
    /// After that its profile's `archived` ages count from now. With `level` it shrinks to at least
    /// that at once.
    pub async fn archive_session(&self, id: &str, level: Option<StorageLevel>) -> Result<Value, String> {
        let conductor = self.load_session(id).await?;
        if conductor.is_busy().await || is_running(&self.paths.turns_dir(), id) {
            return Err(format!("cannot archive session `{id}` while a turn is running"));
        }
        let meta = conductor
            .set_storage(|storage| {
                let mut storage = storage.unwrap_or_default();
                storage.archived_at.get_or_insert_with(now_iso);
                storage.archive_level = level.or(storage.archive_level);
                Some(storage)
            })
            .await?;
        if meta.storage.as_ref().is_some_and(|s| s.pin) {
            self.notify_state("sessions");
            return Ok(json!({ "ok": true, "sessionId": id, "storage": meta.storage, "freedBytes": 0 }));
        }
        let store = self.store.clone();
        quietly(move || store.copies.complete(&store)).await.map_err(|e| e.to_string())?;
        for account in meta.bindings.keys() {
            conductor.evict_warm_harness(account).await;
        }
        let dropped = conductor.drop_idle_copies(i64::MAX).await?;
        self.write_off(&meta, &dropped).await;
        let mut freed = self.delete_now(&meta, &dropped).await;

        let (policy, _) = self.storage_policy();
        let first_run = StorageState::load(&self.paths).first_run;
        let (store, meta) = (self.store.clone(), conductor.meta_snapshot().await);
        let (shrunk, storage) = quietly(move || {
            let rules = Rules {
                policy: &policy,
                now: now(),
                keep_before: first_run.filter(|_| !policy.apply_to_past),
                exact: true,
                dry_run: false,
                still: &|| true,
            };
            let shrunk = store.shrink(&meta, &rules)?;
            store.prune_blobs(shrunk.blobs.clone());
            Ok::<_, crate::store::StoreError>((shrunk, meta.storage))
        })
        .await
        .map_err(|e| e.to_string())?;
        freed += shrunk.before - shrunk.after.min(shrunk.before);
        if shrunk.gone {
            self.delete_session(id, true).await?;
        }
        self.notify_state("sessions");
        Ok(json!({
            "ok": true, "sessionId": id, "storage": storage, "freedBytes": freed, "deleted": shrunk.gone,
        }))
    }

    /// Take a session out of the archive. What was cut stays cut.
    pub async fn unarchive_session(&self, id: &str) -> Result<SessionMeta, String> {
        self.change_storage(id, |storage| {
            storage.archived_at = None;
            storage.archive_level = None;
        })
        .await
    }

    pub async fn change_storage(
        &self,
        id: &str,
        change: impl FnOnce(&mut SessionStorage),
    ) -> Result<SessionMeta, String> {
        let meta = self
            .load_session(id)
            .await?
            .set_storage(|storage| {
                let mut storage = storage.unwrap_or_default();
                change(&mut storage);
                Some(storage)
            })
            .await?;
        self.notify_state("sessions");
        Ok(meta)
    }

    /// Write packed sessions as plain files again, all or one, so that an older Omni can read them.
    /// Returns how many there were.
    pub async fn unpack_sessions(&self, id: Option<&str>) -> Result<usize, String> {
        // No round may pack them again meanwhile.
        let _round = self.storage_memory.lock().await;
        let ids = match id {
            Some(id) => {
                let meta = self.store.load_meta(id).map_err(|e| e.to_string())?;
                vec![meta.session_id]
            }
            None => self.all_sessions().await?.metas.into_keys().collect(),
        };
        let store = self.store.clone();
        quietly(move || {
            let mut count = 0;
            for id in ids {
                count += usize::from(store.unpack(&id).map_err(|e| format!("session `{id}`: {e}"))?);
            }
            Ok(count)
        })
        .await
    }

    /// Every provider conversation of a session, for deleting it everywhere. Never one that another
    /// session uses: the log of a fork also names those of the session it comes from.
    pub(crate) async fn copies_of(&self, id: &str) -> Result<Copies, String> {
        let sessions = self.all_sessions().await?;
        let cwd = sessions.metas.get(id).map(|meta| meta.cwd.clone()).unwrap_or_default();
        let (store, of) = (self.store.clone(), id.to_owned());
        let mut copies = quietly(move || store.copies.of_session(&store, &of, &cwd)).await;
        for (_, other) in sessions.metas.iter().filter(|(other, _)| *other != id) {
            for binding in other.bindings.values() {
                if let Some(account) = copies.get_mut(&binding.account_id) {
                    account.remove(&binding.native_session_id);
                }
            }
        }
        Ok(copies)
    }

    /// Write down that no session uses these any more.
    pub(crate) async fn let_go_of(&self, copies: &Copies) {
        let (book, copies) = (self.store.copies.clone(), copies.clone());
        quietly(move || {
            for (account, copies) in copies {
                for (id, copy) in copies {
                    book.let_go(&account, &id, copy, now());
                }
            }
        })
        .await;
    }

    /// Delete these at their providers. Returns what could not be deleted.
    pub(crate) async fn delete_copies(&self, copies: Copies) -> Vec<Value> {
        let mut left = Vec::new();
        for (account, copies) in copies {
            for id in self.remover().remove(&account, &copies, true).await.left {
                left.push(json!({
                    "accountId": account,
                    "pluginId": copies.get(&id).map(|copy| &copy.plugin_id),
                    "nativeSessionId": id,
                }));
            }
        }
        left
    }

    /// Save new settings and return the report. `None` keeps a value.
    pub async fn set_storage_config(&self, new: &Value) -> Result<Value, String> {
        let config: StorageConfig =
            serde_json::from_value(new.clone()).map_err(|e| format!("invalid storage settings: {e}"))?;
        if let Some(name) = &config.profile {
            profile(name)?;
        }
        config.save(&self.paths)?;
        Ok(self.storage_report().await)
    }
}

fn sum(files: &[Found]) -> u64 {
    files.iter().map(|file| file.bytes).sum()
}

/// True for the metadata of a session that this version can open. 0.x had another format.
fn is_current(meta: &Path) -> bool {
    fs::read(meta).is_ok_and(|raw| serde_json::from_slice::<SessionMeta>(&raw).is_ok())
}

/// The settings as they are now, for a round that began with `used`.
fn policy_now(paths: &OmniPaths, used: &Policy, options: CleanOptions) -> Policy {
    let (mut policy, _) = Policy::now(paths);
    policy.apply_to_past |= options.past;
    policy.hurry = used.hurry;
    policy
}

/// Leave out every conversation whose ID is anywhere in the files of a session that this version
/// cannot open. An error if such a file cannot be read.
fn without_foreign(paths: &OmniPaths, mut copies: Copies) -> std::io::Result<Copies> {
    let mut current = HashMap::new();
    for entry in fs::read_dir(paths.sessions_dir()).into_iter().flatten() {
        if copies.values().all(BTreeMap::is_empty) {
            break;
        }
        let path = entry?.path();
        let name = path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let id = session_of(&name).to_owned();
        if !path.is_file() || *current.entry(id.clone()).or_insert_with(|| is_current(&paths.session_meta(&id))) {
            continue;
        }
        if name.ends_with(".zst") {
            return Err(std::io::Error::other(format!("session `{id}` cannot be read")));
        }
        for line in BufReader::new(fs::File::open(&path)?).split(b'\n') {
            let line = line?;
            let line = String::from_utf8_lossy(&line);
            copies.values_mut().for_each(|ids| ids.retain(|id, _| !line.contains(id.as_str())));
        }
    }
    copies.retain(|_, ids| !ids.is_empty());
    Ok(copies)
}

/// The ID of the session that a file in the sessions folder belongs to.
fn session_of(name: &str) -> &str {
    name.split_once(".jsonl").or(name.split_once(".meta.json")).map_or(name, |(id, _)| id)
}

/// Changes when anything about a session changes that decides how much of it stays.
fn state_of(paths: &OmniPaths, meta: &SessionMeta, policy: &Policy, keep_before: Option<i64>) -> String {
    let file = |path: PathBuf| fs::metadata(path).map(|md| (md.len(), md.modified().ok())).ok();
    let seen: Vec<_> = meta.bindings.values().map(|b| b.synced_seq).min().into_iter().collect();
    format!(
        "{:?} {:?} {:?} {:?} {seen:?} {keep_before:?}",
        file(paths.session_log(&meta.session_id)),
        file(paths.session_packed(&meta.session_id)),
        meta.storage,
        policy,
    )
}

/// Files that were being written when Omni stopped, and the packed part of sessions that an older
/// version has deleted.
fn remove_unfinished(paths: &OmniPaths, before: SystemTime) {
    let entries: Vec<_> = fs::read_dir(paths.sessions_dir())
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| (entry.file_name().to_string_lossy().into_owned(), entry))
        .collect();
    // Renaming a session from `a` to `A` can have stopped halfway.
    let alive: HashSet<String> = entries
        .iter()
        .filter(|(name, _)| !name.ends_with(".zst"))
        .map(|(name, _)| session_of(name).to_lowercase())
        .collect();
    for (name, entry) in &entries {
        let unfinished = name.starts_with(packed::TMP_PREFIX)
            || name.rsplit_once(".tmp.").is_some_and(|(_, id)| id.len() == 32);
        let alone = name.ends_with(".jsonl.zst") && !alive.contains(&session_of(name).to_lowercase());
        let is_old = entry.metadata().and_then(|md| md.modified()).is_ok_and(|time| time < before);
        if (unfinished || alone) && is_old {
            let _ = fs::remove_file(entry.path());
        }
    }
}
