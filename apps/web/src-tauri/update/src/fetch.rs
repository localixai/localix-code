//! A [`Download`] fetched into a folder, once: over HTTP into a `.part` file (taken up again where it
//! stopped when the server allows a range), told as it comes, never past its published size, checked
//! against its SHA-256 and only then given its name. A file kept under its name is taken again only
//! while its digest is the one pinned now: two pins may share a name (a test channel's `app.apk`), and
//! one kept for the older is removed and fetched anew.
//!
//! One try, on the caller's thread: what it could not do is told as a [`Fault`], by what would mend it.
//! [`patient`](super::patient) tries again until the file is here.

use std::error::Error;
use std::fmt;
use std::fs;
use std::io::{self, Read, Write as _};
use std::path::{Path, PathBuf};
use std::time::Duration;

use sha2::{Digest, Sha256};

use super::Download;

/// How long the network may be silent, at any point of a download somebody waits for, before the try
/// ends.
pub const SILENCE: Duration = Duration::from_secs(30);

/// Why a try ended without the file.
#[derive(Debug)]
pub enum Fault {
    /// Nothing came, or no more of it, or the server cannot answer now: another try may do.
    Offline(String),
    /// The server answered that it will not give the file: its status, and what was asked for.
    Refused(u16, String),
    /// What came is not the file published; none of it is kept.
    Differs(String),
    /// The phone's storage refused it.
    Disk(io::Error),
    /// Who listens ended it.
    Ended(io::Error),
}

impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Offline(why) | Self::Differs(why) => f.write_str(why),
            Self::Refused(status, file) => {
                write!(f, "could not download {file}: the server answered {status}")
            }
            Self::Disk(error) | Self::Ended(error) => error.fmt(f),
        }
    }
}

impl Error for Fault {}

impl From<io::Error> for Fault {
    fn from(error: io::Error) -> Self {
        Self::Disk(error)
    }
}

impl From<Fault> for io::Error {
    fn from(fault: Fault) -> Self {
        match fault {
            Fault::Disk(error) | Fault::Ended(error) => error,
            Fault::Differs(why) => Self::new(io::ErrorKind::InvalidData, why),
            Fault::Offline(_) | Fault::Refused(..) => Self::other(fault.to_string()),
        }
    }
}

/// The SHA-256 of a file, in lower-case hex.
pub fn sha256_of(path: &Path) -> io::Result<String> {
    let mut file = fs::File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

fn part_of(download: &Download, into: &Path) -> PathBuf {
    into.join(format!("{}.part", download.file()))
}

/// The bytes of `download` already in `into`, whole or in part.
pub fn held(download: &Download, into: &Path) -> u64 {
    let size = |path: &Path| fs::metadata(path).map(|meta| meta.len());
    size(&into.join(download.file()))
        .or_else(|_| size(&part_of(download, into)))
        .map_or(0, |bytes| bytes.min(download.size))
}

/// Gives the finished `.part` its name when its digest is the pinned one; else removes it.
fn settle(part: &Path, download: &Download, into: &Path) -> Result<PathBuf, Fault> {
    let got = match sha256_of(part) {
        // A phone short of room clears an app's cache, a file being written among it.
        Err(error) if error.kind() == io::ErrorKind::NotFound => {
            return Err(Fault::Offline(format!(
                "{} was cleared before it was whole",
                download.file()
            )));
        }
        got => got?,
    };
    if got != download.sha256 {
        return Err(not_it(
            part,
            download,
            "did not match its published checksum",
        ));
    }
    let kept = into.join(download.file());
    fs::rename(part, &kept)?;
    Ok(kept)
}

/// The fault of a file that is not the one published, its `part` removed.
fn not_it(part: &Path, download: &Download, why: &str) -> Fault {
    match fs::remove_file(part) {
        Err(error) if error.kind() != io::ErrorKind::NotFound => Fault::Disk(error),
        _ => Fault::Differs(format!("{} {why}", download.file())),
    }
}

/// The file of `download` kept in `cache`, when its digest is the pinned one; one that differs (kept
/// for an earlier pin of the same name) is removed.
pub fn kept(download: &Download, cache: &Path) -> io::Result<Option<PathBuf>> {
    let kept = cache.join(download.file());
    if !kept.exists() {
        return Ok(None);
    }
    if sha256_of(&kept)? == download.sha256 {
        return Ok(Some(kept));
    }
    fs::remove_file(&kept)?;
    Ok(None)
}

/// Asks for `download` from its byte `held` on: the answer, and whether it goes on from there (a
/// server that knows no ranges answers with the whole). The network may be silent for `silence`.
fn ask(
    download: &Download,
    held: u64,
    silence: Duration,
) -> Result<(ureq::Body, bool), ureq::Error> {
    let config = ureq::Agent::config_builder()
        .timeout_resolve(Some(silence))
        .timeout_connect(Some(silence))
        .timeout_recv_response(Some(silence))
        .timeout_per_read(Some(silence))
        .build();
    let mut request = ureq::Agent::new_with_config(config).get(&*download.url);
    if held > 0 {
        request = request.header("Range", &format!("bytes={held}-"));
    }
    let response = request.call()?;
    let resumed = response.status().as_u16() == 206;
    Ok((response.into_body(), resumed))
}

/// What a request that gave no file says: a status that passes (a busy or a broken server) and
/// anything the network did are worth another try; the part held is worth none when the server has
/// nothing from its end on.
fn unanswered(error: &ureq::Error, part: &Path, download: &Download) -> Fault {
    match error {
        ureq::Error::StatusCode(416) => not_it(part, download, "is smaller than published"),
        ureq::Error::StatusCode(status @ 400..500) if !matches!(status, 408 | 425 | 429) => {
            Fault::Refused(*status, download.file().to_owned())
        }
        _ => Fault::Offline(format!("could not download {}: {error}", download.file())),
    }
}

/// Fetches `download` into `cache` unless it is there, telling `seen` the bytes held and the whole
/// before each is written; an error it gives ends the download with nothing written after it, to be
/// taken up again from there. A network silent for `silence` ends the try.
pub fn fetch(
    download: &Download,
    cache: &Path,
    silence: Duration,
    seen: &mut dyn FnMut(u64, u64) -> io::Result<()>,
) -> Result<PathBuf, Fault> {
    let size = download.size;
    let mut seen = |have| seen(have, size).map_err(Fault::Ended);
    if let Some(kept) = kept(download, cache)? {
        seen(size)?;
        return Ok(kept);
    }
    fs::create_dir_all(cache)?;
    let part = part_of(download, cache);
    let held = fs::metadata(&part).map_or(0, |meta| meta.len());
    if held >= size {
        return settle(&part, download, cache);
    }
    let (body, resumed) =
        ask(download, held, silence).map_err(|error| unanswered(&error, &part, download))?;
    let mut have = if resumed { held } else { 0 };
    // Said before anything is read, when the server says it at all.
    match body.content_length().map(|coming| have + coming) {
        Some(whole) if whole > size => {
            return Err(not_it(&part, download, "is larger than published"));
        }
        Some(whole) if whole < size => {
            return Err(not_it(&part, download, "is smaller than published"));
        }
        _ => {}
    }
    let mut file = fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resumed)
        .truncate(!resumed)
        .open(&part)?;
    let mut body = body.into_reader();
    let mut buf = vec![0u8; 128 * 1024];
    loop {
        let n = body.read(&mut buf).map_err(|error| {
            Fault::Offline(format!("could not download {}: {error}", download.file()))
        })?;
        if n == 0 {
            break;
        }
        have += n as u64;
        if have > size {
            drop(file);
            return Err(not_it(&part, download, "is larger than published"));
        }
        seen(have)?;
        file.write_all(&buf[..n])?;
    }
    if have < size {
        return Err(Fault::Offline(format!(
            "{} stopped coming before its end",
            download.file()
        )));
    }
    file.sync_all()?;
    drop(file);
    seen(have)?;
    settle(&part, download, cache)
}

/// A share in thousandths, so progress is told only when it moves visibly.
pub fn per_mille(done: u64, of: u64) -> u32 {
    if of == 0 {
        return 0;
    }
    let thousandths = u128::from(done.min(of)) * 1000 / u128::from(of);
    u32::try_from(thousandths).unwrap_or(1000)
}

#[cfg(test)]
#[path = "fetch_tests.rs"]
mod tests;
