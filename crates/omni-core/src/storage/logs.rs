//! Keeps running logs within their limits: Omni's own, its request history, and what providers
//! write into an account's folder.

use std::fs::{self, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::time::{Duration, SystemTime};

use rusqlite::{Connection, OpenFlags};

use super::layout::{self, Found};
use super::policy::millis;

/// A file that somebody may be writing right now is never deleted.
const IN_USE: Duration = Duration::from_secs(3600);

/// Delete provider logs that are older than `age`, then the oldest ones until the rest fits into
/// `budget` bytes. One file that is large on its own keeps its end. Returns the bytes freed.
pub fn limit_files(mut files: Vec<Found>, now: SystemTime, age: Duration, budget: u64, dry_run: bool) -> u64 {
    let unchanged = |file: &Found| now.duration_since(file.changed).unwrap_or_default();
    files.sort_by_key(|file| std::cmp::Reverse(file.changed));
    let (mut kept, mut freed) = (0, 0);
    for file in files {
        let fits = kept + file.bytes <= budget;
        if unchanged(&file) < age && fits {
            kept += file.bytes;
            continue;
        }
        if unchanged(&file) >= IN_USE {
            if dry_run || layout::remove(&file.path).is_ok() {
                freed += file.bytes;
            }
        } else if !fits && file.bytes > budget / 4 && file.path.is_file() {
            let cut = if dry_run { Ok(file.bytes - budget / 8) } else { keep_end(&file.path, budget / 8, 0) };
            let cut = cut.unwrap_or(0);
            freed += cut;
            kept += file.bytes - cut;
        } else {
            kept += file.bytes;
        }
    }
    freed
}

/// Keep the end of a log that a program has open for appending: at most `max` bytes, and no line
/// from before `since`. The file itself stays, because that program goes on writing to it.
pub fn keep_end(path: &Path, max: u64, since: i64) -> io::Result<u64> {
    let mut file = OpenOptions::new().read(true).append(true).open(path)?;
    let size = file.metadata()?.len();
    let start = size.saturating_sub(max);
    file.seek(SeekFrom::Start(start))?;
    let mut end = Vec::new();
    file.read_to_end(&mut end)?;
    let mut from = 0;
    if start > 0 {
        from = end.iter().position(|b| *b == b'\n').map_or(end.len(), |at| at + 1);
    }
    let mut untimed = from;
    while from < end.len() {
        let line = &end[from..];
        let len = line.iter().position(|b| *b == b'\n').map_or(line.len(), |at| at + 1);
        // A line without a time belongs to the one before it.
        let time = time_of(&line[..len]);
        if time.is_some_and(|time| time >= since) || since <= 0 {
            break;
        }
        from += len;
        if time.is_some() {
            untimed = from;
        }
    }
    // Unless it is at the end: a crash message has no time. The file says when it was written.
    let written = file.metadata()?.modified()?.duration_since(SystemTime::UNIX_EPOCH).unwrap_or_default();
    if from == end.len() && written.as_millis() as i64 >= since {
        from = untimed;
    }
    let gone = start + from as u64;
    // Not for a few lines: this runs every hour.
    if gone * 8 < size {
        return Ok(0);
    }
    file.set_len(0)?;
    file.write_all(&end[from..])?;
    Ok(gone)
}

/// The time a log line starts with, also behind the codes that colour it.
fn time_of(line: &[u8]) -> Option<i64> {
    let line = std::str::from_utf8(line).ok()?;
    let line = match line.strip_prefix('\u{1b}') {
        Some(rest) => rest.split_once('m')?.1,
        None => line,
    };
    millis(line.split([' ', '\u{1b}']).next()?)
}

/// Give back the space of deleted rows. SQLite keeps it in the file otherwise. For Codex, whose own
/// log is a table, also delete the rows older than `before`, in milliseconds since 1970.
pub fn tidy_database(path: &Path, before: i64) -> rusqlite::Result<u64> {
    let size = || {
        let len = |name: &str| fs::metadata(format!("{}{name}", path.display())).map_or(0, |md| md.len());
        len("") + len("-wal")
    };
    let was = size();
    if was < 1_000_000 {
        return Ok(0);
    }
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    // The provider goes first: if it is busy, the next round is soon enough.
    conn.busy_timeout(Duration::from_millis(500))?;
    let is_log: bool = conn.query_row(
        "SELECT COUNT(*) = 1 FROM pragma_table_info('logs') WHERE name = 'ts' AND type = 'INTEGER'",
        [],
        |row| row.get(0),
    )?;
    if is_log && layout::name_of(path).starts_with("logs_") {
        // In small steps, so that nobody waits long.
        while conn.execute(
            "DELETE FROM logs WHERE rowid IN (SELECT rowid FROM logs WHERE ts < ?1 LIMIT 2000)",
            [before / 1000],
        )? > 0
        {}
    }
    let number = |pragma: &str| conn.query_row(pragma, [], |row| row.get::<_, i64>(0));
    if number("PRAGMA auto_vacuum")? == 2 {
        while number("PRAGMA freelist_count")? > 0 {
            let before = number("PRAGMA freelist_count")?;
            conn.execute_batch("PRAGMA incremental_vacuum(2000)")?;
            if number("PRAGMA freelist_count")? >= before {
                break;
            }
        }
    }
    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
    Ok(was.saturating_sub(size()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const DAY: Duration = Duration::from_secs(86_400);

    fn file(dir: &Path, name: &str, bytes: usize, age: Duration) -> Found {
        let path = dir.join(name);
        fs::write(&path, vec![b'x'; bytes]).unwrap();
        let changed = SystemTime::now() - age;
        fs::File::open(&path).unwrap().set_modified(changed).unwrap();
        Found { path, id: None, bytes: bytes as u64, changed }
    }

    #[test]
    fn old_logs_go_first_and_new_ones_stay_within_the_limit() {
        let dir = tempfile::tempdir().unwrap();
        let hour = Duration::from_secs(3600);
        let files = vec![
            file(dir.path(), "old", 10, DAY * 4),
            file(dir.path(), "day2", 600, DAY * 2),
            file(dir.path(), "day1", 600, DAY),
            file(dir.path(), "now", 300, hour / 2),
        ];
        let names = || {
            let mut names: Vec<_> = fs::read_dir(dir.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
            names.sort();
            names
        };
        assert_eq!(limit_files(files.clone(), SystemTime::now(), DAY * 3, 1000, true), 610);
        assert_eq!(names().len(), 4);
        assert_eq!(limit_files(files, SystemTime::now(), DAY * 3, 1000, false), 610);
        assert_eq!(names(), ["day1", "now"]);
    }

    #[test]
    fn a_log_in_use_keeps_its_file_and_its_end() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("daemon.log");
        let line = |day: u32, text: &str| format!("\u{1b}[2m2026-12-{day:02}T10:00:00.000000Z\u{1b}[0m {text}\n");
        let text: String = [line(1, "old"), "  its second line\n".into(), line(30, "new"), "  more\n".into()].concat();
        fs::write(&path, &text).unwrap();
        let mut writer = OpenOptions::new().append(true).open(&path).unwrap();
        let gone = keep_end(&path, 1000, millis("2026-12-29T00:00:00Z").unwrap()).unwrap();
        assert_eq!(gone as usize, line(1, "old").len() + "  its second line\n".len());
        writer.write_all(b"after\n").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), format!("{}  more\nafter\n", line(30, "new")));

        fs::write(&path, "0123456789\n".repeat(100)).unwrap();
        assert_eq!(keep_end(&path, 100, 0).unwrap(), 1100 - 99);
        assert_eq!(fs::read_to_string(&path).unwrap(), "0123456789\n".repeat(9));
        assert_eq!(keep_end(&path, 98, 0).unwrap(), 0, "not worth it");
    }

    #[test]
    fn a_crash_message_without_a_time_stays_as_long_as_it_is_new() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("daemon.stderr.log");
        let old = "2020-01-01T10:00:00.000000Z fine\n".repeat(20);
        fs::write(&path, format!("{old}thread panicked at a.rs:1\nit broke\n")).unwrap();
        let now = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_millis() as i64;
        let since = now - 3 * DAY.as_millis() as i64;
        assert_eq!(keep_end(&path, 100_000, since).unwrap() as usize, old.len());
        assert_eq!(fs::read_to_string(&path).unwrap(), "thread panicked at a.rs:1\nit broke\n");
        assert_eq!(keep_end(&path, 100_000, since).unwrap(), 0);
        fs::File::open(&path).unwrap().set_modified(SystemTime::now() - 4 * DAY).unwrap();
        keep_end(&path, 100_000, since).unwrap();
        assert_eq!(fs::metadata(&path).unwrap().len(), 0);
    }

    #[test]
    fn a_database_gives_its_space_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("logs_2.sqlite");
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "PRAGMA auto_vacuum = 2; PRAGMA journal_mode = WAL;
             CREATE TABLE logs (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, body TEXT);
             WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 9000)
             INSERT INTO logs (ts, body) SELECT i, hex(zeroblob(400)) FROM n;",
        )
        .unwrap();
        let freed = tidy_database(&path, 8_000_000).unwrap();
        assert!(freed > 6_000_000, "{freed}");
        let left: i64 = conn.query_row("SELECT COUNT(*) FROM logs", [], |row| row.get(0)).unwrap();
        assert_eq!(left, 1001);
        assert!(fs::metadata(&path).unwrap().len() < 2_000_000);

        let other = dir.path().join("broken.sqlite");
        fs::write(&other, vec![b'?'; 2_000_000]).unwrap();
        assert!(tidy_database(&other, 0).is_err());
        assert_eq!(fs::metadata(&other).unwrap().len(), 2_000_000);
    }
}
