//! What a running turn has so far. The session log gets a turn's answer when the turn ends, so
//! this copy, saved every few seconds, is all that is left of it after a crash or a power cut.

use std::fs::{self, File, OpenOptions};
use std::io::{self, BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::time::Duration;

use fs2::FileExt;
use omni_protocol::{ErrorKind, Event, EventPayload, TurnStopReason};
use serde::{Deserialize, Serialize};

use crate::paths::{ensure_private_dir, set_private_file_perms};
use crate::store::{SessionStore, StoreError};

/// A turn that ends sooner than this never gets a file.
pub(crate) const SAVE_EVERY: Duration = Duration::from_secs(3);

/// The first line of the file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct TurnInfo {
    pub session_id: String,
    pub turn: u64,
    /// The session's next event when this try began. What the log has from here on is this try's.
    pub from_seq: u64,
    pub account_id: String,
    pub plugin_id: String,
    pub model: String,
}

/// Every further line: what is new since the line before.
#[derive(Debug, Default, Serialize, Deserialize)]
pub(crate) struct Progress {
    pub events: Vec<EventPayload>,
    /// The text or thought that was still being written. The next line has it again, or finished.
    pub unfinished: Option<EventPayload>,
}

/// Locked as long as its turn runs, so that another Omni leaves it alone.
#[derive(Debug)]
pub(crate) struct TurnFile {
    path: PathBuf,
    file: File,
}

/// True while any Omni process on this computer runs a longer turn of this session.
pub(crate) fn is_running(turns_dir: &Path, session_id: &str) -> bool {
    File::open(turns_dir.join(format!("{session_id}.jsonl"))).is_ok_and(|file| file.try_lock_shared().is_err())
}

impl TurnFile {
    pub fn create(dir: &Path, info: &TurnInfo) -> io::Result<Self> {
        ensure_private_dir(dir)?;
        let path = dir.join(format!("{}.jsonl", info.session_id));
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        file.try_lock_exclusive()?;
        set_private_file_perms(&path)?;
        file.set_len(0)?;
        let mut new = Self { path, file };
        new.write(info)?;
        Ok(new)
    }

    pub fn add(&mut self, progress: &Progress) -> io::Result<()> {
        self.write(progress)?;
        self.file.sync_data()
    }

    fn write(&mut self, line: &impl Serialize) -> io::Result<()> {
        let mut bytes = serde_json::to_vec(line)?;
        bytes.push(b'\n');
        self.file.write_all(&bytes)
    }

    /// The turn is in the session log now.
    pub fn remove(self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Puts what turns had when Omni was cut off into their sessions.
pub(crate) fn recover_turns(store: &SessionStore) {
    let Ok(entries) = fs::read_dir(store.paths().turns_dir()) else {
        return;
    };
    for path in entries.flatten().map(|entry| entry.path()) {
        let Ok(file) = OpenOptions::new().read(true).append(true).open(&path) else {
            continue;
        };
        if file.try_lock_exclusive().is_err() {
            continue;
        }
        match recover(store, &file) {
            Ok(()) | Err(StoreError::NotFound(_)) => {
                let _ = fs::remove_file(&path);
            }
            Err(err) => tracing::warn!("could not restore a turn that was cut off: {err}"),
        }
    }
}

fn recover(store: &SessionStore, file: &File) -> Result<(), StoreError> {
    // The last line can be half written.
    let mut lines = BufReader::new(file).lines().map_while(Result::ok);
    let Some(info) = lines.next().and_then(|line| serde_json::from_str::<TurnInfo>(&line).ok()) else {
        return Ok(());
    };
    let mut progress = Vec::new();
    let mut unfinished = None;
    for part in lines.map_while(|line| serde_json::from_str::<Progress>(&line).ok()) {
        progress.extend(part.events);
        unfinished = part.unfinished;
    }
    progress.extend(unfinished);

    let mut meta = store.open_session(&info.session_id)?;
    // The end of a turn is written in one go, but a crash can cut that short, too.
    let mut saved = 0;
    for event in store.read_events(&info.session_id, Some(info.from_seq))? {
        match event.payload {
            _ if event.turn > info.turn => return Ok(()),
            EventPayload::TurnEnd { .. } | EventPayload::Error { .. } => return Ok(()),
            EventPayload::User { .. } | EventPayload::Meta { .. } => {}
            _ => saved += 1,
        }
    }
    let ending = [
        EventPayload::Error {
            kind: ErrorKind::Crash,
            message: "Omni was stopped before this turn ended. This is what it had until then.".into(),
            retryable: false,
        },
        EventPayload::TurnEnd { stop_reason: TurnStopReason::Error, usage: None },
    ];
    let events: Vec<Event> = progress
        .into_iter()
        .skip(saved)
        .chain(ending)
        .zip(meta.next_seq..)
        .map(|(payload, seq)| {
            let mut event = Event::new(seq, info.turn, info.session_id.clone(), payload);
            event.account_id = Some(info.account_id.clone());
            event.plugin_id = Some(info.plugin_id.clone());
            event.model = Some(info.model.clone());
            event
        })
        .collect();
    store.append_events_batch(&events)?;
    meta.next_seq += events.len() as u64;
    store.save_meta(&meta)
}

#[cfg(test)]
mod tests {
    use omni_protocol::Block;

    use super::*;
    use crate::OmniPaths;
    use crate::store::NewSession;

    fn text(text: &str) -> EventPayload {
        EventPayload::Text { blocks: vec![Block::text(text)] }
    }

    fn lab() -> (tempfile::TempDir, SessionStore, TurnInfo) {
        let tmp = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(tmp.path()));
        let meta = store
            .create_session(NewSession { cwd: ".".into(), ..Default::default() })
            .unwrap();
        let user = EventPayload::User { message_id: "m".into(), blocks: vec![], injected: false };
        store
            .append_event(&Event::new(meta.next_seq, meta.next_turn, meta.session_id.clone(), user))
            .unwrap();
        let info = TurnInfo {
            session_id: meta.session_id,
            turn: meta.next_turn,
            from_seq: meta.next_seq + 1,
            account_id: "a".into(),
            plugin_id: "mock".into(),
            model: "m".into(),
        };
        (tmp, store, info)
    }

    fn cut_off(store: &SessionStore, info: &TurnInfo) -> TurnFile {
        let mut file = TurnFile::create(&store.paths().turns_dir(), info).unwrap();
        file.add(&Progress { events: vec![], unfinished: Some(text("on")) }).unwrap();
        file.add(&Progress { events: vec![text("one")], unfinished: Some(text("tw")) }).unwrap();
        file.file.write_all(b"{\"events\":[{\"ty").unwrap();
        file
    }

    fn kinds(store: &SessionStore, info: &TurnInfo) -> Vec<String> {
        let events = store.read_events(&info.session_id, None).unwrap();
        let seqs: Vec<u64> = events.iter().map(|e| e.seq).collect();
        assert!(seqs.windows(2).all(|two| two[0] + 1 == two[1]), "{seqs:?}");
        events
            .into_iter()
            .map(|e| match e.payload {
                EventPayload::User { .. } => "user".into(),
                EventPayload::Text { blocks } => match &blocks[0] {
                    Block::Text { text } => text.clone(),
                    other => format!("{other:?}"),
                },
                EventPayload::Error { .. } => "error".into(),
                EventPayload::TurnEnd { .. } => "end".into(),
                other => format!("{other:?}"),
            })
            .collect()
    }

    fn files(store: &SessionStore) -> usize {
        fs::read_dir(store.paths().turns_dir()).unwrap().count()
    }

    #[test]
    fn a_cut_off_turn_is_put_into_its_session_once() {
        let (_tmp, store, info) = lab();
        let running = cut_off(&store, &info);
        recover_turns(&store);
        assert_eq!(kinds(&store, &info), ["user"], "a running turn is left alone");

        drop(running);
        recover_turns(&store);
        recover_turns(&store);
        assert_eq!(kinds(&store, &info), ["user", "one", "tw", "error", "end"]);
        assert_eq!(files(&store), 0);
        assert_eq!(store.load_meta(&info.session_id).unwrap().next_seq, info.from_seq + 4);
    }

    #[test]
    fn what_the_log_already_has_is_not_added_again() {
        let (_tmp, store, info) = lab();
        drop(cut_off(&store, &info));
        let event = |seq, payload| Event::new(seq, info.turn, info.session_id.clone(), payload);
        store.append_event(&event(info.from_seq, text("one"))).unwrap();
        recover_turns(&store);
        assert_eq!(kinds(&store, &info), ["user", "one", "tw", "error", "end"]);

        // The turn ended, and only its file was still there.
        drop(cut_off(&store, &info));
        recover_turns(&store);
        assert_eq!(kinds(&store, &info), ["user", "one", "tw", "error", "end"]);
        assert_eq!(files(&store), 0);
    }

    #[test]
    fn the_file_of_a_deleted_session_is_dropped() {
        let (_tmp, store, info) = lab();
        drop(cut_off(&store, &info));
        store.delete_session(&info.session_id).unwrap();
        recover_turns(&store);
        assert!(store.read_events(&info.session_id, None).is_err());
        assert_eq!(files(&store), 0);
    }
}
