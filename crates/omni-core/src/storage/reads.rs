//! Counts how often old parts of sessions are read again, if `count_reads` is on. It shows whether a
//! profile keeps too much or too little. Only numbers are stored, never what was read.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use omni_protocol::Event;
use serde::{Deserialize, Serialize};

use super::packed::Header;
use super::policy::millis;
use crate::paths::{OmniPaths, atomic_write_private};

#[derive(Debug, Clone, Default)]
pub struct Reads {
    on: Arc<AtomicBool>,
    new: Arc<Mutex<Counts>>,
}

/// Level, then age, then how much.
type Counts = BTreeMap<String, BTreeMap<String, Count>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
struct Count {
    reads: u64,
    events: u64,
}

impl Reads {
    pub fn path(paths: &OmniPaths) -> PathBuf {
        paths.root.join("storage-reads.json")
    }

    pub fn set(&self, on: bool) {
        self.on.store(on, Ordering::Relaxed);
    }

    /// Note that these events were read from a packed file.
    pub fn count(&self, header: &Header, events: &[Event]) {
        if !self.on.load(Ordering::Relaxed) {
            return;
        }
        let now = chrono::Utc::now().timestamp_millis();
        let mut one = Counts::new();
        for event in events {
            let days = (now - millis(&event.at).unwrap_or(now)) / 86_400_000;
            let age = match days {
                ..1 => "up to 1 day",
                1..3 => "1 to 3 days",
                3..7 => "3 to 7 days",
                7..30 => "7 to 30 days",
                _ => "over 30 days",
            };
            let level = one.entry(header.level_at(event.seq).name().into()).or_default();
            let count = level.entry(age.into()).or_default();
            *count = Count { reads: 1, events: count.events + 1 };
        }
        add(&mut self.new.lock().unwrap_or_else(|e| e.into_inner()), one);
    }

    /// Add what was counted since the last time to the file.
    pub fn save(&self, paths: &OmniPaths) {
        let new = std::mem::take(&mut *self.new.lock().unwrap_or_else(|e| e.into_inner()));
        if new.is_empty() {
            return;
        }
        let path = Self::path(paths);
        let mut all: Counts = std::fs::read(&path)
            .ok()
            .and_then(|raw| serde_json::from_slice(&raw).ok())
            .unwrap_or_default();
        add(&mut all, new);
        if let Ok(bytes) = serde_json::to_vec_pretty(&all) {
            let _ = atomic_write_private(&path, &bytes);
        }
    }
}

fn add(all: &mut Counts, new: Counts) {
    for (level, ages) in new {
        let level = all.entry(level).or_default();
        for (age, count) in ages {
            let sum = level.entry(age).or_default();
            sum.reads += count.reads;
            sum.events += count.events;
        }
    }
}
