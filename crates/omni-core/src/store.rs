//! Crash-safe canonical session store (`events.jsonl` + atomic `meta.json` + content-addressed blobs).

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{self, BufRead, BufReader, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use base64::Engine;
use chrono::Utc;
use omni_protocol::{
    Block, DeliveryMode, Event, EventPayload, McpServerConfig, ModelTarget, PermissionMode,
    RouteOptions, SessionMeta, SessionSummary, SystemPromptConfig, validate_session_id,
};
use sha2::{Digest, Sha256};

use crate::paths::{OmniPaths, atomic_write_private, set_private_file_perms};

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
    #[error("i/o error: {0}")]
    Io(#[from] io::Error),
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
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
    /// Serializes fork writing and delete-session blob pruning so shared pictures are never dropped.
    blob_lock: Arc<Mutex<()>>,
}

impl SessionStore {
    pub fn new(paths: OmniPaths) -> Self {
        Self {
            paths,
            meta_cache: Arc::new(Mutex::new(HashMap::new())),
            pinned_blobs: Arc::new(Mutex::new(HashMap::new())),
            blob_lock: Arc::new(Mutex::new(())),
        }
    }

    pub fn paths(&self) -> &OmniPaths {
        &self.paths
    }

    /// Create and persist a new Omni session.
    #[allow(clippy::too_many_arguments)]
    pub fn create_session(
        &self,
        session_id: Option<String>,
        cwd: String,
        system_prompt: Option<SystemPromptConfig>,
        permission_mode: PermissionMode,
        delivery_mode: DeliveryMode,
        active_target: Option<ModelTarget>,
        mcp_servers: Vec<McpServerConfig>,
    ) -> Result<SessionMeta, StoreError> {
        self.create_session_full(
            session_id,
            None,
            cwd,
            system_prompt,
            permission_mode,
            delivery_mode,
            active_target,
            Vec::new(),
            mcp_servers,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_session_full(
        &self,
        session_id: Option<String>,
        title: Option<String>,
        cwd: String,
        system_prompt: Option<SystemPromptConfig>,
        permission_mode: PermissionMode,
        delivery_mode: DeliveryMode,
        active_target: Option<ModelTarget>,
        fallback_targets: Vec<ModelTarget>,
        mcp_servers: Vec<McpServerConfig>,
    ) -> Result<SessionMeta, StoreError> {
        self.create_session_with_route(
            session_id,
            title,
            cwd,
            system_prompt,
            permission_mode,
            delivery_mode,
            active_target,
            fallback_targets,
            Vec::new(),
            None,
            mcp_servers,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_session_with_route(
        &self,
        session_id: Option<String>,
        title: Option<String>,
        cwd: String,
        system_prompt: Option<SystemPromptConfig>,
        permission_mode: PermissionMode,
        delivery_mode: DeliveryMode,
        active_target: Option<ModelTarget>,
        fallback_targets: Vec<ModelTarget>,
        route_chain: Vec<String>,
        route_options: Option<RouteOptions>,
        mcp_servers: Vec<McpServerConfig>,
    ) -> Result<SessionMeta, StoreError> {
        self.paths.ensure_layout()?;
        let id = match session_id {
            Some(raw) => {
                validate_session_id(&raw).map_err(StoreError::InvalidSessionId)?;
                if self.paths.session_meta(&raw).exists() || self.paths.session_log(&raw).exists() {
                    return Err(StoreError::AlreadyExists(raw));
                }
                raw
            }
            None => format!("sess_{}", uuid::Uuid::now_v7().simple()),
        };
        let now = now_iso();
        let meta = SessionMeta {
            session_id: id.clone(),
            title,
            cwd,
            created_at: now.clone(),
            updated_at: now,
            system_prompt,
            permission_mode,
            delivery_mode,
            active_target,
            fallback_targets,
            route_chain,
            route_options,
            history_limit: None,
            mcp_servers,
            bindings: BTreeMap::new(),
            next_seq: 1,
            next_turn: 0,
            extra: serde_json::Value::Null,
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
        if let Ok(log) = OpenOptions::new().read(true).write(true).open(self.paths.session_log(session_id)) {
            repair_tail(log)?;
        }
        for ev in self.read_events(session_id, Some(meta.next_seq))? {
            meta.next_seq = ev.seq + 1;
            meta.next_turn = meta.next_turn.max(ev.turn + 1);
        }
        Ok(meta)
    }

    /// Delete a session's `.meta.json`, `.jsonl`, and any blobs no longer referenced by other sessions.
    pub fn delete_session(&self, session_id: &str) -> Result<(), StoreError> {
        let _blob_guard = self.blob_lock.lock().unwrap_or_else(|e| e.into_inner());
        let meta_path = self.paths.session_meta(session_id);
        let log_path = self.paths.session_log(session_id);
        if !meta_path.exists() && !log_path.exists() {
            return Err(StoreError::NotFound(session_id.to_owned()));
        }
        let mut candidate_blobs = HashSet::new();
        if log_path.exists() {
            collect_file_blob_ids(&log_path, &mut candidate_blobs);
        }
        if meta_path.exists() {
            let _ = fs::remove_file(&meta_path);
        }
        if log_path.exists() {
            let _ = fs::remove_file(&log_path);
        }
        let _ = fs::remove_file(self.paths.turns_dir().join(format!("{session_id}.jsonl")));
        if let Ok(mut cache) = self.meta_cache.lock() {
            cache.remove(&meta_path);
        }
        if !candidate_blobs.is_empty() {
            self.prune_unreferenced_blobs(candidate_blobs);
        }
        Ok(())
    }

    fn prune_unreferenced_blobs(&self, mut candidates: HashSet<String>) {
        // Keep blobs pinned by in-flight prompts.
        {
            let pinned = self.pinned_blobs.lock().unwrap_or_else(|e| e.into_inner());
            candidates.retain(|id| !pinned.contains_key(id));
        }
        if candidates.is_empty() {
            return;
        }
        // Keep blobs still referenced by any remaining session log.
        if let Ok(entries) = fs::read_dir(self.paths.sessions_dir()) {
            for entry in entries.flatten() {
                if candidates.is_empty() {
                    return;
                }
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("jsonl") {
                    continue;
                }
                let mut used = HashSet::new();
                collect_file_blob_ids(&path, &mut used);
                for id in used {
                    candidates.remove(&id);
                }
            }
        }
        for blob_id in candidates {
            if is_valid_blob_id(&blob_id) {
                let _ = fs::remove_file(self.paths.blob_path(&blob_id));
            }
        }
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
        let case_only_rename = old_id.eq_ignore_ascii_case(new_id);
        if !case_only_rename && (new_meta_path.exists() || new_log_path.exists()) {
            return Err(StoreError::AlreadyExists(new_id.to_owned()));
        }

        let mut meta = self.load_meta(old_id)?;
        let mut events = self.read_events(old_id, None)?;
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
            // Case-insensitive filesystems (macOS APFS / Windows) need a two-step rename
            // so the on-disk filename casing updates cleanly.
            let nonce = uuid::Uuid::new_v4().simple().to_string();
            let tmp_meta = self.paths.sessions_dir().join(format!(".rename-{nonce}.meta.json"));
            let tmp_log = self.paths.sessions_dir().join(format!(".rename-{nonce}.jsonl"));
            atomic_write_private(&tmp_log, log_bytes.as_bytes())?;
            atomic_write_private(&tmp_meta, &meta_bytes)?;
            let _ = fs::remove_file(&old_meta_path);
            let _ = fs::remove_file(&old_log_path);
            fs::rename(&tmp_log, &new_log_path)?;
            fs::rename(&tmp_meta, &new_meta_path)?;
        } else {
            // Write new files atomically first; only remove old files once new files are durable.
            atomic_write_private(&new_log_path, log_bytes.as_bytes())?;
            atomic_write_private(&new_meta_path, &meta_bytes)?;
            if old_meta_path.exists() {
                let _ = fs::remove_file(&old_meta_path);
            }
            if old_log_path.exists() {
                let _ = fs::remove_file(&old_log_path);
            }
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
        let _blob_guard = self.blob_lock.lock().unwrap_or_else(|e| e.into_inner());
        let source = self.load_meta(source_id)?;
        let all_events = self.read_events(source_id, None)?;
        let new_id = match new_session_id {
            Some(raw) => {
                validate_session_id(&raw).map_err(StoreError::InvalidSessionId)?;
                if self.paths.session_meta(&raw).exists() || self.paths.session_log(&raw).exists() {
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

        let last_seq = forked_events.last().map(|e| e.seq).unwrap_or(0);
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
        };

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

    /// Append events without waiting for the disk. The caller syncs the returned file.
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
        let mut file = OpenOptions::new().create(true).append(true).open(&path)?;
        set_private_file_perms(&path)?;
        file.write_all(&buf)?;
        Ok(Some(file))
    }

    /// Append one canonical event durably (`fdatasync`) to `<session_id>.jsonl`.
    pub fn append_event(&self, event: &Event) -> Result<(), StoreError> {
        self.append_events_batch(std::slice::from_ref(event))
    }

    /// Read canonical events from `<session_id>.jsonl`, optionally starting at `since_seq`.
    ///
    /// Ignores a torn incomplete trailing line without newline (crash recovery) while
    /// failing visibly on any malformed complete line.
    pub fn read_events(
        &self,
        session_id: &str,
        since_seq: Option<u64>,
    ) -> Result<Vec<Event>, StoreError> {
        let path = self.paths.session_log(session_id);
        if !path.exists() {
            if self.paths.session_meta(session_id).exists() {
                return Ok(Vec::new());
            }
            return Err(StoreError::NotFound(session_id.to_owned()));
        }

        let mut file = fs::File::open(&path)?;
        let offset = tail_offset(&mut file, since_seq.unwrap_or(0))?;
        file.seek(SeekFrom::Start(offset))?;
        let mut reader = BufReader::new(file);
        let mut out = Vec::new();
        let mut buf = String::new();
        let mut line_no = 0usize;

        loop {
            buf.clear();
            let n = reader.read_line(&mut buf)?;
            if n == 0 {
                break;
            }
            line_no += 1;
            let ended_with_newline = buf.ends_with('\n');
            let trimmed = buf.trim();
            if trimmed.is_empty() {
                continue;
            }
            match serde_json::from_str::<Event>(trimmed) {
                Ok(ev) => {
                    if since_seq.is_none_or(|min| ev.seq >= min) {
                        out.push(ev);
                    }
                }
                Err(err) if !ended_with_newline => {
                    // Recoverable torn write at EOF.
                    tracing::warn!(
                        session_id,
                        line = line_no,
                        "ignoring incomplete trailing JSONL record: {err}"
                    );
                    break;
                }
                Err(err) => {
                    let skipped = fs::read(&path)?.iter().take(offset as usize).filter(|b| **b == b'\n').count();
                    return Err(StoreError::CorruptLog {
                        path: path.display().to_string(),
                        line: skipped + line_no,
                        reason: err.to_string(),
                    });
                }
            }
        }
        Ok(out)
    }

    /// List all persisted sessions sorted by `updated_at` descending.
    /// Uses an mtime-keyed cache so untouched/legacy `.meta.json` files are never re-parsed.
    pub fn list_sessions(&self, busy_ids: &[String]) -> Result<Vec<SessionSummary>, StoreError> {
        let dir = self.paths.sessions_dir();
        if !dir.exists() {
            return Ok(Vec::new());
        }
        let mut summaries = Vec::new();
        let mut seen_paths = std::collections::HashSet::new();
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

            let meta_opt = if let Some((cached_mtime, cached_val)) = cache.get(&path)
                && *cached_mtime == mtime
            {
                cached_val.clone()
            } else {
                let parsed = fs::read_to_string(&path)
                    .ok()
                    .and_then(|raw| serde_json::from_str::<SessionMeta>(&raw).ok());
                cache.insert(path, (mtime, parsed.clone()));
                parsed
            };

            let Some(meta) = meta_opt else {
                continue;
            };
            let busy = busy_ids.iter().any(|id| id == &meta.session_id);
            summaries.push(SessionSummary {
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
                busy,
            });
        }
        cache.retain(|p, _| seen_paths.contains(p));
        summaries.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        Ok(summaries)
    }

    /// Store raw bytes content-addressed by SHA-256 hex digest under `~/.omni/blobs/`.
    pub fn put_blob(&self, bytes: &[u8]) -> Result<String, StoreError> {
        self.paths.ensure_layout()?;
        let digest = hex::encode(Sha256::digest(bytes));
        let path = self.paths.blob_path(&digest);
        if !path.exists() {
            atomic_write_private(&path, bytes)?;
        }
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

fn collect_event_blob_ids(ev: &Event, out: &mut HashSet<String>) {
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
                    collect_event_blob_ids(&ev, out);
                }
            }
        }
    }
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
fn repair_tail(mut file: fs::File) -> io::Result<()> {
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

    #[test]
    fn persists_session_events_and_offloads_large_blobs() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));

        let meta = store
            .create_session(
                Some("sess_test".into()),
                "/tmp".into(),
                Some(SystemPromptConfig {
                    mode: SystemPromptMode::Overwrite,
                    text: "You are concise.".into(),
                }),
                PermissionMode::AllowAll,
                DeliveryMode::Inject,
                None,
                vec![],
            )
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
            .create_session(Some("s".into()), "/tmp".into(), None, PermissionMode::AllowAll,
                DeliveryMode::Inject, None, vec![])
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
            .create_session(
                Some("alice".into()),
                "/tmp".into(),
                None,
                PermissionMode::AllowAll,
                DeliveryMode::Inject,
                None,
                vec![],
            )
            .unwrap();
        // Reject duplicate custom ID on creation.
        assert!(matches!(
            store.create_session(
                Some("alice".into()),
                "/tmp".into(),
                None,
                PermissionMode::AllowAll,
                DeliveryMode::Inject,
                None,
                vec![],
            ),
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
            .create_session(
                Some("alice".into()),
                "/tmp".into(),
                None,
                PermissionMode::AllowAll,
                DeliveryMode::Inject,
                None,
                vec![],
            )
            .unwrap();
        assert_eq!(fresh.session_id, "alice");
        assert!(fresh.bindings.is_empty());
    }

    #[test]
    fn deletes_unreferenced_blobs_and_keeps_shared_or_pinned_blobs() {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));

        store
            .create_session(
                Some("s1".into()),
                "/tmp".into(),
                None,
                PermissionMode::AllowAll,
                DeliveryMode::Inject,
                None,
                vec![],
            )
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
            .create_session(
                Some("s3".into()),
                "/tmp".into(),
                None,
                PermissionMode::AllowAll,
                DeliveryMode::Inject,
                None,
                vec![],
            )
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
