//! SQLite WAL trace store for inspecting requests, turns, and provider switches in the dashboard.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{Connection, ErrorCode, TransactionBehavior, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use omni_protocol::{acp_method, omni_method};

use crate::paths::{OmniPaths, set_private_file_perms};
use crate::store::now_iso;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestTrace {
    pub id: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub duration_ms: Option<i64>,
    pub direction: String, // "northbound" | "southbound" | "turn"
    pub method: String,
    pub session_id: Option<String>,
    pub account_id: Option<String>,
    pub plugin_id: Option<String>,
    pub model: Option<String>,
    pub status: String, // "ok" | "error" | "cancelled" | "running"
    pub stop_reason: Option<String>,
    pub input_tokens: Option<i64>,
    pub output_tokens: Option<i64>,
    pub summary: String,
    pub error: Option<String>,
    pub payload: Value,
}

const MAX_RETAINED_TRACES: i64 = 5_000;

/// The request parameters that are saved. Everything else is left out, new fields included.
const KEPT: [&str; 21] = [
    "sessionId",
    "newSessionId",
    "atSeq",
    "cwd",
    "configId",
    "accountId",
    "id",
    "pluginId",
    "slot",
    "methodId",
    "actionId",
    "categoryId",
    "model",
    "models",
    "fallbackTargets",
    "effort",
    "fastMode",
    "permissionMode",
    "deliveryMode",
    "force",
    "limit",
];

/// The session options whose value is a choice from a list, and not free text.
const CHOICES: [&str; 8] = [
    "model",
    "route",
    "fallback_targets",
    "effort",
    "fast_mode",
    "permission_mode",
    "delivery_mode",
    "system_prompt_mode",
];

/// Requests that carry credentials or sign-in values.
fn hands_over_secrets(method: &str) -> bool {
    matches!(
        method,
        omni_method::AUTH_SUBMIT | omni_method::PLUGINS_RUN_ACTION | acp_method::AUTHENTICATE
    )
}

const ERROR_NOT_KEPT: &str = "error not stored";

/// What the request history keeps of a request's parameters.
pub fn kept_params(params: Option<&Value>) -> Value {
    let Some(params) = params.and_then(Value::as_object) else {
        return Value::Null;
    };
    let mut kept = kept_fields(params);
    if let Some(value) = params.get("value")
        && params
            .get("configId")
            .and_then(Value::as_str)
            .is_some_and(|id| CHOICES.contains(&id))
    {
        kept.insert("value".into(), short(value));
    }
    if let Some(blocks) = params.get("prompt").and_then(Value::as_array) {
        let pictures = blocks.iter().filter(|b| b["type"] == "image").count();
        kept.insert(
            "prompt".into(),
            json!({ "blocks": blocks.len(), "pictures": pictures }),
        );
    }
    if let Some(servers) = params.get("mcpServers") {
        kept.insert("mcpServers".into(), server_names(servers));
    }
    if let Some(omni) = params.get("_meta").and_then(|meta| meta["omni"].as_object()) {
        kept.insert("_meta".into(), json!({ "omni": kept_fields(omni) }));
    }
    Value::Object(kept)
}

fn kept_fields(params: &Map<String, Value>) -> Map<String, Value> {
    KEPT.iter()
        .filter_map(|key| Some(((*key).to_owned(), short(params.get(*key)?))))
        .collect()
}

fn short(value: &Value) -> Value {
    match value {
        Value::String(text) => {
            Value::String(mask_keys(&text.chars().take(200).collect::<String>()))
        }
        Value::Array(items) => items
            .iter()
            .filter(|item| item.is_string())
            .take(20)
            .map(short)
            .collect(),
        Value::Object(_) => Value::Null,
        simple => simple.clone(),
    }
}

/// Only the names of MCP servers are kept; their command, address, environment and headers are omitted.
fn server_names(servers: &Value) -> Value {
    let servers = servers.as_array().map(Vec::as_slice).unwrap_or_default();
    servers
        .iter()
        .map(|server| server.get("name").map_or(Value::Null, short))
        .collect()
}

/// What the request history keeps of a request's error.
pub fn kept_error(method: &str, message: &str) -> String {
    if hands_over_secrets(method) {
        return ERROR_NOT_KEPT.into();
    }
    // A value of the wrong type is quoted in full by serde.
    if let Some((before, rest)) = message.split_once("string \"")
        && message.starts_with("invalid ")
        && let Some((_, after)) = rest.rsplit_once('"')
    {
        return mask_keys(&format!("{before}string{after}"));
    }
    mask_keys(message)
}

/// How the keys and tokens of well-known services begin.
const KEY_STARTS: [&str; 23] = [
    "sk-",
    "sk_",
    "rk_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "glpat-",
    "AIza",
    "ya29.",
    "xox",
    "eyJ",
    "AKIA",
    "ASIA",
    "gsk_",
    "hf_",
    "xai-",
    "npm_",
    "slt_",
    "sbp_",
    "whsec_",
];

const NAMED_PREFIXES: [&str; 5] = ["key=", "token=", "code=", "secret=", "password="];

fn ends_with_ascii_ci(haystack: &str, suffix: &str) -> bool {
    let h = haystack.as_bytes();
    let s = suffix.as_bytes();
    h.len() >= s.len() && h[h.len() - s.len()..].eq_ignore_ascii_case(s)
}

fn ends_with_word_ci(haystack: &str, suffix: &str) -> bool {
    if !ends_with_ascii_ci(haystack, suffix) {
        return false;
    }
    let prefix_len = haystack.len() - suffix.len();
    prefix_len == 0 || !haystack.as_bytes()[prefix_len - 1].is_ascii_alphanumeric()
}

/// Text with key prefixes, query credentials, bearer tokens, and URL credentials replaced by `[key]`.
pub(crate) fn mask_keys(text: &str) -> String {
    let of_a_key = |c: char| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.');
    let of_kv_val = |c: char| {
        !c.is_whitespace()
            && !matches!(
                c,
                '&' | '"' | '\'' | ')' | ']' | '}' | ',' | ';' | '<' | '>' | '\\' | '`' | '#'
            )
    };
    let of_auth_val = |c: char| {
        c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | '+' | '/' | '=' | '~' | ':')
    };
    let of_userinfo = |c: char| {
        !c.is_whitespace() && !matches!(c, '@' | '/' | '"' | '\'' | '<' | '>' | '\\' | '`')
    };

    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while !rest.is_empty() {
        if rest.starts_with("[key]") {
            out.push_str("[key]");
            rest = &rest[5..];
            continue;
        }
        if NAMED_PREFIXES.iter().any(|p| ends_with_ascii_ci(&out, p)) {
            let end = rest.find(|c| !of_kv_val(c)).unwrap_or(rest.len());
            if end >= 4 {
                out.push_str("[key]");
                rest = &rest[end..];
                continue;
            }
        }
        if ends_with_word_ci(&out, "bearer ") || ends_with_word_ci(&out, "basic ") {
            let end = rest.find(|c| !of_auth_val(c)).unwrap_or(rest.len());
            if end >= 10 {
                out.push_str("[key]");
                rest = &rest[end..];
                continue;
            }
        }
        if let Some((_, tail)) = out.rsplit_once("://")
            && !tail.contains(|c: char| {
                c == '/' || c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>')
            })
            && (tail.is_empty() || tail.ends_with(':'))
        {
            let end = rest.find(|c| !of_userinfo(c)).unwrap_or(rest.len());
            if end > 0 && rest[end..].starts_with('@') {
                out.push_str("[key]");
                rest = &rest[end..];
                continue;
            }
        }
        let first = rest.chars().next().unwrap();
        if of_a_key(first) {
            let end = rest.find(|c| !of_a_key(c)).unwrap_or(rest.len());
            let (word, after) = rest.split_at(end);
            let known = KEY_STARTS.iter().any(|prefix| word.starts_with(prefix));
            if known && word.len() >= 16 {
                out.push_str("[key]");
            } else {
                out.push_str(word);
            }
            rest = after;
        } else {
            let len = first.len_utf8();
            out.push_str(&rest[..len]);
            rest = &rest[len..];
        }
    }
    out
}

fn is_secret_field_name(name: &str) -> bool {
    matches!(
        name.to_ascii_lowercase().as_str(),
        "api_key"
            | "apikey"
            | "access_token"
            | "accesstoken"
            | "refresh_token"
            | "refreshtoken"
            | "id_token"
            | "idtoken"
            | "client_secret"
            | "clientsecret"
            | "oauth_token"
            | "oauthtoken"
            | "token"
            | "secret"
            | "password"
            | "authorization"
            | "cookie"
            | "credentials"
    )
}

fn scrub_secret_fields(value: &mut Value) -> bool {
    let mut changed = false;
    match value {
        Value::Object(map) => {
            for (k, v) in map.iter_mut() {
                if is_secret_field_name(k) {
                    if let Value::String(s) = v
                        && !s.is_empty()
                        && s != "[key]"
                        && s != "removed"
                    {
                        *v = Value::String("[key]".into());
                        changed = true;
                        continue;
                    }
                }
                if scrub_secret_fields(v) {
                    changed = true;
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                if scrub_secret_fields(item) {
                    changed = true;
                }
            }
        }
        _ => {}
    }
    changed
}

/// A row's payload as an older version saved it, with only secret values cleaned. Nothing else changes.
fn cleaned_payload(method: &str, saved: &str) -> String {
    let Ok(mut payload) = serde_json::from_str::<Value>(saved) else {
        return "null".into();
    };
    if method == acp_method::AUTHENTICATE {
        return "null".into();
    }
    let mut changed = false;
    if hands_over_secrets(method) {
        if let Some(obj) = payload.as_object_mut() {
            if let Some(typed) = obj.get_mut("payload").filter(|typed| *typed != "removed") {
                *typed = "removed".into();
                changed = true;
            }
            for key in ["code", "url", "redirectUrl", "redirect_url"] {
                if let Some(v) = obj.get_mut(key)
                    && *v != "removed"
                    && !v.is_null()
                {
                    *v = "removed".into();
                    changed = true;
                }
            }
        }
    }
    if let Some(servers) = payload.get_mut("mcpServers")
        && servers.as_array().is_some_and(|list| list.iter().any(Value::is_object))
    {
        *servers = server_names(servers);
        changed = true;
    }
    if scrub_secret_fields(&mut payload) {
        changed = true;
    }
    mask_keys(&if changed {
        payload.to_string()
    } else {
        saved.to_owned()
    })
}

/// Cleans secret values from rows after `upto`. Returns true if any row was modified.
fn clean(conn: &Connection, upto: i64) -> rusqlite::Result<bool> {
    // Message payloads are left untouched for old prompt rows; their summary and error are still checked.
    let mut rows = conn.prepare(
        "SELECT rowid, method, summary, error,
                CASE WHEN method IN ('session/prompt', '_omni/session/inject') THEN NULL ELSE payload END
         FROM traces WHERE rowid > ?1",
    )?;
    let mut update = conn.prepare(
        "UPDATE traces SET summary = ?2, error = ?3, payload = COALESCE(?4, payload) WHERE rowid = ?1",
    )?;
    let mut found = false;
    let mut rows = rows.query([upto])?;
    let mut dirty = Vec::new();
    while let Some(row) = rows.next()? {
        let method: String = row.get(1)?;
        let old: (String, Option<String>, Option<String>) = (row.get(2)?, row.get(3)?, row.get(4)?);
        let new = (
            mask_keys(&old.0),
            old.1.as_ref().map(|error| kept_error(&method, error)),
            old.2
                .as_ref()
                .map(|payload| cleaned_payload(&method, payload)),
        );
        if new != old {
            dirty.push((row.get::<_, i64>(0)?, new));
        }
    }
    for (rowid, (summary, error, payload)) in dirty {
        update.execute(params![rowid, summary, error, payload])?;
        found = true;
    }
    Ok(found)
}

/// Highest rowid that can safely be marked clean without skipping an in-flight request from an older process.
fn safe_clean_watermark(conn: &Connection) -> rusqlite::Result<i64> {
    let last: i64 =
        conn.query_row("SELECT COALESCE(MAX(rowid), 0) FROM traces", [], |row| {
            row.get(0)
        })?;
    if last == 0 {
        return Ok(0);
    }
    let cutoff = (Utc::now() - chrono::Duration::hours(1))
        .to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    let min_running: Option<i64> = conn.query_row(
        "SELECT MIN(rowid) FROM traces WHERE status = 'running' AND started_at >= ?1",
        params![cutoff],
        |row| row.get(0),
    )?;
    let watermark = match min_running {
        Some(r) if r > 1 => (r - 1).min(last),
        _ => last,
    };
    Ok(watermark.min(i32::MAX as i64))
}

/// Rows up to this one are clean, and so is the space in the file that no row uses. 0: not yet.
fn clean_upto(conn: &Connection) -> rusqlite::Result<i64> {
    conn.query_row("PRAGMA user_version", [], |row| row.get(0))
}

fn has_unreclaimed_space(conn: &Connection, db_path: &std::path::Path) -> bool {
    let freelist: i64 = conn
        .query_row("PRAGMA freelist_count", [], |row| row.get(0))
        .unwrap_or(0);
    if freelist > 0 {
        return true;
    }
    let mut wal = db_path.as_os_str().to_os_string();
    wal.push("-wal");
    std::fs::metadata(wal).is_ok_and(|md| md.len() > 0)
}

fn is_busy_error(err: &rusqlite::Error) -> bool {
    matches!(
        err.sqlite_error_code(),
        Some(ErrorCode::DatabaseBusy | ErrorCode::DatabaseLocked)
    )
}

fn connect(db_path: &std::path::Path, busy_timeout: Duration) -> rusqlite::Result<Connection> {
    let conn = Connection::open(db_path)?;
    conn.busy_timeout(busy_timeout)?;
    conn.execute_batch(
        "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;",
    )?;
    Ok(conn)
}

/// Clean rows added since the last check. True if the file should be rewritten in the background
/// so unused pages and WAL frames hold no previous values.
fn clean_rows(conn: &mut Connection, db_path: &std::path::Path) -> rusqlite::Result<bool> {
    let upto = clean_upto(conn)?;
    let last: i64 =
        conn.query_row("SELECT COALESCE(MAX(rowid), 0) FROM traces", [], |row| {
            row.get(0)
        })?;
    if last == 0 {
        return Ok(upto == 0 && has_unreclaimed_space(conn, db_path));
    }
    if upto > 0 && last <= upto {
        return Ok(false);
    }
    let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let found = clean(&tx, upto)?;
    let next_upto = if found || upto == 0 {
        0
    } else {
        safe_clean_watermark(&tx)?
    };
    tx.pragma_update(None, "user_version", next_upto)?;
    tx.commit()?;
    Ok(next_upto == 0)
}

/// Rewrite the database file cleanly and truncate the WAL beside it.
fn rewrite(db_path: &std::path::Path) -> rusqlite::Result<()> {
    let mut conn = connect(db_path, Duration::from_secs(30))?;
    for _ in 0..3 {
        {
            let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
            clean(&tx, 0)?;
            tx.commit()?;
        }
        conn.execute_batch("VACUUM")?;
        let (busy, _, _): (i64, i64, i64) =
            conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })?;
        if busy != 0 {
            std::thread::sleep(Duration::from_millis(50));
            continue;
        }
        // Re-check in case an older Omni added rows while VACUUM ran.
        let tx = conn.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let found = clean(&tx, 0)?;
        if !found {
            let watermark = safe_clean_watermark(&tx)?;
            tx.pragma_update(None, "user_version", watermark)?;
        }
        tx.commit()?;
        if !found {
            let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |row| {
                row.get::<_, i64>(0)
            });
            return Ok(());
        }
    }
    tracing::info!(
        "the request history is in use; its old entries will finish cleaning at the next start"
    );
    Ok(())
}

fn limit(conn: &Connection, age: chrono::Duration, max: u64) -> rusqlite::Result<u64> {
    let size = || conn.path().and_then(|path| std::fs::metadata(path).ok()).map_or(0, |md| md.len());
    // What is still in the log beside the database counts as well.
    let checkpoint = || conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
    checkpoint()?;
    let was = size();
    let number = |sql: &str| conn.query_row(sql, [], |row| row.get::<_, i64>(0));
    if let Some(before) = Utc::now().checked_sub_signed(age) {
        conn.execute(
            "DELETE FROM traces WHERE started_at < ?1",
            [before.to_rfc3339_opts(chrono::SecondsFormat::Millis, true)],
        )?;
    }
    let page = number("PRAGMA page_size")?;
    let used = (number("PRAGMA page_count")? - number("PRAGMA freelist_count")?) * page;
    let rows = number("SELECT COUNT(*) FROM traces")?;
    if used as u64 > max && rows > 0 {
        // Rows are about the same size, so this comes close. The next round does the rest.
        let keep = (rows as f64 * max as f64 / used as f64 * 0.9) as i64;
        conn.execute(
            "DELETE FROM traces WHERE id NOT IN (SELECT id FROM traces ORDER BY started_at DESC LIMIT ?1)",
            [keep],
        )?;
    }
    let free = number("PRAGMA freelist_count")? * page;
    if free > 1_000_000 && free * 4 > number("PRAGMA page_count")? * page {
        conn.execute_batch("VACUUM")?;
    }
    checkpoint()?;
    Ok(was.saturating_sub(size()))
}

#[derive(Clone)]
pub struct TraceStore {
    conn: Arc<Mutex<Connection>>,
    writes: Arc<AtomicU64>,
    rows_cleaned: Arc<AtomicBool>,
    cleanup_handle: Arc<Mutex<Option<JoinHandle<()>>>>,
}

impl TraceStore {
    pub fn open(paths: &OmniPaths) -> Result<Self, rusqlite::Error> {
        let _ = paths.ensure_layout();
        let db_path = paths.traces_db();
        // Short timeout during startup so cleaning never blocks daemon startup.
        let mut conn = connect(&db_path, Duration::from_millis(250))?;
        let _ = set_private_file_perms(&db_path);
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS traces (
                id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                finished_at TEXT,
                duration_ms INTEGER,
                direction TEXT NOT NULL,
                method TEXT NOT NULL,
                session_id TEXT,
                account_id TEXT,
                plugin_id TEXT,
                model TEXT,
                status TEXT NOT NULL,
                stop_reason TEXT,
                input_tokens INTEGER,
                output_tokens INTEGER,
                summary TEXT NOT NULL,
                error TEXT,
                payload TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_traces_started_at ON traces(started_at DESC);
            CREATE INDEX IF NOT EXISTS idx_traces_session ON traces(session_id, started_at DESC);
            ",
        )?;
        let (rows_cleaned, needs_rewrite) = match clean_rows(&mut conn, &db_path) {
            Ok(needs) => (true, needs),
            Err(err) if is_busy_error(&err) => (false, true),
            Err(err) => return Err(err),
        };
        let _ = conn.busy_timeout(Duration::from_secs(5));

        let cleaned_flag = Arc::new(AtomicBool::new(rows_cleaned));
        let handle = if needs_rewrite {
            let flag = Arc::clone(&cleaned_flag);
            Some(std::thread::spawn(move || match rewrite(&db_path) {
                Ok(()) => flag.store(true, Ordering::Release),
                Err(err) => {
                    tracing::warn!(
                        "could not finish cleaning the request history, trying again at the next start: {err}"
                    );
                }
            }))
        } else {
            None
        };

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            writes: Arc::new(AtomicU64::new(0)),
            rows_cleaned: cleaned_flag,
            cleanup_handle: Arc::new(Mutex::new(handle)),
        })
    }

    /// Wait for any background rewrite thread to finish.
    pub fn wait_for_cleanup(&self) {
        let handle = self
            .cleanup_handle
            .lock()
            .ok()
            .and_then(|mut guard| guard.take());
        if let Some(h) = handle {
            let _ = h.join();
        }
    }

    pub fn record(&self, trace: &RequestTrace) {
        let Ok(conn) = self.conn.lock() else {
            return;
        };
        let payload_str = serde_json::to_string(&trace.payload).unwrap_or_else(|_| "null".into());
        let _ = conn.execute(
            "INSERT OR REPLACE INTO traces (
                id, started_at, finished_at, duration_ms, direction, method,
                session_id, account_id, plugin_id, model, status, stop_reason,
                input_tokens, output_tokens, summary, error, payload
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
            params![
                trace.id,
                trace.started_at,
                trace.finished_at,
                trace.duration_ms,
                trace.direction,
                trace.method,
                trace.session_id,
                trace.account_id,
                trace.plugin_id,
                trace.model,
                trace.status,
                trace.stop_reason,
                trace.input_tokens,
                trace.output_tokens,
                mask_keys(&trace.summary),
                trace
                    .error
                    .as_deref()
                    .map(|error| kept_error(&trace.method, error)),
                payload_str,
            ],
        );
        // Periodically prune old rows so SQLite stays compact over months of daemon uptime.
        if self.writes.fetch_add(1, Ordering::Relaxed).is_multiple_of(200) {
            let _ = conn.execute(
                "DELETE FROM traces WHERE id NOT IN (SELECT id FROM traces ORDER BY started_at DESC LIMIT ?1)",
                params![MAX_RETAINED_TRACES],
            );
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn finish(
        &self,
        id: &str,
        duration_ms: i64,
        status: &str,
        stop_reason: Option<&str>,
        input_tokens: Option<i64>,
        output_tokens: Option<i64>,
        error: Option<&str>,
    ) {
        let Ok(conn) = self.conn.lock() else {
            return;
        };
        let finished_at = now_iso();
        let _ = conn.execute(
            "UPDATE traces
             SET finished_at = ?2,
                 duration_ms = ?3,
                 status = ?4,
                 stop_reason = ?5,
                 input_tokens = COALESCE(?6, input_tokens),
                 output_tokens = COALESCE(?7, output_tokens),
                 error = ?8
             WHERE id = ?1",
            params![
                id,
                finished_at,
                duration_ms,
                status,
                stop_reason,
                input_tokens,
                output_tokens,
                error.map(|e| kept_error("", e)),
            ],
        );
    }

    /// Forget requests that are older than `age`, and the oldest ones while the file is larger than
    /// `max` bytes. Returns the bytes that are free now.
    pub fn limit(&self, age: chrono::Duration, max: u64) -> u64 {
        // Right after the start, this can still be busy with the same file.
        self.wait_for_cleanup();
        let Ok(conn) = self.conn.lock() else {
            return 0;
        };
        limit(&conn, age, max).unwrap_or_else(|err| {
            tracing::warn!("could not shorten the request history: {err}");
            0
        })
    }

    pub fn rename_session(&self, old_id: &str, new_id: &str) {
        let Ok(conn) = self.conn.lock() else {
            return;
        };
        let _ = conn.execute(
            "UPDATE traces SET session_id = ?2 WHERE session_id = ?1",
            params![old_id, new_id],
        );
    }

    /// A deleted session leaves no words behind. Its turns still count.
    pub fn forget_session(&self, session_id: &str) {
        let Ok(conn) = self.conn.lock() else {
            return;
        };
        let _ = conn.execute(
            "UPDATE traces SET session_id = NULL, error = NULL, payload = 'null',
                    summary = CASE WHEN direction = 'turn' THEN 'deleted session' ELSE method END
             WHERE session_id = ?1",
            params![session_id],
        );
    }

    pub fn list(&self, session_id: Option<&str>, limit: usize) -> Vec<RequestTrace> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
        let cleaned = self.rows_cleaned.load(Ordering::Acquire);
        let limit = limit.clamp(1, 500) as i64;
        let query = if session_id.is_some() {
            "SELECT id, started_at, finished_at, duration_ms, direction, method,
                    session_id, account_id, plugin_id, model, status, stop_reason,
                    input_tokens, output_tokens, summary, error, payload
             FROM traces WHERE session_id = ?1 ORDER BY started_at DESC LIMIT ?2"
        } else {
            "SELECT id, started_at, finished_at, duration_ms, direction, method,
                    session_id, account_id, plugin_id, model, status, stop_reason,
                    input_tokens, output_tokens, summary, error, payload
             FROM traces ORDER BY started_at DESC LIMIT ?1"
        };

        let mut stmt = match conn.prepare(query) {
            Ok(s) => s,
            Err(_) => return Vec::new(),
        };

        let map_row = |row: &rusqlite::Row<'_>| -> rusqlite::Result<RequestTrace> {
            let method: String = row.get(5)?;
            let summary_raw: String = row.get(14)?;
            let error_raw: Option<String> = row.get(15)?;
            let payload_raw: String = row.get(16)?;
            let (summary, error, payload_str) = if cleaned {
                (summary_raw, error_raw, payload_raw)
            } else {
                (
                    mask_keys(&summary_raw),
                    error_raw.map(|e| kept_error(&method, &e)),
                    cleaned_payload(&method, &payload_raw),
                )
            };
            let payload = serde_json::from_str(&payload_str).unwrap_or(Value::Null);
            Ok(RequestTrace {
                id: row.get(0)?,
                started_at: row.get(1)?,
                finished_at: row.get(2)?,
                duration_ms: row.get(3)?,
                direction: row.get(4)?,
                method,
                session_id: row.get(6)?,
                account_id: row.get(7)?,
                plugin_id: row.get(8)?,
                model: row.get(9)?,
                status: row.get(10)?,
                stop_reason: row.get(11)?,
                input_tokens: row.get(12)?,
                output_tokens: row.get(13)?,
                summary,
                error,
                payload,
            })
        };

        let rows = if let Some(sid) = session_id {
            stmt.query_map(params![sid, limit], map_row)
        } else {
            stmt.query_map(params![limit], map_row)
        };

        match rows {
            Ok(iter) => iter.flatten().collect(),
            Err(_) => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db_files_contain(dir: &std::path::Path, needle: &str) -> bool {
        let needle_bytes = needle.as_bytes();
        let Ok(entries) = std::fs::read_dir(dir) else {
            return false;
        };
        for entry in entries.flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if !name.starts_with("traces.db") {
                continue;
            }
            if let Ok(bytes) = std::fs::read(entry.path())
                && bytes.windows(needle_bytes.len()).any(|w| w == needle_bytes)
            {
                return true;
            }
        }
        false
    }

    fn create_old_db(path: &std::path::Path) -> Connection {
        let conn = Connection::open(path).unwrap();
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE traces (
                id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                finished_at TEXT,
                duration_ms INTEGER,
                direction TEXT NOT NULL,
                method TEXT NOT NULL,
                session_id TEXT,
                account_id TEXT,
                plugin_id TEXT,
                model TEXT,
                status TEXT NOT NULL,
                stop_reason TEXT,
                input_tokens INTEGER,
                output_tokens INTEGER,
                summary TEXT NOT NULL,
                error TEXT,
                payload TEXT NOT NULL
            );
            ",
        )
        .unwrap();
        conn
    }

    #[test]
    fn stays_within_its_age_and_size() {
        let dir = tempfile::tempdir().unwrap();
        let store = TraceStore::open(&OmniPaths::new(dir.path())).unwrap();
        let day = |i: i64| (Utc::now() - chrono::Duration::hours(i)).to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        for i in 0..100 {
            store.record(&RequestTrace {
                id: format!("t{i}"),
                started_at: day(i),
                finished_at: None,
                duration_ms: None,
                direction: "turn".into(),
                method: "session/prompt".into(),
                session_id: None,
                account_id: None,
                plugin_id: None,
                model: None,
                status: "ok".into(),
                stop_reason: None,
                input_tokens: None,
                output_tokens: None,
                summary: String::new(),
                error: None,
                payload: json!("x".repeat(50_000)),
            });
        }
        let freed = store.limit(chrono::Duration::hours(72), 50_000_000);
        assert!(freed > 1_000_000, "{freed}");
        assert_eq!(store.list(None, 500).len(), 72);
        store.limit(chrono::Duration::hours(72), 2_000_000);
        let left = store.list(None, 500);
        assert!((30..40).contains(&left.len()), "{}", left.len());
        assert_eq!(left[0].id, "t0");
        assert!(std::fs::metadata(dir.path().join("traces.db")).unwrap().len() < 2_200_000);
    }

    #[test]
    fn kept_params_omits_secrets_prompts_and_mcp_details() {
        let auth = kept_params(Some(&json!({
            "accountId": "acct-1",
            "stepId": "step-1",
            "payload": {
                "api_key": "made-up-key-0123456789",
                "code": "4/0AX4XfWh_made_up_code"
            }
        })));
        let auth_s = auth.to_string();
        assert!(!auth_s.contains("made-up-key-0123456789"));
        assert!(!auth_s.contains("4/0AX4XfWh_made_up_code"));
        assert_eq!(auth["accountId"], "acct-1");

        let prompt = kept_params(Some(&json!({
            "sessionId": "s1",
            "prompt": [
                { "type": "text", "text": "hello world" },
                { "type": "image", "mimeType": "image/png", "data": "QUJDREVGR0hJSktMTU5PUA==" }
            ]
        })));
        assert_eq!(prompt["sessionId"], "s1");
        assert_eq!(prompt["prompt"]["blocks"], 2);
        assert_eq!(prompt["prompt"]["pictures"], 1);
        assert!(!prompt.to_string().contains("QUJDREVGR0hJSktMTU5PUA=="));

        let session_new = kept_params(Some(&json!({
            "cwd": "/tmp/work",
            "systemPrompt": "private system prompt",
            "mcpServers": [
                {
                    "name": "docs",
                    "command": "node",
                    "env": { "API_TOKEN": "made-up-mcp-secret-999" },
                    "headers": { "Authorization": "Bearer made-up-bearer-123456" }
                }
            ],
            "_meta": { "omni": { "models": ["claude/opus"], "systemPrompt": "hidden" } }
        })));
        let new_s = session_new.to_string();
        assert!(new_s.contains("docs"));
        assert!(!new_s.contains("made-up-mcp-secret-999"));
        assert!(!new_s.contains("made-up-bearer-123456"));
        assert!(!new_s.contains("private system prompt"));
        assert!(!new_s.contains("hidden"));

        let sys_cfg = kept_params(Some(&json!({
            "sessionId": "s1",
            "configId": "system_prompt",
            "value": "keep this out"
        })));
        assert!(sys_cfg.get("value").is_none());

        let effort_cfg = kept_params(Some(&json!({
            "sessionId": "s1",
            "configId": "effort",
            "value": "high"
        })));
        assert_eq!(effort_cfg["value"], "high");
    }

    #[test]
    fn mask_keys_handles_prefixes_urls_codes_utf8_and_is_idempotent() {
        let cases = [
            (
                "http://localhost:1455/cb?code=4/0AX4XfWh_abc-123&state=ok",
                "http://localhost:1455/cb?code=[key]&state=ok",
            ),
            (
                "http://localhost:1455/cb?code=4%2F0AX4XfWh_abc&state=ok",
                "http://localhost:1455/cb?code=[key]&state=ok",
            ),
            (
                "Authorization: Bearer made_up_token_0123456789",
                "Authorization: Bearer [key]",
            ),
            (
                "https://alice:made_up_pass@example.com/path",
                "https://[key]@example.com/path",
            ),
            (
                "rejected key sk-proj-0123456789abcdef",
                "rejected key [key]",
            ),
            (
                "错误提示 api_key=made-up-key-0123456789 end",
                "错误提示 api_key=[key] end",
            ),
            (
                "normal email alice@example.com stays",
                "normal email alice@example.com stays",
            ),
        ];
        for (input, expected) in cases {
            let once = mask_keys(input);
            assert_eq!(once, expected, "input: {input}");
            let twice = mask_keys(&once);
            assert_eq!(twice, once, "not idempotent for: {input}");
        }
    }

    #[test]
    fn cleans_old_database_files_and_keeps_turn_rows_and_columns() {
        let dir = tempfile::tempdir().unwrap();
        let paths = OmniPaths::new(dir.path());
        paths.ensure_layout().unwrap();

        let made_up_key = "made-up-key-9876543210";
        let made_up_code = "4/0AX4XfWh_made_up_oauth_code";
        let made_up_action_key = "made-up-action-secret-456789";
        let made_up_mcp_key = "made-up-mcp-header-secret-789";
        let made_up_err_key = "sk-proj-madeup0123456789abcdef";

        {
            let conn = create_old_db(&paths.traces_db());
            // 1. Old auth/submit row with API key and error repeating it
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "t1", "2026-11-25T10:00:00.000Z", "2026-11-25T10:00:01.000Z", 120,
                    "northbound", "_omni/auth/submit", Option::<String>::None, "acct1", "pi", Option::<String>::None,
                    "error", Option::<String>::None, Option::<i64>::None, Option::<i64>::None,
                    "_omni/auth/submit", format!("bad key {made_up_key}"),
                    json!({"accountId":"acct1","stepId":"s1","payload":{"api_key":made_up_key}}).to_string()
                ],
            ).unwrap();
            // 2. Old auth/submit row with OAuth redirect URL code
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "t2", "2026-11-25T10:01:00.000Z", "2026-11-25T10:01:01.000Z", 90,
                    "northbound", "_omni/auth/submit", Option::<String>::None, "acct2", "claude-code", Option::<String>::None,
                    "ok", Option::<String>::None, Option::<i64>::None, Option::<i64>::None,
                    "_omni/auth/submit", Option::<String>::None,
                    json!({"accountId":"acct2","stepId":"s2","payload":{"url":format!("http://localhost:1455/cb?code={made_up_code}&state=x")}}).to_string()
                ],
            ).unwrap();
            // 3. Old run_action row with secret
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "t3", "2026-11-25T10:02:00.000Z", "2026-11-25T10:02:01.000Z", 50,
                    "northbound", "_omni/plugins/run_action", Option::<String>::None, "acct1", "pi", Option::<String>::None,
                    "ok", Option::<String>::None, Option::<i64>::None, Option::<i64>::None,
                    "_omni/plugins/run_action", Option::<String>::None,
                    json!({"pluginId":"pi","actionId":"set_key","payload":{"token":made_up_action_key}}).to_string()
                ],
            ).unwrap();
            // 4. Old session/new with MCP server env & headers
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "t4", "2026-11-25T10:03:00.000Z", "2026-11-25T10:03:01.000Z", 20,
                    "northbound", "session/new", "sess-1", Option::<String>::None, Option::<String>::None, Option::<String>::None,
                    "ok", Option::<String>::None, Option::<i64>::None, Option::<i64>::None,
                    "session/new", Option::<String>::None,
                    json!({"cwd":"/tmp","mcpServers":[{"name":"my-mcp","headers":{"Authorization":format!("Bearer {made_up_mcp_key}")}}]}).to_string()
                ],
            ).unwrap();
            // 5. Turn row with usage metrics (Beetle reads these columns) and an error containing a key prefix
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "t5", "2026-12-29T05:00:00.000Z", "2026-12-29T05:00:02.000Z", 2000,
                    "turn", "session/prompt", "sess-1", "acct1", "claude-code", "claude-sonnet",
                    "ok", "end_turn", 1234i64, 567i64,
                    "hello assistant", format!("upstream rejected {made_up_err_key}"),
                    json!({"turn":0,"target":"acct1/claude-sonnet"}).to_string()
                ],
            ).unwrap();
        }

        // Before opening with the new TraceStore, the made-up secrets exist in raw DB bytes.
        assert!(db_files_contain(dir.path(), made_up_key));
        assert!(db_files_contain(dir.path(), made_up_code));
        assert!(db_files_contain(dir.path(), made_up_action_key));
        assert!(db_files_contain(dir.path(), made_up_mcp_key));
        assert!(db_files_contain(dir.path(), made_up_err_key));

        let store = TraceStore::open(&paths).unwrap();
        store.wait_for_cleanup();

        // After cleanup, none of the made-up secrets remain anywhere in traces.db* files.
        assert!(!db_files_contain(dir.path(), made_up_key));
        assert!(!db_files_contain(dir.path(), made_up_code));
        assert!(!db_files_contain(dir.path(), made_up_action_key));
        assert!(!db_files_contain(dir.path(), made_up_mcp_key));
        assert!(!db_files_contain(dir.path(), made_up_err_key));

        // All rows and Beetle-consumed columns are preserved.
        let traces = store.list(None, 50);
        assert_eq!(traces.len(), 5);
        let turn = traces.iter().find(|t| t.id == "t5").unwrap();
        assert_eq!(turn.direction, "turn");
        assert_eq!(turn.method, "session/prompt");
        assert_eq!(turn.plugin_id.as_deref(), Some("claude-code"));
        assert_eq!(turn.status, "ok");
        assert_eq!(turn.input_tokens, Some(1234));
        assert_eq!(turn.output_tokens, Some(567));
        assert_eq!(turn.summary, "hello assistant");

        // Forget session preserves turn counts/columns while clearing session words & ID.
        store.forget_session("sess-1");
        let after_forget = store.list(None, 50);
        assert_eq!(after_forget.len(), 5);
        let turn_after = after_forget.iter().find(|t| t.id == "t5").unwrap();
        assert!(turn_after.session_id.is_none());
        assert_eq!(turn_after.plugin_id.as_deref(), Some("claude-code"));
        assert_eq!(turn_after.input_tokens, Some(1234));
        assert_eq!(turn_after.output_tokens, Some(567));
        assert_eq!(turn_after.summary, "deleted session");
        assert!(turn_after.error.is_none());
    }

    #[test]
    fn cleans_again_after_an_older_process_writes_or_after_an_interrupted_rewrite() {
        let dir = tempfile::tempdir().unwrap();
        let paths = OmniPaths::new(dir.path());
        paths.ensure_layout().unwrap();

        let store = TraceStore::open(&paths).unwrap();
        store.wait_for_cleanup();
        store.record(&RequestTrace {
            id: "clean-1".into(),
            started_at: now_iso(),
            finished_at: Some(now_iso()),
            duration_ms: Some(10),
            direction: "northbound".into(),
            method: "initialize".into(),
            session_id: None,
            account_id: None,
            plugin_id: None,
            model: None,
            status: "ok".into(),
            stop_reason: None,
            input_tokens: None,
            output_tokens: None,
            summary: "initialize".into(),
            error: None,
            payload: Value::Null,
        });
        drop(store);

        // First reopen marks user_version > 0.
        let store2 = TraceStore::open(&paths).unwrap();
        store2.wait_for_cleanup();
        drop(store2);

        // Simulate an older Omni inserting a secret row directly after user_version was set.
        let late_secret = "made-up-late-secret-555555";
        {
            let conn = Connection::open(paths.traces_db()).unwrap();
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "old-late", "2026-12-29T06:00:00.000Z", "2026-12-29T06:00:01.000Z", 5,
                    "northbound", "_omni/auth/submit", Option::<String>::None, "acct1", "pi", Option::<String>::None,
                    "ok", Option::<String>::None, Option::<i64>::None, Option::<i64>::None,
                    "_omni/auth/submit", Option::<String>::None,
                    json!({"accountId":"acct1","payload":{"api_key":late_secret}}).to_string()
                ],
            ).unwrap();
        }
        assert!(db_files_contain(dir.path(), late_secret));

        // Reopening with the new version detects rowid > user_version and cleans it out of the file.
        let store3 = TraceStore::open(&paths).unwrap();
        store3.wait_for_cleanup();
        assert!(!db_files_contain(dir.path(), late_secret));

        // Simulate a crash after clean_rows set user_version = 0 before rewrite finished:
        // write a secret into a WAL frame, clean only the row without vacuum, leave user_version = 0.
        let crash_secret = "made-up-crash-secret-777777";
        {
            let conn = Connection::open(paths.traces_db()).unwrap();
            conn.execute(
                "INSERT INTO traces VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?17)",
                params![
                    "crash-row", "2026-12-29T06:05:00.000Z", "2026-12-29T06:05:01.000Z", 5,
                    "northbound", "_omni/auth/submit", Option::<String>::None, "acct1", "pi", Option::<String>::None,
                    "ok", Option::<String>::None, Option::<i64>::None, Option::<i64>::None,
                    "_omni/auth/submit", Option::<String>::None,
                    json!({"accountId":"acct1","payload":{"api_key":crash_secret}}).to_string()
                ],
            ).unwrap();
            conn.execute(
                "UPDATE traces SET payload = '{\"accountId\":\"acct1\",\"payload\":\"removed\"}' WHERE id = 'crash-row'",
                [],
            ).unwrap();
            conn.pragma_update(None, "user_version", 0i64).unwrap();
        }
        assert!(db_files_contain(dir.path(), crash_secret));

        let store4 = TraceStore::open(&paths).unwrap();
        store4.wait_for_cleanup();
        assert!(!db_files_contain(dir.path(), crash_secret));
    }
}
