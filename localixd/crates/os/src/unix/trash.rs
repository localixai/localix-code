//! [`Trash`] on Unix. On macOS the person's trash is Finder's: the system's `trash` program
//! (macOS 15 and later) moves an entry there, so Finder can put it back; a home that is not the
//! person the daemon runs as, or a system without that program, has the entry moved into that
//! home's `.Trash`. Elsewhere it is freedesktop.org's (the Trash specification 1.0):
//! `$XDG_DATA_HOME/Trash`, else `~/.local/share/Trash`, the entry under `files/` and a
//! `.trashinfo` under `info/` saying where it was and when, which a file manager reads to put it
//! back.

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs::{self, DirBuilder};
use std::io;
use std::os::unix::fs::DirBuilderExt as _;
use std::path::Path;

use super::Unix;
use crate::trash::Trash;

/// A trash folder: its owner's alone, as the specification asks.
const TRASH_FOLDER: u32 = 0o700;
/// How many entries of one name a trash takes before a delete is refused.
const SAME_NAME: u32 = 1000;

impl Trash for Unix {
    fn trash(path: &Path, env: &BTreeMap<String, String>) -> io::Result<()> {
        fs::symlink_metadata(path)?;
        system::trash(path, env)
    }
}

/// The home `env` names, when it names one.
fn home(env: &BTreeMap<String, String>) -> io::Result<&Path> {
    (env.get("HOME").filter(|home| !home.is_empty()))
        .map(Path::new)
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "no home is named, so no trash"))
}

/// `folder`, made with the folders above it, each its owner's alone when made.
fn made(folder: &Path) -> io::Result<()> {
    let mut builder = DirBuilder::new();
    builder.recursive(true).mode(TRASH_FOLDER).create(folder)
}

/// `path`'s name in a trash, the `n`th of that name: the name itself, then `name.2`, `name.3`…
fn nth(path: &Path, n: u32) -> io::Result<OsString> {
    let name = path.file_name().ok_or_else(|| {
        io::Error::new(
            io::ErrorKind::InvalidInput,
            "a path with no name has no place in a trash",
        )
    })?;
    let mut nth = name.to_os_string();
    if n > 1 {
        nth.push(format!(".{n}"));
    }
    Ok(nth)
}

/// `path` moved into the folder `trash`, under its name or the first `name.N` free there.
#[cfg(target_os = "macos")]
fn into_folder(path: &Path, trash: &Path) -> io::Result<()> {
    made(trash)?;
    for n in 1..=SAME_NAME {
        let at = trash.join(nth(path, n)?);
        if fs::symlink_metadata(&at).is_ok() {
            continue;
        }
        return fs::rename(path, at);
    }
    Err(io::Error::other(
        "the trash holds too many entries of that name",
    ))
}

#[cfg(target_os = "macos")]
mod system {
    use std::collections::BTreeMap;
    use std::io;
    use std::path::Path;
    use std::process::{Command, Stdio};

    /// The system's own program that moves an entry to Finder's trash (macOS 15 and later).
    const PROGRAM: &str = "/usr/bin/trash";

    pub(super) fn trash(path: &Path, env: &BTreeMap<String, String>) -> io::Result<()> {
        let home = super::home(env)?;
        let own = std::env::var_os("HOME").is_some_and(|own| Path::new(&own) == home);
        if !own || !Path::new(PROGRAM).exists() {
            return super::into_folder(path, &home.join(".Trash"));
        }
        let said = Command::new(PROGRAM)
            .arg("--stopOnError")
            .arg(path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .output()?;
        if said.status.success() && std::fs::symlink_metadata(path).is_err() {
            return Ok(());
        }
        let why = String::from_utf8_lossy(&said.stderr);
        Err(io::Error::other(format!(
            "the trash refused it: {}",
            why.trim()
        )))
    }
}

#[cfg(not(target_os = "macos"))]
mod system {
    use std::collections::BTreeMap;
    use std::fs::{self, OpenOptions};
    use std::io::{self, Write as _};
    use std::os::unix::ffi::OsStrExt as _;
    use std::os::unix::fs::OpenOptionsExt as _;
    use std::path::{Path, PathBuf};

    /// A trash's note of an entry: its owner's alone.
    const NOTE: u32 = 0o600;

    pub(super) fn trash(path: &Path, env: &BTreeMap<String, String>) -> io::Result<()> {
        let trash = freedesktop(env)?;
        let (files, info) = (trash.join("files"), trash.join("info"));
        super::made(&files)?;
        super::made(&info)?;
        let note = note(&std::path::absolute(path)?, std::time::SystemTime::now());
        for n in 1..=super::SAME_NAME {
            let name = super::nth(path, n)?;
            let mut info_name = name.clone();
            info_name.push(".trashinfo");
            let at = info.join(info_name);
            let mut file = match OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(NOTE)
                .open(&at)
            {
                Ok(file) => file,
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(error),
            };
            let target = files.join(&name);
            if fs::symlink_metadata(&target).is_ok() {
                drop(file);
                fs::remove_file(&at)?;
                continue;
            }
            let moved = file
                .write_all(note.as_bytes())
                .and_then(|()| fs::rename(path, &target));
            if let Err(error) = moved {
                drop(file);
                let _gone = fs::remove_file(&at);
                return Err(error);
            }
            return Ok(());
        }
        Err(io::Error::other(
            "the trash holds too many entries of that name",
        ))
    }

    /// The `.trashinfo` of an entry that was at `path`, deleted at `when`.
    fn note(path: &Path, when: std::time::SystemTime) -> String {
        let encoded: String = (path.as_os_str().as_bytes().iter())
            .map(|&byte| match byte {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' | b'/' => {
                    char::from(byte).to_string()
                }
                _ => format!("%{byte:02X}"),
            })
            .collect();
        let date = stamp(when);
        format!("[Trash Info]\nPath={encoded}\nDeletionDate={date}\n")
    }

    /// The trash folder `env` names: in `XDG_DATA_HOME` when it is absolute, else in the home's
    /// `.local/share`.
    fn freedesktop(env: &BTreeMap<String, String>) -> io::Result<PathBuf> {
        let data = (env.get("XDG_DATA_HOME"))
            .map(PathBuf::from)
            .filter(|data| data.is_absolute());
        match data {
            Some(data) => Ok(data.join("Trash")),
            None => Ok(super::home(env)?.join(".local").join("share").join("Trash")),
        }
    }

    /// `when` as a `.trashinfo` writes it, `YYYY-MM-DDThh:mm:ss`, in UTC: the daemon reads no time
    /// zone (a file manager shows it hours off at worst; where the entry goes back is exact).
    fn stamp(when: std::time::SystemTime) -> String {
        let seconds =
            (when.duration_since(std::time::UNIX_EPOCH)).map_or(0, |since| since.as_secs());
        let (days, rest) = (seconds / 86_400, seconds % 86_400);
        let (year, month, day) = civil(days);
        let (hour, minute, second) = (rest / 3600, rest % 3600 / 60, rest % 60);
        format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}")
    }

    /// The date `days` after 1970-01-01 in the proleptic Gregorian calendar (H. Hinnant's
    /// `civil_from_days`, for days on or after the epoch).
    const fn civil(days: u64) -> (u64, u64, u64) {
        let z = days + 719_468;
        let era = z / 146_097;
        let doe = z - era * 146_097;
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let day = doy - (153 * mp + 2) / 5 + 1;
        let month = if mp < 10 { mp + 3 } else { mp - 9 };
        let year = yoe + era * 400 + if month <= 2 { 1 } else { 0 };
        (year, month, day)
    }

    #[cfg(test)]
    mod tests {
        use super::{civil, stamp};

        #[test]
        fn a_day_is_its_gregorian_date() {
            assert_eq!(civil(0), (1970, 1, 1));
            assert_eq!(civil(19_723), (2024, 1, 1));
            assert_eq!(civil(19_782), (2024, 2, 29));
            let when = std::time::UNIX_EPOCH + std::time::Duration::from_mins(29_421_390);
            assert_eq!(stamp(when), "2025-12-09T12:30:00");
        }
    }
}

#[cfg(test)]
mod where_it_goes {
    use std::collections::BTreeMap;

    use crate::trash::Trash as _;
    use crate::unix::Unix;

    fn env(pairs: &[(&str, &std::path::Path)]) -> BTreeMap<String, String> {
        let pairs = pairs
            .iter()
            .map(|(name, path)| ((*name).to_owned(), path.display().to_string()));
        pairs.collect()
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn another_homes_entry_goes_into_its_trash_folder_named_apart() {
        let (home, work) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let file = work.path().join("notes.txt");
        for text in ["one", "two"] {
            std::fs::write(&file, text).unwrap();
            Unix::trash(&file, &env(&[("HOME", home.path())])).unwrap();
        }
        let trash = home.path().join(".Trash");
        assert_eq!(
            std::fs::read_to_string(trash.join("notes.txt")).unwrap(),
            "one"
        );
        assert_eq!(
            std::fs::read_to_string(trash.join("notes.txt.2")).unwrap(),
            "two"
        );
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn an_entry_goes_to_the_freedesktop_trash_with_where_it_was() {
        let (data, work) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
        let file = work.path().join("my notes.txt");
        std::fs::write(&file, "one").unwrap();
        Unix::trash(&file, &env(&[("XDG_DATA_HOME", data.path())])).unwrap();
        let trash = data.path().join("Trash");
        assert_eq!(
            std::fs::read_to_string(trash.join("files/my notes.txt")).unwrap(),
            "one"
        );
        let note = std::fs::read_to_string(trash.join("info/my notes.txt.trashinfo")).unwrap();
        let path = std::path::absolute(&file).unwrap().display().to_string();
        assert!(note.starts_with("[Trash Info]\nPath="), "{note}");
        assert!(note.contains(&path.replace(' ', "%20")), "{note}");
        assert!(note.contains("\nDeletionDate=20"), "{note}");
    }
}
