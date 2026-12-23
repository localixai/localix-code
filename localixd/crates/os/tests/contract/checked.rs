//! [`CheckedPaths`]: a file is reached by its real path alone. The end of a path is never followed on
//! any system; a link before it is refused where the system can say so (Unix).

use std::ffi::OsStr;
use std::fs;
use std::io::{ErrorKind, Read as _, Write as _};
use std::path::{Path, PathBuf};

use localixd_os::{CheckedPaths as _, EntryKind, Native, Places as _, PrivateFiles as _};

/// The real path of a test's folder, as a checked path is.
pub(crate) fn real(path: &Path) -> PathBuf {
    Native::real(path).unwrap()
}

#[test]
fn a_regular_file_is_opened_and_a_link_or_a_folder_is_not_one() {
    let dir = tempfile::tempdir().unwrap();
    let dir = real(dir.path());
    let file = dir.join("plain.txt");
    fs::write(&file, b"hello").unwrap();
    let (mut opened, meta) = Native::open_file(&file).unwrap().unwrap();
    assert_eq!(meta.len(), 5);
    let mut text = String::new();
    opened.read_to_string(&mut text).unwrap();
    assert_eq!(text, "hello");
    assert!(Native::open_file(&dir).unwrap().is_none());
    Native::link_folder(&dir, &dir.join("dir-link")).unwrap();
    assert!(Native::open_file(&dir.join("dir-link")).unwrap().is_none());
    #[cfg(unix)]
    {
        let link = dir.join("link.txt");
        std::os::unix::fs::symlink(&file, &link).unwrap();
        assert!(Native::open_file(&link).unwrap().is_none());
        let fifo = dir.join("pipe");
        let made = std::process::Command::new("mkfifo").arg(&fifo).status();
        assert!(made.unwrap().success());
        assert!(Native::open_file(&fifo).unwrap().is_none());
    }
    let missing = Native::open_file(&dir.join("missing")).unwrap_err();
    assert_eq!(missing.kind(), ErrorKind::NotFound);
}

#[test]
fn a_folder_lists_its_entries_as_they_are() {
    let dir = tempfile::tempdir().unwrap();
    let dir = real(dir.path());
    fs::write(dir.join("a.txt"), "four").unwrap();
    fs::create_dir(dir.join("src")).unwrap();
    Native::link_folder(&dir.join("src"), &dir.join("to-src")).unwrap();
    let (mut entries, found) = Native::list(&dir, 10).unwrap();
    entries.sort_by(|a, b| a.name.cmp(&b.name));
    let seen: Vec<(&OsStr, EntryKind)> = (entries.iter())
        .map(|entry| (entry.name.as_os_str(), entry.kind))
        .collect();
    let expected = [
        (OsStr::new("a.txt"), EntryKind::File),
        (OsStr::new("src"), EntryKind::Folder),
        (OsStr::new("to-src"), EntryKind::Link),
    ];
    assert_eq!((seen.as_slice(), found), (expected.as_slice(), 3));
    assert_eq!(entries[0].len, 4);
    let written = fs::metadata(dir.join("a.txt")).unwrap().modified().unwrap();
    let since = written.duration_since(std::time::UNIX_EPOCH).unwrap();
    assert_eq!(entries[0].modified, since);
    let (some, found) = Native::list(&dir, 1).unwrap();
    assert_eq!((some.len(), found), (1, 3), "the rest is counted");
    assert!(Native::list(&dir.join("a.txt"), 10).is_err());
}

#[test]
fn an_entry_is_made_only_where_nothing_is_and_removed_as_itself() {
    let dir = tempfile::tempdir().unwrap();
    let dir = real(dir.path());
    let file = dir.join("f");
    let mut made = Native::new_file(&file, Native::ORDINARY).unwrap();
    made.write_all(b"new").unwrap();
    drop(made);
    let taken = Native::new_file(&file, Native::ORDINARY).unwrap_err();
    assert_eq!(taken.kind(), ErrorKind::AlreadyExists);
    let folder = dir.join("d");
    Native::new_folder(&folder).unwrap();
    let taken = Native::new_folder(&folder).unwrap_err();
    assert_eq!(taken.kind(), ErrorKind::AlreadyExists);
    let missing = Native::new_folder(&dir.join("gone").join("d")).unwrap_err();
    assert_eq!(missing.kind(), ErrorKind::NotFound);

    fs::write(folder.join("g"), "old").unwrap();
    Native::move_over(&file, &folder.join("g")).unwrap();
    assert_eq!(fs::read(folder.join("g")).unwrap(), b"new");
    assert!(Native::remove_folder(&folder).is_err(), "it is not empty");
    fs::create_dir(folder.join("deep")).unwrap();
    Native::link_folder(&dir, &folder.join("deep").join("up")).unwrap();
    fs::write(dir.join("kept"), "kept").unwrap();
    Native::remove_all(&folder).unwrap();
    assert!(!folder.exists());
    assert_eq!(fs::read(dir.join("kept")).unwrap(), b"kept");

    Native::link_folder(&dir, &dir.join("link")).unwrap();
    Native::remove_file(&dir.join("link")).unwrap();
    assert!(dir.join("kept").exists() && !dir.join("link").exists());
}

/// Each call by a path with a link before its end: refused, and what the link leads to as it was.
#[cfg(unix)]
#[test]
#[expect(
    clippy::cognitive_complexity,
    reason = "over the limit when the lint came (2026-12-23); split when it next changes"
)]
fn no_call_goes_through_a_link_on_the_way() {
    let dir = tempfile::tempdir().unwrap();
    let dir = real(dir.path());
    let theirs = dir.join("theirs");
    fs::create_dir_all(theirs.join("d")).unwrap();
    fs::write(theirs.join("f"), "theirs").unwrap();
    std::os::unix::fs::symlink("f", theirs.join("l")).unwrap();
    fs::write(dir.join("mine"), "mine").unwrap();
    std::os::unix::fs::symlink("theirs", dir.join("way")).unwrap();
    let way = dir.join("way");
    assert!(Native::open_file(&way.join("f")).is_err());
    assert!(Native::list(&way, 10).is_err());
    assert!(Native::list(&way.join("d"), 10).is_err());
    assert!(Native::new_file(&way.join("n"), Native::ORDINARY).is_err());
    assert!(Native::new_folder(&way.join("n")).is_err());
    assert!(Native::read_link(&way.join("l")).is_err());
    assert!(Native::new_link(Path::new("f"), &way.join("n"), &dir, 0).is_err());
    assert!(Native::move_over(&dir.join("mine"), &way.join("f")).is_err());
    assert!(Native::move_new(&dir.join("mine"), &way.join("n")).is_err());
    assert!(Native::move_new(&way.join("f"), &dir.join("got")).is_err());
    assert!(Native::remove_file(&way.join("f")).is_err());
    assert!(Native::remove_folder(&way.join("d")).is_err());
    assert!(Native::remove_all(&way.join("d")).is_err());
    assert_eq!(fs::read(theirs.join("f")).unwrap(), b"theirs");
    let (left, _) = Native::list(&theirs, 10).unwrap();
    assert_eq!(left.len(), 3);
}
