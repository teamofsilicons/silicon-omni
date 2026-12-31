//! Crash-safe canonical session store (`events.jsonl` + atomic `meta.json` + content-addressed blobs).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, BufReader, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::SystemTime;

use base64::Engine;
use chrono::Utc;
use omni_protocol::{
    Block, DeliveryMode, Event, EventPayload, McpServerConfig, ModelTarget, PermissionMode,
    RouteOptions, SessionMeta, SessionStorage, SessionSummary, SystemPromptConfig, validate_session_id,
};
use sha2::{Digest, Sha256};

use crate::paths::{OmniPaths, atomic_write_private, set_private_file_perms};
use crate::storage::copies::CopyBook;
use crate::storage::packed::{self, Header};
use crate::storage::reads::Reads;

const INLINE_BLOB_LIMIT_BYTES: usize = 16 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum StoreError {
    #[error("session not found: {0}")]
    NotFound(String),
    #[error("session already exists: {0}")]
    AlreadyExists(String),
    #[error("{0}")]
    InvalidSessionId(String),
    #[error("corrupted session log `{path}` at line {line}: {reason}")]
    CorruptLog {
        path: String,
        line: usize,
        reason: String,
    },
    #[error("sequence mismatch in session `{session_id}`: expected {expected}, got {got}")]
    SeqMismatch {
        session_id: String,
        expected: u64,
        got: u64,
    },
    #[error("another Omni process has gone on with session `{0}`; send the message again")]
    Outdated(String),
    #[error("i/o error: {0}")]
    Io(#[from] io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

/// What a new session starts with. Without `session_id` it gets a new one.
#[derive(Debug, Clone, Default)]
pub struct NewSession {
    pub session_id: Option<String>,
    pub title: Option<String>,
    pub cwd: String,
    pub system_prompt: Option<SystemPromptConfig>,
    pub permission_mode: PermissionMode,
    pub delivery_mode: DeliveryMode,
    pub active_target: Option<ModelTarget>,
    pub fallback_targets: Vec<ModelTarget>,
    pub route_chain: Vec<String>,
    pub route_options: Option<RouteOptions>,
    pub mcp_servers: Vec<McpServerConfig>,
    pub storage: Option<SessionStorage>,
}

type MetaCache = Arc<Mutex<HashMap<PathBuf, (SystemTime, Option<SessionMeta>)>>>;

/// Keeps content-addressed blobs pinned while a prompt is about to commit its event,
/// so deleting another session that shares the same picture cannot remove it mid-flight.
pub struct BlobPinGuard {
    pinned: Arc<Mutex<HashMap<String, usize>>>,
    ids: Vec<String>,
}

impl Drop for BlobPinGuard {
    fn drop(&mut self) {
        if self.ids.is_empty() {
            return;
        }
        let mut map = self.pinned.lock().unwrap_or_else(|e| e.into_inner());
        for id in &self.ids {
            if let Some(count) = map.get_mut(id) {
                if *count <= 1 {
                    map.remove(id);
                } else {
                    *count -= 1;
                }
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct SessionStore {
    paths: OmniPaths,
    /// Mtime-keyed cache of parsed `.meta.json` files (caches `None` for legacy/unparseable files
    /// so `list_sessions()` never re-reads hundreds of untouched legacy files on every call).
    meta_cache: MetaCache,
    /// In-flight blob references pinned between `externalize_blocks_pinned` and event commit.
    pinned_blobs: Arc<Mutex<HashMap<String, usize>>>,
    /// See [`SessionStore::lock_blobs`].
    blob_lock: Arc<Mutex<()>>,
    /// Which old parts of sessions are read again, if somebody wants to know.
    pub(crate) reads: Reads,
    /// Every conversation Omni has opened with a provider and not deleted yet.
    pub copies: CopyBook,
}

impl SessionStore {
    pub fn new(paths: OmniPaths) -> Self {
        Self {
            copies: CopyBook::new(paths.clone()),
            paths,
            meta_cache: Arc::new(Mutex::new(HashMap::new())),
            pinned_blobs: Arc::new(Mutex::new(HashMap::new())),
            blob_lock: Arc::new(Mutex::new(())),
            reads: Reads::default(),
        }
    }

    pub fn paths(&self) -> &OmniPaths {
        &self.paths
    }

    /// Create and persist a new Omni session.
    pub fn create_session(&self, new: NewSession) -> Result<SessionMeta, StoreError> {
        self.paths.ensure_layout()?;
        let id = match new.session_id {
            Some(raw) => {
                validate_session_id(&raw).map_err(StoreError::InvalidSessionId)?;
                if self.is_taken(&raw) {
                    return Err(StoreError::AlreadyExists(raw));
                }
                raw
            }
            None => format!("sess_{}", uuid::Uuid::now_v7().simple()),
        };
        let now = now_iso();
        let meta = SessionMeta {
            session_id: id.clone(),
            title: new.title,
            cwd: new.cwd,
            created_at: now.clone(),
            updated_at: now,
            system_prompt: new.system_prompt,
            permission_mode: new.permission_mode,
            delivery_mode: new.delivery_mode,
            active_target: new.active_target,
            fallback_targets: new.fallback_targets,
            route_chain: new.route_chain,
            route_options: new.route_options,
            history_limit: None,
            mcp_servers: new.mcp_servers,
            bindings: BTreeMap::new(),
            next_seq: 1,
            next_turn: 0,
            extra: serde_json::Value::Null,
            storage: new.storage,
        };
        self.save_meta(&meta)?;
        // Ensure empty JSONL file exists with 0600 permissions.
        let log_path = self.paths.session_log(&id);
        if !log_path.exists() {
            let file = OpenOptions::new().create(true).append(true).open(&log_path)?;
            set_private_file_perms(&log_path)?;
            file.sync_data()?;
        }
        Ok(meta)
    }

    pub fn load_meta(&self, session_id: &str) -> Result<SessionMeta, StoreError> {
        let path = self.paths.session_meta(session_id);
        if !path.exists() {
            return Err(StoreError::NotFound(session_id.to_owned()));
        }
        let raw = fs::read_to_string(&path)?;
        let meta: SessionMeta = serde_json::from_str(&raw)?;
        if let Ok(md) = fs::metadata(&path)
            && let Ok(mtime) = md.modified()
            && let Ok(mut cache) = self.meta_cache.lock()
        {
            cache.insert(path, (mtime, Some(meta.clone())));
        }
        Ok(meta)
    }

    pub fn save_meta(&self, meta: &SessionMeta) -> Result<(), StoreError> {
        self.paths.ensure_layout()?;
        let path = self.paths.session_meta(&meta.session_id);
        let bytes = serde_json::to_vec_pretty(meta)?;
        atomic_write_private(&path, &bytes)?;
        if let Ok(md) = fs::metadata(&path)
            && let Ok(mtime) = md.modified()
            && let Ok(mut cache) = self.meta_cache.lock()
        {
            cache.insert(path, (mtime, Some(meta.clone())));
        }
        Ok(())
    }

    /// Show `meta` in session lists without writing it. For state the log can restore.
    pub fn note_meta(&self, meta: &SessionMeta) {
        let path = self.paths.session_meta(&meta.session_id);
        if let Ok(mtime) = fs::metadata(&path).and_then(|md| md.modified())
            && let Ok(mut cache) = self.meta_cache.lock()
        {
            cache.insert(path, (mtime, Some(meta.clone())));
        }
    }

    /// Load a session nobody has open. The log is written first, so after a crash it can be ahead
    /// of the metadata, or end in half a record that the next event must not be appended to.
    pub fn open_session(&self, session_id: &str) -> Result<SessionMeta, StoreError> {
        let mut meta = self.load_meta(session_id)?;
        if let Some(log) = hold(&self.paths.session_log(session_id), OpenOptions::new().read(true).write(true))? {
            repair_tail(&log)?;
        }
        // The last events may be gone. Their numbers are not free again.
        if let Some(packed) = packed::read_header(&self.paths.session_packed(session_id))? {
            meta.next_seq = meta.next_seq.max(packed.through + 1);
        }
        for ev in self.read_events(session_id, Some(meta.next_seq))? {
            meta.next_seq = ev.seq + 1;
            meta.next_turn = meta.next_turn.max(ev.turn + 1);
        }
        Ok(meta)
    }

    /// Held while events move from one file to another, and while somebody looks for pictures that no
    /// file names any more. Otherwise a picture could look unused because its event was on the way.
    /// Take it before the lock of a log. Turns never wait for it.
    pub(crate) fn lock_blobs(&self) -> (MutexGuard<'_, ()>, Option<fs::File>) {
        let guard = self.blob_lock.lock().unwrap_or_else(|e| e.into_inner());
        // Commands may run next to the daemon.
        let file = OpenOptions::new().create(true).append(true).open(self.paths.root.join(".blobs.lock")).ok();
        let file = file.filter(|file| fs2::FileExt::lock_exclusive(file).is_ok());
        (guard, file)
    }

    /// True if the files of a session have events that whoever holds `next_seq` does not know:
    /// another Omni process has gone on with it.
    pub fn is_ahead(&self, session_id: &str, next_seq: u64) -> Result<bool, StoreError> {
        let packed = packed::read_header(&self.paths.session_packed(session_id))?;
        Ok(packed.is_some_and(|header| header.through >= next_seq)
            || !self.read_events(session_id, Some(next_seq))?.is_empty())
    }

    /// Save what an app has said about storing a session. Whoever shrinks it right now either is
    /// done already or finds the new settings.
    pub fn save_storage(&self, meta: &SessionMeta) -> Result<(), StoreError> {
        let _held = hold(&self.paths.session_log(&meta.session_id), OpenOptions::new().read(true))?;
        self.save_meta(meta)
    }

    fn is_taken(&self, session_id: &str) -> bool {
        self.paths.session_meta(session_id).exists()
            || self.paths.session_log(session_id).exists()
            || self.paths.session_packed(session_id).exists()
    }

    /// The plain log and the header of the packed part, as they belong together. While the log is
    /// open, nobody replaces either of them.
    pub(crate) fn snapshot(&self, session_id: &str) -> Result<Option<(fs::File, Option<Header>)>, StoreError> {
        let packed = self.paths.session_packed(session_id);
        let log = match hold(&self.paths.session_log(session_id), OpenOptions::new().read(true))? {
            Some(log) => log,
            None if packed.exists() => tempfile::tempfile()?,
            None => return Ok(None),
        };
        Ok(Some((log, packed::read_header(&packed)?)))
    }

    /// Delete a session's `.meta.json`, `.jsonl`, and any blobs no longer referenced by other sessions.
    pub fn delete_session(&self, session_id: &str) -> Result<(), StoreError> {
        let _blobs = self.lock_blobs();
        let meta_path = self.paths.session_meta(session_id);
        let log_path = self.paths.session_log(session_id);
        let packed_path = self.paths.session_packed(session_id);
        if !self.is_taken(session_id) {
            return Err(StoreError::NotFound(session_id.to_owned()));
        }
        // Whoever shrinks this session right now must find it gone, not bring it back.
        let _held = hold_exclusive(&log_path)?;
        let mut candidate_blobs = HashSet::new();
        if let Ok(Some(header)) = packed::read_header(&packed_path) {
            candidate_blobs.extend(header.blobs);
        }
        if log_path.exists() {
            collect_file_blob_ids(&log_path, &mut candidate_blobs);
        }
        if meta_path.exists() {
            let _ = fs::remove_file(&meta_path);
        }
        let _ = fs::remove_file(&packed_path);
        if log_path.exists() {
            let _ = fs::remove_file(&log_path);
        }
        let _ = fs::remove_file(self.paths.turns_dir().join(format!("{session_id}.jsonl")));
        if let Ok(mut cache) = self.meta_cache.lock() {
            cache.remove(&meta_path);
        }
        if !candidate_blobs.is_empty() {
            self.remove_unused(candidate_blobs);
        }
        Ok(())
    }

    /// Delete those of these pictures that no session needs. Returns the bytes that are free now.
    pub fn prune_blobs(&self, candidates: HashSet<String>) -> u64 {
        let _blobs = self.lock_blobs();
        self.remove_unused(candidates)
    }

    /// Pictures nobody has touched since `before`. Whether a session needs them is not known yet.
    pub fn old_blobs(&self, before: SystemTime) -> HashSet<String> {
        let Ok(entries) = fs::read_dir(self.paths.blobs_dir()) else {
            return HashSet::new();
        };
        entries
            .flatten()
            .filter(|e| e.metadata().and_then(|md| md.modified()).is_ok_and(|time| time < before))
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|name| is_valid_blob_id(name))
            .collect()
    }

    fn remove_unused(&self, mut candidates: HashSet<String>) -> u64 {
        let started = SystemTime::now();
        // Keep blobs pinned by in-flight prompts.
        {
            let pinned = self.pinned_blobs.lock().unwrap_or_else(|e| e.into_inner());
            candidates.retain(|id| !pinned.contains_key(id));
        }
        if candidates.is_empty() || !self.drop_used_blobs(&mut candidates).unwrap_or(false) {
            return 0;
        }
        let mut freed = 0;
        for blob_id in candidates.iter().filter(|id| is_valid_blob_id(id)) {
            let path = self.paths.blob_path(blob_id);
            // While this looked through the sessions, somebody may have sent the same picture again.
            let pinned = self.pinned_blobs.lock().unwrap_or_else(|e| e.into_inner());
            let Ok(md) = fs::metadata(&path) else { continue };
            if pinned.contains_key(blob_id) || md.modified().is_ok_and(|time| time >= started) {
                continue;
            }
            if fs::remove_file(&path).is_ok() {
                freed += md.len();
            }
        }
        freed
    }

    /// Take out every picture that a session or a running turn names, also in a line this version
    /// can't parse. False or an error if one of them can't be read: then nothing may be removed.
    fn drop_used_blobs(&self, candidates: &mut HashSet<String>) -> io::Result<bool> {
        for dir in [self.paths.sessions_dir(), self.paths.turns_dir()] {
            let entries = match fs::read_dir(&dir) {
                Ok(entries) => entries,
                Err(err) if err.kind() == io::ErrorKind::NotFound => continue,
                Err(err) => return Err(err),
            };
            for entry in entries {
                let path = entry?.path();
                match path.extension().and_then(|e| e.to_str()) {
                    Some("zst") => {
                        if let Some(header) = packed::read_header(&path)? {
                            candidates.retain(|id| !header.blobs.contains(id));
                        }
                    }
                    Some("jsonl") => {
                        for line in BufReader::new(fs::File::open(&path)?).split(b'\n') {
                            let line = line?;
                            let line = String::from_utf8_lossy(&line);
                            if line.contains("\"blob_id\"") {
                                candidates.retain(|id| !line.contains(id.as_str()));
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        Ok(true)
    }

    /// Atomically rename a session's Omni ID on disk while preserving all canonical events,
    /// metadata, and per-account native provider bindings.
    pub fn rename_session_id(&self, old_id: &str, new_id: &str) -> Result<SessionMeta, StoreError> {
        validate_session_id(new_id).map_err(StoreError::InvalidSessionId)?;
        let old_meta_path = self.paths.session_meta(old_id);
        let old_log_path = self.paths.session_log(old_id);
        if !old_meta_path.exists() {
            return Err(StoreError::NotFound(old_id.to_owned()));
        }
        if old_id == new_id {
            return self.load_meta(old_id);
        }

        let new_meta_path = self.paths.session_meta(new_id);
        let new_log_path = self.paths.session_log(new_id);
        let (old_packed, new_packed) = (self.paths.session_packed(old_id), self.paths.session_packed(new_id));
        let case_only_rename = old_id.eq_ignore_ascii_case(new_id);
        if !case_only_rename && self.is_taken(new_id) {
            return Err(StoreError::AlreadyExists(new_id.to_owned()));
        }

        // Nobody may shrink it between here and the end, or miss its pictures.
        let _blobs = self.lock_blobs();
        let _held = hold(&old_log_path, OpenOptions::new().read(true))?;
        let mut meta = self.load_meta(old_id)?;
        // The packed part moves as it is. Reading it fills in the ID.
        let through = packed::read_header(&old_packed)?.map(|h| h.through);
        let mut events = self.read_events(old_id, through.map(|seq| seq + 1))?;
        for ev in &mut events {
            ev.session_id = new_id.to_owned();
        }
        meta.session_id = new_id.to_owned();
        meta.updated_at = now_iso();

        let mut log_bytes = String::new();
        for ev in &events {
            log_bytes.push_str(&serde_json::to_string(ev)?);
            log_bytes.push('\n');
        }
        let meta_bytes = serde_json::to_vec_pretty(&meta)?;

        if case_only_rename {
            // On a file system that ignores case, both names are the same file. So the content goes
            // in under the old name, and each file changes its name afterwards. If Omni stops in
            // between, everything is still there.
            atomic_write_private(&old_log_path, log_bytes.as_bytes())?;
            atomic_write_private(&old_meta_path, &meta_bytes)?;
            if through.is_some() {
                fs::rename(&old_packed, &new_packed)?;
            }
            fs::rename(&old_log_path, &new_log_path)?;
            fs::rename(&old_meta_path, &new_meta_path)?;
        } else {
            // Write new files atomically first; only remove old files once new files are durable.
            if through.is_some() {
                share_file(&old_packed, &new_packed)?;
            }
            atomic_write_private(&new_log_path, log_bytes.as_bytes())?;
            atomic_write_private(&new_meta_path, &meta_bytes)?;
            if old_meta_path.exists() {
                let _ = fs::remove_file(&old_meta_path);
            }
            if old_log_path.exists() {
                let _ = fs::remove_file(&old_log_path);
            }
            let _ = fs::remove_file(&old_packed);
        }

        if let Ok(mut cache) = self.meta_cache.lock() {
            cache.remove(&old_meta_path);
            if let Ok(md) = fs::metadata(&new_meta_path)
                && let Ok(mtime) = md.modified()
            {
                cache.insert(new_meta_path, (mtime, Some(meta.clone())));
            }
        }

        Ok(meta)
    }

    /// Fork an existing session at `at_seq` (or tip when `None`) into a new independent session,
    /// optionally specifying a custom `new_session_id`, `cwd`, `active_target`, and `title`.
    pub fn fork_session(
        &self,
        source_id: &str,
        new_session_id: Option<String>,
        at_seq: Option<u64>,
        new_cwd: Option<String>,
        new_target: Option<ModelTarget>,
        new_title: Option<String>,
    ) -> Result<SessionMeta, StoreError> {
        let _blobs = self.lock_blobs();
        let source = self.load_meta(source_id)?;
        let _held = hold(&self.paths.session_log(source_id), OpenOptions::new().read(true))?;
        let packed = self.paths.session_packed(source_id);
        let through = packed::read_header(&packed)?.map_or(0, |h| h.through);
        let all_events = self.read_events(source_id, None)?;
        let new_id = match new_session_id {
            Some(raw) => {
                validate_session_id(&raw).map_err(StoreError::InvalidSessionId)?;
                if self.is_taken(&raw) {
                    return Err(StoreError::AlreadyExists(raw));
                }
                raw
            }
            None => format!("sess_{}", uuid::Uuid::now_v7().simple()),
        };
        let cutoff = at_seq.unwrap_or(u64::MAX);

        let mut forked_events: Vec<Event> = all_events
            .into_iter()
            .filter(|ev| ev.seq <= cutoff)
            .map(|mut ev| {
                ev.session_id = new_id.clone();
                ev
            })
            .collect();

        // The packed part is never changed in place, so both sessions can have the same file.
        let share_packed = through > 0 && cutoff >= through;
        let last_seq = forked_events.last().map_or(0, |e| e.seq).max(if share_packed { through } else { 0 });
        let next_turn = forked_events
            .iter()
            .map(|e| e.turn + 1)
            .max()
            .unwrap_or(0);
        let now = now_iso();
        let title = new_title.or_else(|| {
            source
                .title
                .as_ref()
                .map(|t| format!("{t} (fork)"))
        });

        // A model given to the fork leads its route. The source's route stays as the backup.
        let (route_chain, route_options) = match &new_target {
            Some(target) if !source.route_chain.is_empty() => (
                std::iter::once(target.to_spec()).chain(source.route_chain).collect(),
                Some(RouteOptions {
                    effort: target.effort.clone(),
                    fast_mode: Some(target.fast_mode),
                    ..Default::default()
                }),
            ),
            _ => (source.route_chain, source.route_options),
        };
        let meta = SessionMeta {
            session_id: new_id.clone(),
            title,
            cwd: new_cwd.unwrap_or(source.cwd),
            created_at: now.clone(),
            updated_at: now,
            system_prompt: source.system_prompt,
            permission_mode: source.permission_mode,
            delivery_mode: source.delivery_mode,
            active_target: new_target.or(source.active_target),
            fallback_targets: source.fallback_targets,
            route_chain,
            route_options,
            history_limit: source.history_limit,
            mcp_servers: source.mcp_servers,
            // Clean bindings so any target harness seeds full canonical history on first turn.
            bindings: BTreeMap::new(),
            next_seq: last_seq + 1,
            next_turn,
            extra: serde_json::json!({
                "forkedFrom": source_id,
                "forkedAtSeq": last_seq,
            }),
            // Somebody goes on with it, so it is no longer a finished job, and not archived.
            storage: source.storage.filter(|storage| storage.profile.is_some()).map(|storage| {
                SessionStorage { profile: storage.profile, ..Default::default() }
            }),
        };

        if share_packed {
            forked_events.retain(|ev| ev.seq > through);
            share_file(&packed, &self.paths.session_packed(&new_id))?;
        }
        self.save_meta(&meta)?;
        let log_path = self.paths.session_log(&new_id);
        let mut file = OpenOptions::new().create(true).write(true).truncate(true).open(&log_path)?;
        set_private_file_perms(&log_path)?;
        for ev in forked_events.drain(..) {
            let mut line = serde_json::to_string(&ev)?;
            line.push('\n');
            file.write_all(line.as_bytes())?;
        }
        file.sync_data()?;
        Ok(meta)
    }

    /// Append a batch of canonical events durably in a single open + single `fdatasync`.
    pub fn append_events_batch(&self, events: &[Event]) -> Result<(), StoreError> {
        if let Some(file) = self.write_events(events)? {
            file.sync_data()?;
        }
        Ok(())
    }

    /// Append events without waiting for the disk. The caller syncs the returned file. Until it is
    /// closed, nobody shrinks this session.
    pub fn write_events(&self, events: &[Event]) -> Result<Option<fs::File>, StoreError> {
        let Some(first) = events.first() else {
            return Ok(None);
        };
        self.paths.ensure_layout()?;
        let path = self.paths.session_log(&first.session_id);
        let mut buf = Vec::new();
        for ev in events {
            serde_json::to_writer(&mut buf, ev)?;
            buf.push(b'\n');
        }
        let mut file = hold(&path, OpenOptions::new().create(true).append(true))?
            .ok_or_else(|| StoreError::NotFound(first.session_id.clone()))?;
        // Numbers up to the end of the packed part are taken: nobody would ever read these events.
        let packed = packed::read_header(&self.paths.session_packed(&first.session_id))?;
        if packed.is_some_and(|header| first.seq <= header.through) {
            return Err(StoreError::Outdated(first.session_id.clone()));
        }
        set_private_file_perms(&path)?;
        file.write_all(&buf)?;
        Ok(Some(file))
    }

    /// Append one canonical event durably (`fdatasync`) to `<session_id>.jsonl`.
    pub fn append_event(&self, event: &Event) -> Result<(), StoreError> {
        self.append_events_batch(std::slice::from_ref(event))
    }

    /// Read canonical events of a session, optionally starting at `since_seq`.
    ///
    /// Ignores a torn incomplete trailing line without newline (crash recovery) while
    /// failing visibly on any malformed complete line.
    pub fn read_events(
        &self,
        session_id: &str,
        since_seq: Option<u64>,
    ) -> Result<Vec<Event>, StoreError> {
        let path = self.paths.session_log(session_id);
        let Some((mut file, header)) = self.snapshot(session_id)? else {
            if self.paths.session_meta(session_id).exists() {
                return Ok(Vec::new());
            }
            return Err(StoreError::NotFound(session_id.to_owned()));
        };
        let mut since = since_seq.unwrap_or(0);
        let mut out = Vec::new();
        if let Some(header) = header {
            if since <= header.through {
                let packed = self.paths.session_packed(session_id);
                read_lines(packed::open_lines(&packed)?, &packed, since, &mut out)?;
                // A rename leaves the packed part as it is.
                for ev in &mut out {
                    ev.session_id = session_id.to_owned();
                }
                self.reads.count(&header, &out);
            }
            since = since.max(header.through + 1);
        }

        let offset = tail_offset(&mut file, since)?;
        file.seek(SeekFrom::Start(offset))?;
        read_lines(BufReader::new(file), &path, since, &mut out).map_err(|err| match err {
            StoreError::CorruptLog { path: name, line, reason } => {
                let skipped = fs::read(&path)
                    .map_or(0, |all| all.iter().take(offset as usize).filter(|b| **b == b'\n').count());
                StoreError::CorruptLog { path: name, line: line + skipped, reason }
            }
            other => other,
        })?;
        Ok(out)
    }

    /// The metadata of all sessions.
    /// Uses an mtime-keyed cache so untouched/legacy `.meta.json` files are never re-parsed.
    pub fn all_metas(&self) -> Result<Vec<SessionMeta>, StoreError> {
        let dir = self.paths.sessions_dir();
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut metas = Vec::new();
        let mut seen_paths = HashSet::new();
        let mut cache = self.meta_cache.lock().unwrap_or_else(|e| e.into_inner());

        for entry in fs::read_dir(&dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if !name.ends_with(".meta.json") {
                continue;
            }
            let path = entry.path();
            seen_paths.insert(path.clone());
            let mtime = entry
                .metadata()
                .and_then(|m| m.modified())
                .unwrap_or(SystemTime::UNIX_EPOCH);

            if let Some((cached_mtime, cached_val)) = cache.get(&path)
                && *cached_mtime == mtime
            {
                metas.extend(cached_val.clone());
            } else {
                let parsed = fs::read_to_string(&path)
                    .ok()
                    .and_then(|raw| serde_json::from_str::<SessionMeta>(&raw).ok());
                cache.insert(path, (mtime, parsed.clone()));
                metas.extend(parsed);
            }
        }
        cache.retain(|p, _| seen_paths.contains(p));
        Ok(metas)
    }

    /// List all persisted sessions sorted by `updated_at` descending.
    pub fn list_sessions(&self, busy_ids: &[String]) -> Result<Vec<SessionSummary>, StoreError> {
        let mut summaries: Vec<_> = self
            .all_metas()?
            .into_iter()
            .map(|meta| SessionSummary {
                busy: busy_ids.contains(&meta.session_id),
                session_id: meta.session_id,
                title: meta.title,
                cwd: meta.cwd,
                created_at: meta.created_at,
                updated_at: meta.updated_at,
                active_target: meta.active_target,
                fallback_targets: meta.fallback_targets,
                route_chain: meta.route_chain,
                event_count: meta.next_seq.saturating_sub(1),
                turn_count: meta.next_turn,
                bound_accounts: meta.bindings.keys().cloned().collect(),
                storage: meta.storage,
            })
            .collect();
        summaries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(summaries)
    }

    /// Store raw bytes content-addressed by SHA-256 hex digest under `~/.omni/blobs/`.
    pub fn put_blob(&self, bytes: &[u8]) -> Result<String, StoreError> {
        self.paths.ensure_layout()?;
        let digest = hex::encode(Sha256::digest(bytes));
        let path = self.paths.blob_path(&digest);
        // Nobody may remove it as unused between here and the end.
        let _pinned = self.pinned_blobs.lock().unwrap_or_else(|e| e.into_inner());
        if !path.exists() {
            atomic_write_private(&path, bytes)?;
        }
        // Used again, so it is not one that was forgotten here.
        let _ = fs::File::open(&path).and_then(|file| file.set_modified(SystemTime::now()));
        Ok(digest)
    }

    pub fn get_blob(&self, blob_id: &str) -> Result<Vec<u8>, StoreError> {
        let path = self.paths.blob_path(blob_id);
        Ok(fs::read(path)?)
    }

    /// Offload large base64 image payloads into content-addressed blobs before JSONL commit.
    pub fn externalize_blocks(&self, blocks: &mut [Block]) -> Result<(), StoreError> {
        let _ = self.externalize_blocks_pinned(blocks)?;
        Ok(())
    }

    /// Offload large base64 image payloads and keep their blob IDs pinned until the returned
    /// guard drops (after the event referencing them is committed to disk).
    pub fn externalize_blocks_pinned(&self, blocks: &mut [Block]) -> Result<BlobPinGuard, StoreError> {
        let mut ids = Vec::new();
        self.externalize_blocks_inner(blocks, &mut ids)?;
        Ok(BlobPinGuard {
            pinned: Arc::clone(&self.pinned_blobs),
            ids,
        })
    }

    fn pin_blob_id(&self, id: &str, ids: &mut Vec<String>) {
        let mut map = self.pinned_blobs.lock().unwrap_or_else(|e| e.into_inner());
        *map.entry(id.to_owned()).or_insert(0) += 1;
        ids.push(id.to_owned());
    }

    fn externalize_blocks_inner(
        &self,
        blocks: &mut [Block],
        pinned_ids: &mut Vec<String>,
    ) -> Result<(), StoreError> {
        for block in blocks {
            match block {
                Block::Image { blob_id, data, .. } => {
                    if let Some(existing) = blob_id.as_deref() {
                        self.pin_blob_id(existing, pinned_ids);
                    } else if let Some(raw_b64) = data.as_ref()
                        && raw_b64.len() > INLINE_BLOB_LIMIT_BYTES
                        && let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(raw_b64)
                    {
                        let digest = hex::encode(Sha256::digest(&decoded));
                        // Pin before writing so a concurrent session deletion cannot prune it.
                        self.pin_blob_id(&digest, pinned_ids);
                        let id = self.put_blob(&decoded)?;
                        *blob_id = Some(id);
                        *data = None;
                    }
                }
                Block::ToolResult { content, .. } => {
                    self.externalize_blocks_inner(content, pinned_ids)?;
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// Hydrate blob-backed images back into inline base64 when forwarding to a harness.
    pub fn hydrate_blocks(&self, blocks: &mut [Block]) -> Result<(), StoreError> {
        for block in blocks {
            match block {
                Block::Image { blob_id, data, .. } => {
                    if data.is_none()
                        && let Some(id) = blob_id.as_ref()
                        && let Ok(bytes) = self.get_blob(id)
                    {
                        *data = Some(base64::engine::general_purpose::STANDARD.encode(bytes));
                    }
                }
                Block::ToolResult { content, .. } => {
                    self.hydrate_blocks(content)?;
                }
                _ => {}
            }
        }
        Ok(())
    }
}

fn is_valid_blob_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn collect_blocks_blob_ids(blocks: &[Block], out: &mut HashSet<String>) {
    for block in blocks {
        match block {
            Block::Image {
                blob_id: Some(id), ..
            } => {
                out.insert(id.clone());
            }
            Block::ToolResult { content, .. } => collect_blocks_blob_ids(content, out),
            _ => {}
        }
    }
}

pub(crate) fn event_blob_ids(ev: &Event, out: &mut HashSet<String>) {
    match &ev.payload {
        EventPayload::User { blocks, .. } | EventPayload::Text { blocks } => {
            collect_blocks_blob_ids(blocks, out);
        }
        EventPayload::ToolResult { output, .. } => {
            collect_blocks_blob_ids(output, out);
        }
        _ => {}
    }
}

fn collect_file_blob_ids(path: &Path, out: &mut HashSet<String>) {
    let Ok(file) = fs::File::open(path) else {
        return;
    };
    let mut reader = BufReader::new(file);
    let mut line = String::new();
    loop {
        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) | Err(_) => break,
            Ok(_) => {
                if !line.contains("\"blob_id\"") {
                    continue;
                }
                if let Ok(ev) = serde_json::from_str::<Event>(line.trim()) {
                    event_blob_ids(&ev, out);
                }
            }
        }
    }
}

/// Add every event from `since` on.
fn read_lines(
    mut reader: impl BufRead,
    path: &Path,
    since: u64,
    out: &mut Vec<Event>,
) -> Result<(), StoreError> {
    let mut buf = String::new();
    let mut line_no = 0usize;
    loop {
        buf.clear();
        if reader.read_line(&mut buf)? == 0 {
            return Ok(());
        }
        line_no += 1;
        let trimmed = buf.trim();
        if trimmed.is_empty() {
            continue;
        }
        match serde_json::from_str::<Event>(trimmed) {
            Ok(ev) if ev.seq >= since => out.push(ev),
            Ok(_) => {}
            Err(err) if !buf.ends_with('\n') => {
                // Recoverable torn write at EOF.
                tracing::warn!(
                    log = %path.display(),
                    line = line_no,
                    "ignoring incomplete trailing JSONL record: {err}"
                );
                return Ok(());
            }
            Err(err) => {
                return Err(StoreError::CorruptLog {
                    path: path.display().to_string(),
                    line: line_no,
                    reason: err.to_string(),
                });
            }
        }
    }
}

/// Open a session's plain log so that nobody replaces it until the file is closed. `None` if there
/// is none.
fn hold(path: &Path, options: &OpenOptions) -> io::Result<Option<fs::File>> {
    hold_with(path, options, fs2::FileExt::lock_shared)
}

/// Like [`hold`], once everybody else is done with the log.
pub(crate) fn hold_exclusive(path: &Path) -> io::Result<Option<fs::File>> {
    hold_with(path, OpenOptions::new().read(true), fs2::FileExt::lock_exclusive)
}

fn hold_with(
    path: &Path,
    options: &OpenOptions,
    lock: fn(&fs::File) -> io::Result<()>,
) -> io::Result<Option<fs::File>> {
    use std::os::unix::fs::MetadataExt;
    loop {
        let file = match options.open(path) {
            Ok(file) => file,
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(err) => return Err(err),
        };
        while let Err(err) = lock(&file) {
            if err.kind() != io::ErrorKind::Interrupted {
                return Err(err);
            }
        }
        // Another process may have put a new file here while this one waited.
        let held = file.metadata()?;
        match fs::metadata(path) {
            Ok(now) if (now.dev(), now.ino()) == (held.dev(), held.ino()) => return Ok(Some(file)),
            Ok(_) => {}
            Err(err) if err.kind() == io::ErrorKind::NotFound => {}
            Err(err) => return Err(err),
        }
    }
}

/// Give a file that is never changed in place a second name.
fn share_file(from: &Path, to: &Path) -> io::Result<()> {
    // It has no log or metadata yet. The clean-up leaves it alone as long as it looks new.
    fs::File::open(from)?.set_modified(SystemTime::now())?;
    if fs::hard_link(from, to).is_err() {
        fs::copy(from, to)?;
        fs::File::open(to)?.sync_all()?;
    }
    Ok(())
}

/// Where to start reading to get every event from `since` on. The log is in `seq` order, so this
/// looks back from the end: a turn must not cost more the longer the conversation is.
fn tail_offset(file: &mut fs::File, since: u64) -> io::Result<u64> {
    #[derive(serde::Deserialize)]
    struct Line {
        seq: u64,
    }
    let len = file.metadata()?.len();
    let mut window = 64 * 1024;
    while since > 1 && window < len {
        let start = len - window;
        file.seek(SeekFrom::Start(start))?;
        let mut reader = BufReader::new(&mut *file);
        let mut line = Vec::new();
        let partial = reader.read_until(b'\n', &mut line)? as u64;
        line.clear();
        reader.read_until(b'\n', &mut line)?;
        if serde_json::from_slice::<Line>(&line).is_ok_and(|first| first.seq < since) {
            return Ok(start + partial);
        }
        window *= 4;
    }
    Ok(0)
}

/// End the log with a newline: complete a whole last record, drop half of one.
fn repair_tail(mut file: &fs::File) -> io::Result<()> {
    let len = file.metadata()?.len();
    let mut tail = Vec::new();
    let mut window = 64 * 1024;
    let start = loop {
        let from = len.saturating_sub(window);
        file.seek(SeekFrom::Start(from))?;
        tail.clear();
        io::Read::read_to_end(&mut file, &mut tail)?;
        match tail.iter().rposition(|b| *b == b'\n') {
            Some(at) => break at + 1,
            None if from == 0 => break 0,
            None => window *= 4,
        }
    };
    let last = &tail[start..];
    if last.is_empty() {
        return Ok(());
    }
    if serde_json::from_slice::<Event>(last).is_ok() {
        file.seek(SeekFrom::End(0))?;
        return file.write_all(b"\n");
    }
    tracing::warn!(bytes = last.len(), "dropping an incomplete record at the end of a session log");
    file.set_len(len - last.len() as u64)
}

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use omni_protocol::{EventPayload, SystemPromptMode};

    fn new(id: &str) -> NewSession {
        NewSession { session_id: Some(id.into()), cwd: "/tmp".into(), ..Default::default() }
    }

    #[test]
    fn persists_session_events_and_offloads_large_blobs() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));

        let meta = store
            .create_session(NewSession {
                system_prompt: Some(SystemPromptConfig {
                    mode: SystemPromptMode::Overwrite,
                    text: "You are concise.".into(),
                }),
                ..new("sess_test")
            })
            .unwrap();
        assert_eq!(meta.session_id, "sess_test");

        let big_payload = base64::engine::general_purpose::STANDARD.encode(vec![42u8; 20_000]);
        let mut blocks = vec![
            Block::text("look at this"),
            Block::Image {
                mime_type: "image/png".into(),
                blob_id: None,
                data: Some(big_payload.clone()),
            },
        ];
        store.externalize_blocks(&mut blocks).unwrap();
        assert!(matches!(&blocks[1], Block::Image { blob_id: Some(_), data: None, .. }));

        let ev = Event::new(
            1,
            0,
            "sess_test",
            EventPayload::User {
                message_id: "m1".into(),
                blocks: blocks.clone(),
                injected: false,
            },
        );
        store.append_event(&ev).unwrap();

        let mut loaded = store.read_events("sess_test", None).unwrap();
        assert_eq!(loaded.len(), 1);
        if let EventPayload::User { blocks: ref mut b, .. } = loaded[0].payload {
            store.hydrate_blocks(b).unwrap();
            assert!(matches!(&b[1], Block::Image { data: Some(d), .. } if d == &big_payload));
        } else {
            panic!("expected user event");
        }
    }

    fn text_event(seq: u64, text: &str) -> Event {
        Event::new(seq, seq / 10, "s", EventPayload::Text { blocks: vec![Block::text(text)] })
    }

    #[test]
    fn reads_only_the_end_of_a_long_log() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));
        // Records from tiny to larger than the first window.
        let events: Vec<Event> =
            (1..=600).map(|seq| text_event(seq, &"x".repeat(if seq % 97 == 0 { 90_000 } else { 300 }))).collect();
        store.append_events_batch(&events).unwrap();
        for since in [0, 1, 2, 97, 98, 300, 582, 583, 599, 600, 601, 900] {
            let expected: Vec<u64> = (1..=600).filter(|seq| *seq >= since).collect();
            let got: Vec<u64> =
                store.read_events("s", Some(since)).unwrap().iter().map(|ev| ev.seq).collect();
            assert_eq!(got, expected, "since {since}");
        }
        let mut log = fs::File::open(store.paths().session_log("s")).unwrap();
        assert!(tail_offset(&mut log, 600).unwrap() > 0, "read the whole log for one event");
    }

    #[test]
    fn opens_a_session_whose_log_is_ahead_of_its_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));
        store
            .create_session(new("s"))
            .unwrap();
        store.append_events_batch(&[text_event(1, "a"), text_event(25, "b")]).unwrap();
        let log = store.paths().session_log("s");
        let append = |bytes: &[u8]| {
            OpenOptions::new().append(true).open(&log).unwrap().write_all(bytes).unwrap();
        };
        append(b"{\"v\":1,\"seq\":26,\"tu");

        let meta = store.open_session("s").unwrap();
        assert_eq!((meta.next_seq, meta.next_turn), (26, 3));
        // A whole record that only lost its newline is kept.
        append(serde_json::to_string(&text_event(26, "c")).unwrap().as_bytes());
        assert_eq!(store.open_session("s").unwrap().next_seq, 27);
        store.append_event(&text_event(27, "d")).unwrap();
        let seqs: Vec<u64> = store.read_events("s", None).unwrap().iter().map(|ev| ev.seq).collect();
        assert_eq!(seqs, [1, 25, 26, 27]);
    }

    #[test]
    fn renames_session_id_preserving_events_and_native_bindings() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));

        let mut meta = store
            .create_session(new("alice"))
            .unwrap();
        // Reject duplicate custom ID on creation.
        assert!(matches!(
            store.create_session(new("alice")),
            Err(StoreError::AlreadyExists(_))
        ));

        meta.bindings.insert(
            "cc".into(),
            omni_protocol::AccountBinding {
                account_id: "cc".into(),
                plugin_id: "claude-code".into(),
                native_session_id: "native-claude-uuid".into(),
                synced_seq: 1,
                originated_seqs: vec![],
                told_system_prompt: None,
                updated_at: now_iso(),
            },
        );
        store.save_meta(&meta).unwrap();

        let ev = Event::new(
            1,
            0,
            "alice",
            EventPayload::User {
                message_id: "u1".into(),
                blocks: vec![Block::text("hello from alice")],
                injected: false,
            },
        );
        store.append_event(&ev).unwrap();

        let renamed = store
            .rename_session_id("alice", "alice-archive-2026-11-25")
            .unwrap();
        assert_eq!(renamed.session_id, "alice-archive-2026-11-25");
        assert_eq!(
            renamed.bindings.get("cc").unwrap().native_session_id,
            "native-claude-uuid"
        );
        assert!(matches!(
            store.load_meta("alice"),
            Err(StoreError::NotFound(_))
        ));
        let loaded_events = store.read_events("alice-archive-2026-11-25", None).unwrap();
        assert_eq!(loaded_events.len(), 1);
        assert_eq!(loaded_events[0].session_id, "alice-archive-2026-11-25");

        // Old ID "alice" is now free to create a brand-new session!
        let fresh = store
            .create_session(new("alice"))
            .unwrap();
        assert_eq!(fresh.session_id, "alice");
        assert!(fresh.bindings.is_empty());
    }

    #[test]
    fn a_picture_stays_while_a_log_that_cannot_be_parsed_names_it() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));
        let mut blocks = vec![Block::Image {
            mime_type: "image/png".into(),
            blob_id: None,
            data: Some(base64::engine::general_purpose::STANDARD.encode(vec![7u8; 20_000])),
        }];
        store.externalize_blocks(&mut blocks).unwrap();
        let Block::Image { blob_id: Some(id), .. } = blocks[0].clone() else {
            panic!("the picture was not stored on its own");
        };
        let user = EventPayload::User { message_id: "m".into(), blocks, injected: false };
        for session in ["first", "second"] {
            store.create_session(new(session)).unwrap();
            store.append_event(&Event::new(1, 0, session, user.clone())).unwrap();
        }
        store.create_session(new("newer")).unwrap();
        let newer = store.paths().session_log("newer");
        fs::write(&newer, format!("{{\"new_kind\":{{\"blob_id\":\"{id}\"}}}}\n")).unwrap();

        store.delete_session("first").unwrap();
        store.delete_session("second").unwrap();
        assert!(store.paths().blob_path(&id).exists());
    }

    #[test]
    fn deletes_unreferenced_blobs_and_keeps_shared_or_pinned_blobs() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));

        store
            .create_session(new("s1"))
            .unwrap();

        let shared_b64 = base64::engine::general_purpose::STANDARD.encode(vec![7u8; 20_000]);
        let unique_b64 = base64::engine::general_purpose::STANDARD.encode(vec![9u8; 20_000]);
        let mut blocks = vec![
            Block::Image {
                mime_type: "image/png".into(),
                blob_id: None,
                data: Some(shared_b64.clone()),
            },
            Block::Image {
                mime_type: "image/png".into(),
                blob_id: None,
                data: Some(unique_b64),
            },
        ];
        store.externalize_blocks(&mut blocks).unwrap();
        let shared_id = match &blocks[0] {
            Block::Image { blob_id: Some(id), .. } => id.clone(),
            _ => panic!("expected shared blob id"),
        };
        let unique_id = match &blocks[1] {
            Block::Image { blob_id: Some(id), .. } => id.clone(),
            _ => panic!("expected unique blob id"),
        };
        store
            .append_event(&Event::new(
                1,
                0,
                "s1",
                EventPayload::User {
                    message_id: "m1".into(),
                    blocks: vec![blocks[0].clone()],
                    injected: false,
                },
            ))
            .unwrap();
        // Fork s1 -> s2 (shares shared_id only), then add unique_id only to s1.
        store
            .fork_session("s1", Some("s2".into()), None, None, None, None)
            .unwrap();
        store
            .append_event(&Event::new(
                2,
                1,
                "s1",
                EventPayload::User {
                    message_id: "m2".into(),
                    blocks: vec![blocks[1].clone()],
                    injected: false,
                },
            ))
            .unwrap();

        // Deleting s1 removes unique_id but keeps shared_id (used by s2).
        store.delete_session("s1").unwrap();
        assert!(!store.paths().blob_path(&unique_id).exists());
        assert!(store.paths().blob_path(&shared_id).exists());

        // While an in-flight prompt pins shared_id, deleting s2 must not delete shared_id.
        let mut inflight = vec![Block::Image {
            mime_type: "image/png".into(),
            blob_id: None,
            data: Some(shared_b64),
        }];
        let pin = store.externalize_blocks_pinned(&mut inflight).unwrap();
        store.delete_session("s2").unwrap();
        assert!(store.paths().blob_path(&shared_id).exists());
        drop(pin);

        // Once another session commits and is deleted without pins, shared_id is removed.
        store
            .create_session(new("s3"))
            .unwrap();
        store
            .append_event(&Event::new(
                1,
                0,
                "s3",
                EventPayload::User {
                    message_id: "m3".into(),
                    blocks: inflight,
                    injected: false,
                },
            ))
            .unwrap();
        store.delete_session("s3").unwrap();
        assert!(!store.paths().blob_path(&shared_id).exists());
    }
}
