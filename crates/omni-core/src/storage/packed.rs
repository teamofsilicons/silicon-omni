//! `sessions/<id>.jsonl.zst`: the older part of a session, compressed and possibly cut.
//!
//! The newer part stays in `<id>.jsonl`, where events are appended. The packed file starts with a
//! line that says how far it reaches, in a zstd frame of its own so that reading it costs next to
//! nothing. The events follow, one JSON line each, as in the plain file. The file is never changed
//! in place: a new one replaces it.

use std::collections::BTreeSet;
use std::fs::File;
use std::io::{self, BufRead, BufReader, Seek, SeekFrom, Write};
use std::path::Path;

use omni_protocol::StorageLevel;
use serde::{Deserialize, Serialize};
use tempfile::NamedTempFile;

use super::levels::Reach;

const VERSION: u32 = 1;
/// Fast enough to pack 700 MB in seconds. Higher levels save little on logs.
const COMPRESSION: i32 = 9;

/// Starts the name of a file that was not finished. Nobody reads those.
pub const TMP_PREFIX: &str = ".packing-";

/// The first line of a packed file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
pub struct Header {
    omni: String,
    version: u32,
    /// Every event up to and including this number is in this file, or gone. If the plain file
    /// still has some of them, a crash came between the two writes, and this file counts.
    pub through: u64,
    /// How far each level of [`StorageLevel::STEPS`] reaches.
    pub reach: Reach,
    /// Events up to this number are only compressed, whatever `reach` says: they are older than
    /// Omni's clean-up here, and the setting is to leave those alone.
    #[serde(default)]
    pub kept: u64,
    /// Pictures the events in this file point to.
    #[serde(default)]
    pub blobs: BTreeSet<String>,
}

impl Header {
    pub fn new(reach: Reach) -> Self {
        Self {
            omni: "history".into(),
            version: VERSION,
            through: reach.iter().copied().max().unwrap_or(0),
            reach,
            kept: 0,
            blobs: BTreeSet::new(),
        }
    }

    pub fn level_at(&self, seq: u64) -> StorageLevel {
        let level = super::levels::level_at(&self.reach, seq);
        if seq <= self.kept { level.min(StorageLevel::Packed) } else { level }
    }
}

/// The first line of the file at `path`. `None` if there is no such file.
pub fn read_header(path: &Path) -> io::Result<Option<Header>> {
    let file = match File::open(path) {
        Ok(file) => file,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err),
    };
    let mut line = String::new();
    BufReader::new(zstd::Decoder::new(file)?.single_frame()).read_line(&mut line)?;
    let header: Header = serde_json::from_str(&line).map_err(|_| wrong(path, "is damaged"))?;
    if header.omni != "history" || header.version > VERSION {
        return Err(wrong(path, "was written by a newer Omni"));
    }
    Ok(Some(header))
}

/// The lines after the header.
pub fn open_lines(path: &Path) -> io::Result<impl BufRead + use<>> {
    let mut reader = BufReader::with_capacity(256 * 1024, zstd::Decoder::new(File::open(path)?)?);
    reader.read_until(b'\n', &mut Vec::new())?;
    Ok(reader)
}

/// Collects the events of a new packed file. The header names the pictures in them, so it is written
/// last and put in front.
pub struct Writer {
    body: zstd::Encoder<'static, File>,
}

impl Writer {
    /// `dir` must have room for the file.
    pub fn new(dir: &Path) -> io::Result<Self> {
        let mut body = zstd::Encoder::new(tempfile::tempfile_in(dir)?, COMPRESSION)?;
        body.include_checksum(true)?;
        Ok(Self { body })
    }

    pub fn line(&mut self, line: &[u8]) -> io::Result<()> {
        self.body.write_all(line)?;
        self.body.write_all(b"\n")
    }

    /// The whole file, on disk but still without its name, in the folder it belongs to.
    pub fn finish(self, header: &Header, dir: &Path) -> io::Result<NamedTempFile> {
        let mut body = self.body.finish()?;
        body.seek(SeekFrom::Start(0))?;
        let mut first = zstd::Encoder::new(NamedTempFile::with_prefix_in(TMP_PREFIX, dir)?, COMPRESSION)?;
        serde_json::to_writer(&mut first, header)?;
        first.write_all(b"\n")?;
        let mut file = first.finish()?;
        io::copy(&mut body, &mut file)?;
        file.as_file().sync_all()?;
        Ok(file)
    }
}

fn wrong(path: &Path, what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, format!("{} {what}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_header_is_read_without_the_events() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.jsonl.zst");
        assert_eq!(read_header(&path).unwrap(), None);

        let mut header = Header::new([9, 7, 0, 0, 0, 0]);
        header.blobs.insert("ab".into());
        let mut writer = Writer::new(dir.path()).unwrap();
        let lines: Vec<String> = (0..5000).map(|i| format!("{{\"seq\":{i}}}")).collect();
        for line in &lines {
            writer.line(line.as_bytes()).unwrap();
        }
        writer.finish(&header, dir.path()).unwrap().persist(&path).unwrap();

        assert_eq!(read_header(&path).unwrap(), Some(header.clone()));
        assert_eq!((header.through, header.level_at(7)), (9, StorageLevel::Trimmed));
        header.kept = 5;
        assert_eq!(header.level_at(5), StorageLevel::Packed);
        let read: Vec<String> = open_lines(&path).unwrap().lines().map(Result::unwrap).collect();
        assert_eq!(read, lines);

        // Half a file is an error, not a short conversation.
        let bytes = std::fs::read(&path).unwrap();
        std::fs::write(&path, &bytes[..bytes.len() - 20]).unwrap();
        assert!(read_header(&path).unwrap().is_some());
        assert!(open_lines(&path).unwrap().lines().any(|line| line.is_err()));
    }

    #[test]
    fn a_newer_or_damaged_file_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("s.jsonl.zst");
        let mut header = Header::new([1; 6]);
        header.version = VERSION + 1;
        Writer::new(dir.path()).unwrap().finish(&header, dir.path()).unwrap().persist(&path).unwrap();
        assert!(read_header(&path).unwrap_err().to_string().contains("newer Omni"));
        std::fs::write(&path, b"not packed").unwrap();
        assert!(read_header(&path).is_err());
    }
}
