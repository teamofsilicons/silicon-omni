//! SQLite WAL trace store for inspecting requests, turns, and provider switches in the dashboard.

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use rusqlite::{Connection, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;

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

#[derive(Clone)]
pub struct TraceStore {
    conn: Arc<Mutex<Connection>>,
    writes: Arc<AtomicU64>,
}

impl TraceStore {
    pub fn open(paths: &OmniPaths) -> Result<Self, rusqlite::Error> {
        let _ = paths.ensure_layout();
        let db_path = paths.traces_db();
        let conn = Connection::open(&db_path)?;
        let _ = set_private_file_perms(&db_path);
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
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
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            writes: Arc::new(AtomicU64::new(0)),
        })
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
                trace.summary,
                trace.error,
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
                error,
            ],
        );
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

    pub fn list(&self, session_id: Option<&str>, limit: usize) -> Vec<RequestTrace> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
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
            let payload_raw: String = row.get(16)?;
            let payload = serde_json::from_str(&payload_raw).unwrap_or(Value::Null);
            Ok(RequestTrace {
                id: row.get(0)?,
                started_at: row.get(1)?,
                finished_at: row.get(2)?,
                duration_ms: row.get(3)?,
                direction: row.get(4)?,
                method: row.get(5)?,
                session_id: row.get(6)?,
                account_id: row.get(7)?,
                plugin_id: row.get(8)?,
                model: row.get(9)?,
                status: row.get(10)?,
                stop_reason: row.get(11)?,
                input_tokens: row.get(12)?,
                output_tokens: row.get(13)?,
                summary: row.get(14)?,
                error: row.get(15)?,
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
