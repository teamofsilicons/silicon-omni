//! Moves the older part of one session into its packed file, and cuts what is due.

use std::borrow::Cow;
use std::collections::{BTreeSet, HashSet};
use std::fs::{self, File};
use std::io::{self, BufRead, BufReader, Read, Seek, SeekFrom, Write};

use omni_protocol::{Event, SessionMeta, SessionStorage, StorageLevel};
use serde::Deserialize;
use tempfile::NamedTempFile;

use super::levels::{plan, reduce};
use super::packed::{self, Header, TMP_PREFIX, Writer};
use super::policy::{Policy, millis};
use crate::store::{SessionStore, StoreError, event_blob_ids, hold_exclusive};

/// What counts for one session now.
pub struct Rules<'a> {
    pub policy: &'a Policy,
    /// Milliseconds since 1970.
    pub now: i64,
    /// Events from before this time are only compressed.
    pub keep_before: Option<i64>,
    /// Cut everything that is due now. Otherwise the work is saved up for a while.
    pub exact: bool,
    /// Only find out what would happen.
    pub dry_run: bool,
    /// False once the settings are other ones than these. Asked right before anything is replaced.
    pub still: &'a dyn Fn() -> bool,
}

/// What became of a session.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Shrunk {
    /// Bytes on disk.
    pub before: u64,
    pub after: u64,
    /// When something is due again, in milliseconds since 1970.
    pub next: i64,
    /// Nothing is left, and the session itself can go.
    pub gone: bool,
    /// Pictures that this session does not need any more.
    pub blobs: HashSet<String>,
}

#[derive(Deserialize)]
struct Line<'a> {
    seq: u64,
    #[serde(borrow)]
    at: Cow<'a, str>,
    #[serde(borrow, rename = "type")]
    kind: Cow<'a, str>,
}

/// One event as the plan needs it.
struct Known {
    seq: u64,
    starts: bool,
    at: i64,
}

impl SessionStore {
    /// Shrink one session to what the rules leave of it. Events that a turn adds meanwhile win:
    /// then nothing changes, and the next round tries again.
    pub fn shrink(&self, meta: &SessionMeta, rules: &Rules) -> Result<Shrunk, StoreError> {
        let id = &meta.session_id;
        let (plain, packed) = (self.paths().session_log(id), self.paths().session_packed(id));
        let Some((mut log, old)) = self.snapshot(id)? else {
            return Err(StoreError::NotFound(id.clone()));
        };
        let old_size = fs::metadata(&packed).map_or(0, |md| md.len());
        let before = log.metadata()?.len() + old_size;
        let mut result = Shrunk { before, after: before, next: i64::MAX, ..Default::default() };

        let mut events: Vec<Known> = Vec::new();
        if old.is_some() {
            each_line(packed::open_lines(&packed)?, |line, _| know(line, &mut events))
                .map_err(|e| corrupt(&packed, e))?;
        }
        let old = old.unwrap_or_else(|| Header::new([0; 6]));
        let first_plain = events.len();
        each_line(BufReader::new(&log), |line, _| know(line, &mut events))
            .map_err(|e| corrupt(&plain, e))?;
        // Left over from a crash between the two writes.
        let mut at = 0;
        events.retain(|known| {
            at += 1;
            at <= first_plain || known.seq > old.through
        });
        // Two processes have written at the same time. Cutting such a log could lose something.
        if events.windows(2).any(|two| two[0].seq >= two[1].seq) {
            return Ok(result);
        }

        let nothing = SessionStorage::default();
        let storage = meta.storage.as_ref().unwrap_or(&nothing);
        let kept = rules
            .keep_before
            .and_then(|time| events.iter().rev().find(|known| known.at < time))
            .map_or(0, |known| known.seq);
        let quiet_since = events.last().map_or(0, |known| known.at);
        let end = if quiet_since > 0 { quiet_since } else { millis(&meta.updated_at).unwrap_or(i64::MAX) };
        let policy = rules.policy.for_session(meta.storage.as_ref());
        let due: Vec<_> = events
            .iter()
            .map(|known| {
                let mut due = policy.due(storage, end, known.at, rules.exact);
                if known.seq <= kept {
                    // Only the first step loses nothing. An event that would be cut is packed then.
                    due = [due.iter().min().copied().unwrap_or(i64::MAX), i64::MAX, i64::MAX, i64::MAX, i64::MAX, i64::MAX];
                }
                (known.seq, known.starts, due)
            })
            .collect();
        if events.is_empty() {
            let due = policy.due(storage, end, end, rules.exact)[5];
            result.gone = due <= rules.now && kept == 0;
            result.next = due;
            return Ok(result);
        }
        // A provider that has this conversation open gets later events from this history.
        let seen = meta.bindings.values().map(|b| b.synced_seq).min().unwrap_or(u64::MAX);
        let plan = plan(&due, kept, &old.reach, rules.now, seen);
        result.next = plan.next;
        let mut header = Header::new(plan.reach);
        header.kept = kept;
        if header.reach == old.reach && (header.kept >= old.kept || old.reach[1] == 0) {
            return Ok(result);
        }

        // Two passes: the events as they are now, run by run, and what is left of them.
        let mut out = Output { writer: Writer::new(&self.paths().sessions_dir())?, blobs: BTreeSet::new(), lines: 0 };
        let mut dropped = HashSet::new();
        let mut run: Vec<Event> = Vec::new();
        let mut run_level = StorageLevel::Full;
        let mut rest = 0;
        {
            let mut take = |line: &[u8], end: u64, from_plain: bool| -> io::Result<()> {
                let known: Line = parse(line)?;
                if from_plain && known.seq <= old.through {
                    rest = end;
                    return Ok(());
                }
                if known.seq > header.through {
                    return Ok(());
                }
                if from_plain {
                    rest = end;
                }
                let level = header.level_at(known.seq);
                let unchanged = level <= StorageLevel::Packed || (!from_plain && old.level_at(known.seq) == level);
                // A summary stands for everything before it, so it is made in one go.
                let ends = level != run_level || unchanged || (known.kind == "user" && level != StorageLevel::Summary);
                if ends {
                    out.events(reduce(std::mem::take(&mut run), run_level))?;
                    run_level = level;
                }
                if has_blob(line) {
                    event_blob_ids(&parse::<Event>(line)?, &mut dropped);
                }
                if unchanged && level != StorageLevel::Summary {
                    out.raw(line)?;
                } else {
                    run.push(parse(line)?);
                }
                Ok(())
            };
            if old.through > 0 {
                each_line(packed::open_lines(&packed)?, |line, end| take(line, end, false))
                    .map_err(|e| corrupt(&packed, e))?;
            }
            log.seek(SeekFrom::Start(0))?;
            each_line(BufReader::new(&log), |line, end| take(line, end, true))
                .map_err(|e| corrupt(&plain, e))?;
        }
        out.events(reduce(run, run_level))?;
        let left = out.lines;
        header.blobs = out.blobs;
        let new = out.writer.finish(&header, &self.paths().sessions_dir())?;

        let size = log.metadata()?.len();
        result.after = new.as_file().metadata()?.len() + size.saturating_sub(rest);
        result.gone = left == 0 && rest == size;
        dropped.retain(|id| !header.blobs.contains(id));
        if !dropped.is_empty() {
            log.seek(SeekFrom::Start(rest))?;
            let mut still = HashSet::new();
            each_line(BufReader::new(&log), |line, _| {
                if has_blob(line) {
                    event_blob_ids(&parse::<Event>(line)?, &mut still);
                }
                Ok(())
            })
            .map_err(|e| corrupt(&plain, e))?;
            dropped.retain(|id| !still.contains(id));
        }
        result.blobs = dropped;
        if rules.dry_run {
            return Ok(result);
        }

        // The new end of the plain file, if its start has moved into the packed one.
        let tail = if rest > 0 {
            log.seek(SeekFrom::Start(rest))?;
            let mut tail = NamedTempFile::with_prefix_in(TMP_PREFIX, self.paths().sessions_dir())?;
            io::copy(&mut log.try_clone()?.take(size - rest), &mut tail)?;
            tail.flush()?;
            tail.as_file().sync_all()?;
            Some(tail)
        } else {
            None
        };
        drop(log);

        let _blobs = self.lock_blobs();
        let held = hold_exclusive(&plain)?;
        // Somebody may have pinned it meanwhile, or chosen another profile.
        let unchanged = (rules.still)()
            && self.load_meta(id).is_ok_and(|now| now.storage == meta.storage)
            && held.as_ref().is_some_and(|log| log.metadata().is_ok_and(|md| md.len() == size))
            && fs::metadata(&packed).map_or(0, |md| md.len()) == old_size
            && packed::read_header(&packed)?.unwrap_or_else(|| Header::new([0; 6])) == old;
        if !unchanged {
            return Ok(Shrunk { before, after: before, next: rules.now, ..Default::default() });
        }
        // In this order: until the plain file is replaced, its start is ignored.
        new.persist(&packed).map_err(|e| e.error)?;
        if let Some(tail) = tail {
            tail.persist(&plain).map_err(|e| e.error)?;
        }
        File::open(self.paths().sessions_dir())?.sync_all()?;
        Ok(result)
    }

    /// Turn a packed session back into a plain one, for an older Omni. What was cut stays cut.
    pub fn unpack(&self, session_id: &str) -> Result<bool, StoreError> {
        let packed = self.paths().session_packed(session_id);
        if !packed.exists() {
            return Ok(false);
        }
        let plain = self.paths().session_log(session_id);
        if !plain.exists() {
            drop(fs::OpenOptions::new().create(true).append(true).open(&plain)?);
        }
        let _blobs = self.lock_blobs();
        let events = self.read_events(session_id, None)?;
        let held = hold_exclusive(&plain)?;
        let mut out = NamedTempFile::with_prefix_in(TMP_PREFIX, self.paths().sessions_dir())?;
        for event in &events {
            serde_json::to_writer(&mut out, event)?;
            out.write_all(b"\n")?;
        }
        // Between reading and holding, a turn may have added something.
        let last = events.last().map_or(0, |e| e.seq);
        let through = packed::read_header(&packed)?.map_or(0, |h| h.through);
        if let Some(log) = &held {
            each_line(BufReader::new(log), |line, _| {
                if parse::<Line>(line)?.seq > last.max(through) {
                    out.write_all(line)?;
                    out.write_all(b"\n")?;
                }
                Ok(())
            })?;
        }
        out.as_file().sync_all()?;
        out.persist(&plain).map_err(|e| e.error)?;
        fs::remove_file(&packed)?;
        Ok(true)
    }
}

struct Output {
    writer: Writer,
    blobs: BTreeSet<String>,
    lines: usize,
}

impl Output {
    fn raw(&mut self, line: &[u8]) -> io::Result<()> {
        if has_blob(line) {
            let mut ids = HashSet::new();
            event_blob_ids(&parse::<Event>(line)?, &mut ids);
            self.blobs.extend(ids);
        }
        self.lines += 1;
        self.writer.line(line)
    }

    fn events(&mut self, events: Vec<Event>) -> io::Result<()> {
        for event in events {
            self.raw(&serde_json::to_vec(&event)?)?;
        }
        Ok(())
    }
}

fn know(line: &[u8], events: &mut Vec<Known>) -> io::Result<()> {
    let line: Line = parse(line)?;
    // Without a readable time, an event counts as old as the one before it, and is never due if
    // there is none.
    let at = millis(&line.at).or(events.last().map(|known| known.at)).unwrap_or(i64::MAX);
    events.push(Known { seq: line.seq, starts: line.kind == "user", at });
    Ok(())
}

fn parse<'a, T: Deserialize<'a>>(line: &'a [u8]) -> io::Result<T> {
    serde_json::from_slice(line).map_err(|e| io::Error::new(io::ErrorKind::InvalidData, e))
}

fn has_blob(line: &[u8]) -> bool {
    const KEY: &[u8] = b"\"blob_id\"";
    line.windows(KEY.len()).any(|part| part == KEY)
}

/// Call `found` with every complete line and the position after it. Half a line at the end is
/// left alone: opening the session repairs it.
fn each_line(
    mut reader: impl BufRead,
    mut found: impl FnMut(&[u8], u64) -> io::Result<()>,
) -> io::Result<()> {
    let mut line = Vec::new();
    let mut end = 0;
    loop {
        line.clear();
        end += reader.read_until(b'\n', &mut line)? as u64;
        if line.pop() != Some(b'\n') {
            return Ok(());
        }
        if !line.trim_ascii().is_empty() {
            found(&line, end)?;
        }
    }
}

fn corrupt(path: &std::path::Path, err: io::Error) -> StoreError {
    StoreError::Io(io::Error::new(err.kind(), format!("{}: {err}", path.display())))
}

#[cfg(test)]
mod tests {
    use omni_protocol::{AccountBinding, Block, EventPayload, SessionRole, ToolKind, ToolStatus};
    use serde_json::json;

    use super::*;
    use crate::paths::OmniPaths;
    use crate::storage::policy::StorageConfig;
    use crate::store::NewSession;

    const HOUR: i64 = 3_600_000;
    const DAY: i64 = 24 * HOUR;
    const START: i64 = 1_800_000_000_000;

    fn time(ms: i64) -> String {
        chrono::DateTime::from_timestamp_millis(ms).unwrap().to_rfc3339()
    }

    /// One message a day: prompt, command, a long result with a picture, answer.
    fn day(store: &SessionStore, id: &str, day: u64) -> Vec<Event> {
        let picture = store.put_blob(format!("picture {day}").as_bytes()).unwrap();
        let payloads = [
            EventPayload::User { message_id: "m".into(), blocks: vec![Block::text(format!("ask {day}"))], injected: false },
            EventPayload::ToolCall {
                call_id: "c".into(), name: "bash".into(), kind: ToolKind::Execute, input: json!({"command": "ls"}), locations: vec![],
            },
            EventPayload::ToolResult {
                call_id: "c".into(), name: "bash".into(), status: ToolStatus::Completed, diff: None, is_error: false,
                output: vec![
                    Block::text(format!("{day}").repeat(20_000)),
                    Block::Image { mime_type: "image/png".into(), blob_id: Some(picture), data: None },
                ],
            },
            EventPayload::Text { blocks: vec![Block::text(format!("answer {day}"))] },
        ];
        payloads
            .into_iter()
            .enumerate()
            .map(|(i, payload)| {
                let mut event = Event::new(day * 4 + i as u64 + 1, day, id, payload);
                event.at = time(START + day as i64 * DAY + i as i64);
                event
            })
            .collect()
    }

    struct Bed {
        _dir: tempfile::TempDir,
        store: SessionStore,
        meta: SessionMeta,
        policy: Policy,
    }

    /// Ten days of work, looked at on the tenth.
    fn bed() -> Bed {
        let dir = tempfile::tempdir().unwrap();
        let store = SessionStore::new(OmniPaths::new(dir.path()));
        let mut meta = store
            .create_session(NewSession { session_id: Some("s".into()), cwd: "/w".into(), ..Default::default() })
            .unwrap();
        for one in 0..10 {
            store.append_events_batch(&day(&store, "s", one)).unwrap();
        }
        meta.next_seq = 41;
        meta.next_turn = 10;
        store.save_meta(&meta).unwrap();
        Bed { _dir: dir, store, meta, policy: StorageConfig::default().policy().unwrap() }
    }

    impl Bed {
        fn rules(&self, days: i64) -> Rules<'_> {
            Rules { policy: &self.policy, now: START + days * DAY + HOUR, keep_before: None, exact: true, dry_run: false, still: &|| true }
        }

        fn shrink(&self, days: i64) -> Shrunk {
            self.store.shrink(&self.meta, &self.rules(days)).unwrap()
        }

        fn events(&self) -> Vec<Event> {
            self.store.read_events("s", None).unwrap()
        }

        fn size(&self) -> u64 {
            let len = |path| fs::metadata(path).map_or(0, |md| md.len());
            len(self.store.paths().session_log("s")) + len(self.store.paths().session_packed("s"))
        }

        fn header(&self) -> Header {
            packed::read_header(&self.store.paths().session_packed("s")).unwrap().unwrap()
        }

        fn plain_lines(&self) -> usize {
            fs::read_to_string(self.store.paths().session_log("s")).unwrap().lines().count()
        }
    }

    fn seqs(events: &[Event]) -> Vec<u64> {
        events.iter().map(|e| e.seq).collect()
    }

    fn words(events: &[Event]) -> Vec<String> {
        events
            .iter()
            .filter_map(|e| match &e.payload {
                EventPayload::User { blocks, .. } | EventPayload::Text { blocks } => match &blocks[0] {
                    Block::Text { text } => Some(text.clone()),
                    _ => None,
                },
                _ => None,
            })
            .collect()
    }

    #[test]
    fn old_parts_shrink_and_every_word_stays() {
        let bed = bed();
        let whole = bed.events();
        let dry = bed.store.shrink(&bed.meta, &Rules { dry_run: true, ..bed.rules(9) }).unwrap();
        assert_eq!(bed.events(), whole);
        assert!(!bed.store.paths().session_packed("s").exists());

        let out = bed.shrink(9);
        assert_eq!(out, dry, "a dry run says what will happen");
        assert_eq!((out.before, out.after), (dry.before, bed.size()));
        assert!(out.after * 4 < out.before, "{out:?}");
        assert_eq!(bed.header().reach, [36, 36, 28, 12, 0, 0]);
        assert_eq!(bed.plain_lines(), 4);

        let now = bed.events();
        assert_eq!(words(&now), words(&whole));
        assert_eq!(now[now.len() - 4..], whole[36..], "today is untouched");
        assert_eq!(seqs(&now[..9]), [1, 2, 4, 5, 6, 8, 9, 10, 12], "a talk has no results");
        // Nine old days: their pictures are gone, today's is not.
        assert_eq!(out.blobs.len(), 9);
        bed.store.prune_blobs(out.blobs);
        assert_eq!(fs::read_dir(bed.store.paths().blobs_dir()).unwrap().count(), 1);

        let again = bed.shrink(9);
        assert_eq!((again.before, again.after), (out.after, out.after), "nothing to do");
        assert_eq!(again.next, out.next);
        bed.shrink(100);
        assert_eq!(bed.header().reach, [40, 40, 40, 40, 0, 0]);
        assert_eq!(words(&bed.events()), words(&whole));
        assert_eq!(bed.plain_lines(), 0);
    }

    #[test]
    fn a_shrunk_session_goes_on() {
        let bed = bed();
        bed.shrink(100);
        let mut meta = bed.store.open_session("s").unwrap();
        assert_eq!((meta.next_seq, meta.next_turn), (41, 10));
        // Metadata that is behind does not give a number away twice.
        meta.next_seq = 3;
        bed.store.save_meta(&meta).unwrap();
        assert_eq!(bed.store.open_session("s").unwrap().next_seq, 41);

        bed.store.append_events_batch(&day(&bed.store, "s", 10)).unwrap();
        for since in [None, Some(0), Some(1), Some(40), Some(41), Some(43), Some(99)] {
            let expected: Vec<_> = bed.events().into_iter().filter(|e| Some(e.seq) >= since).collect();
            assert_eq!(bed.store.read_events("s", since).unwrap(), expected, "{since:?}");
        }
        bed.shrink(100);
        assert_eq!(words(&bed.events()).len(), 22);
    }

    #[test]
    fn packing_loses_nothing_and_unpacks() {
        let mut bed = bed();
        bed.policy = StorageConfig { profile: Some("complete".into()), ..Default::default() }.policy().unwrap();
        let whole = bed.events();
        let out = bed.shrink(100);
        assert!(out.after * 10 < out.before);
        assert!(out.blobs.is_empty());
        assert_eq!(bed.events(), whole);
        assert!(bed.store.unpack("s").unwrap());
        assert_eq!(bed.plain_lines(), 40);
        assert_eq!(bed.events(), whole);
        assert!(!bed.store.unpack("s").unwrap());
    }

    #[test]
    fn a_crash_between_the_two_files_shows_nothing_twice() {
        let bed = bed();
        let log = bed.store.paths().session_log("s");
        let before = fs::read(&log).unwrap();
        bed.shrink(9);
        let after = bed.events();
        fs::write(&log, &before).unwrap();
        assert_eq!(bed.events(), after);
        assert_eq!(bed.store.read_events("s", Some(30)).unwrap(), after.iter().filter(|e| e.seq >= 30).cloned().collect::<Vec<_>>());
        bed.shrink(10);
        assert_eq!(bed.plain_lines(), 0, "the next round puts it right");
        assert_eq!(words(&bed.events()).len(), 20);
    }

    #[test]
    fn what_a_provider_still_needs_and_what_is_new_stays() {
        let mut bed = bed();
        bed.meta.bindings.insert("a".into(), AccountBinding { synced_seq: 8, ..binding() });
        bed.shrink(100);
        assert_eq!(bed.header().reach, [40, 8, 8, 8, 0, 0]);
        bed.meta.bindings.clear();
        bed.shrink(100);
        assert_eq!(bed.header().reach, [40, 40, 40, 40, 0, 0]);
    }

    fn binding() -> AccountBinding {
        serde_json::from_value(json!({
            "accountId": "a", "pluginId": "mock", "nativeSessionId": "n", "syncedSeq": 0, "updatedAt": time(START),
        }))
        .unwrap()
    }

    #[test]
    fn events_from_before_the_clean_up_can_be_left_alone() {
        let bed = bed();
        let whole = bed.events();
        let rules = Rules { keep_before: Some(START + 4 * DAY), ..bed.rules(100) };
        bed.store.shrink(&bed.meta, &rules).unwrap();
        assert_eq!(bed.header().kept, 16);
        assert_eq!(bed.events()[..16], whole[..16]);
        assert_eq!(bed.events().len(), 16 + 6 * 3);
        // Later the past may be cut too.
        bed.shrink(100);
        assert_eq!(bed.events().len(), 30);
    }

    #[test]
    fn a_finished_job_is_deleted_as_a_whole() {
        let mut bed = bed();
        bed.meta.storage = Some(SessionStorage { role: SessionRole::Job, ..Default::default() });
        bed.store.save_meta(&bed.meta).unwrap();
        let out = bed.shrink(10);
        assert_eq!((bed.header().reach[3], out.gone), (40, false));
        assert!(bed.shrink(17).gone);
        assert_eq!(bed.events(), []);
        assert_eq!(bed.store.open_session("s").unwrap().next_seq, 41);

        let mut empty = bed.store.create_session(NewSession { session_id: Some("e".into()), ..Default::default() }).unwrap();
        empty.updated_at = time(START);
        assert!(!bed.store.shrink(&empty, &bed.rules(100)).unwrap().gone, "a main session stays");
        empty.storage = bed.meta.storage.clone();
        assert!(!bed.store.shrink(&empty, &bed.rules(3)).unwrap().gone);
        assert!(bed.store.shrink(&empty, &bed.rules(8)).unwrap().gone);
    }

    #[test]
    fn a_long_conversation_loses_its_old_end() {
        let mut bed = bed();
        bed.policy = StorageConfig { profile: Some("ephemeral".into()), ..Default::default() }.policy().unwrap();
        let out = bed.shrink(35);
        assert!(!out.gone);
        assert_eq!(bed.header().reach, [40, 40, 40, 40, 24, 24]);
        assert_eq!(words(&bed.events())[0], "ask 6");
        assert!(bed.shrink(60).gone);
    }

    #[test]
    fn rename_fork_and_delete_take_the_packed_part_along() {
        let bed = bed();
        let blobs = bed.shrink(9).blobs;
        bed.store.prune_blobs(blobs);
        let before = bed.events();
        let same = |id: &str, events: &[Event]| {
            let mut now = bed.store.read_events(id, None).unwrap();
            assert!(now.iter().all(|e| e.session_id == id));
            now.iter_mut().for_each(|e| e.session_id = "s".into());
            assert_eq!(now, events);
        };

        for name in ["S", "t"] {
            let old = if name == "S" { "s" } else { "S" };
            bed.store.rename_session_id(old, name).unwrap();
            assert!(bed.store.read_events("t", None).is_ok() == (name == "t"));
            same(name, &before);
        }
        let whole = bed.store.fork_session("t", Some("f".into()), None, None, None, None).unwrap();
        assert_eq!(whole.next_seq, 41);
        same("f", &before);
        let part = bed.store.fork_session("t", Some("p".into()), Some(8), None, None, None).unwrap();
        assert_eq!((part.next_seq, part.next_turn), (9, 2));
        same("p", &before[..6]);

        bed.store.delete_session("t").unwrap();
        same("f", &before);
        let files = || fs::read_dir(bed.store.paths().sessions_dir()).unwrap().count();
        assert_eq!(fs::read_dir(bed.store.paths().blobs_dir()).unwrap().count(), 1, "the fork shows it");
        bed.store.delete_session("f").unwrap();
        assert_eq!(fs::read_dir(bed.store.paths().blobs_dir()).unwrap().count(), 0);
        bed.store.delete_session("p").unwrap();
        assert_eq!(files(), 0);
    }

    #[test]
    fn a_packed_picture_is_not_deleted_with_another_session() {
        let mut bed = bed();
        bed.policy = StorageConfig { profile: Some("complete".into()), ..Default::default() }.policy().unwrap();
        bed.store.fork_session("s", Some("f".into()), None, None, None, None).unwrap();
        bed.shrink(100);
        assert_eq!(bed.header().blobs.len(), 10);
        bed.store.delete_session("f").unwrap();
        assert_eq!(fs::read_dir(bed.store.paths().blobs_dir()).unwrap().count(), 10);
        let old = bed.store.old_blobs(std::time::SystemTime::now() + std::time::Duration::from_secs(1));
        assert_eq!((old.len(), bed.store.prune_blobs(old)), (10, 0));
    }

    #[test]
    fn a_change_of_mind_during_the_work_counts() {
        let bed = bed();
        let whole = bed.events();
        let other_settings = Rules { still: &|| false, ..bed.rules(100) };
        assert_eq!(bed.store.shrink(&bed.meta, &other_settings).unwrap().after, bed.size());
        let mut pinned = bed.meta.clone();
        pinned.storage = Some(SessionStorage { pin: true, ..Default::default() });
        bed.store.save_storage(&pinned).unwrap();
        bed.shrink(100);
        assert_eq!(bed.events(), whole);
        assert!(!bed.store.paths().session_packed("s").exists());
    }

    #[test]
    fn numbers_that_are_taken_are_not_written_again() {
        let bed = bed();
        bed.shrink(9);
        // Another process still believes that the session ends at 20.
        let mut late = day(&bed.store, "s", 5);
        assert!(bed.store.is_ahead("s", 21).unwrap() && !bed.store.is_ahead("s", 41).unwrap());
        let err = bed.store.append_events_batch(&late).unwrap_err();
        assert!(matches!(err, StoreError::Outdated(_)), "{err}");
        // Behind the packed part, both stay readable, and nothing is cut from then on.
        late = day(&bed.store, "s", 9);
        bed.store.append_events_batch(&late).unwrap();
        let both = bed.events();
        bed.shrink(100);
        assert_eq!(bed.events(), both);
        assert_eq!(bed.plain_lines(), 8);
    }

    #[test]
    fn a_picture_on_its_way_to_the_packed_file_is_not_unused() {
        let mut bed = bed();
        bed.policy = StorageConfig { profile: Some("complete".into()), ..Default::default() }.policy().unwrap();
        let ids: Vec<String> = (0..30).map(|i| format!("p{i}")).collect();
        for id in &ids {
            bed.store.fork_session("s", Some(id.clone()), None, None, None, None).unwrap();
        }
        bed.store.delete_session("s").unwrap();
        let later = std::time::SystemTime::now() + std::time::Duration::from_secs(1);
        std::thread::scope(|scope| {
            let looking = scope.spawn(|| {
                for _ in 0..30 {
                    assert_eq!(bed.store.prune_blobs(bed.store.old_blobs(later)), 0);
                }
            });
            for id in &ids {
                let meta = bed.store.load_meta(id).unwrap();
                bed.store.shrink(&meta, &bed.rules(100)).unwrap();
                bed.store.unpack(id).unwrap();
            }
            looking.join().unwrap();
        });
        assert_eq!(fs::read_dir(bed.store.paths().blobs_dir()).unwrap().count(), 10);
    }

    #[test]
    fn a_damaged_session_is_left_as_it_is() {
        let bed = bed();
        let log = bed.store.paths().session_log("s");
        let mut raw = fs::read(&log).unwrap();
        raw.extend(b"{\"seq\":41,\"tu");
        fs::write(&log, &raw).unwrap();
        bed.shrink(9);
        assert!(fs::read_to_string(&log).unwrap().ends_with("{\"seq\":41,\"tu"), "half a line is not judged");

        raw.extend(b"\n");
        fs::write(&log, &raw).unwrap();
        fs::remove_file(bed.store.paths().session_packed("s")).unwrap();
        let err = bed.store.shrink(&bed.meta, &bed.rules(9)).unwrap_err().to_string();
        assert!(err.contains("s.jsonl"), "{err}");
        assert_eq!(fs::read(&log).unwrap(), raw);
        assert_eq!(fs::read_dir(bed.store.paths().sessions_dir()).unwrap().count(), 2);
    }

    /// Four writers and a reader against constant shrinking: nothing is lost or seen twice.
    #[test]
    fn a_turn_that_writes_meanwhile_wins() {
        let bed = bed();
        let done = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                for one in 10..60 {
                    for event in day(&bed.store, "s", one) {
                        bed.store.append_event(&event).unwrap();
                    }
                }
                done.store(true, std::sync::atomic::Ordering::SeqCst);
            });
            scope.spawn(|| {
                // Another program, with its own idea of the session.
                let other = SessionStore::new(bed.store.paths().clone());
                let mut last = 0;
                while !done.load(std::sync::atomic::Ordering::SeqCst) {
                    let seqs = seqs(&other.read_events("s", None).unwrap());
                    assert!(seqs.is_sorted_by(|a, b| a < b), "{seqs:?}");
                    assert!(*seqs.last().unwrap() >= last);
                    last = *seqs.last().unwrap();
                }
            });
            let mut days = 5;
            while !done.load(std::sync::atomic::Ordering::SeqCst) {
                bed.shrink(days);
                days += 1;
            }
        });
        bed.shrink(1000);
        let expected: Vec<_> = (0..60).flat_map(|i| [format!("ask {i}"), format!("answer {i}")]).collect();
        assert_eq!(words(&bed.events()), expected);
    }
}
