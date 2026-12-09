//! Tests of `files::text`: a file held as an editor holds it and written back as the disk had
//! it, its stamp, and (through the tests' stand-in for localixd) what is never read as text, a
//! write only over the version it names, and a change on disk told from the editor's own save.

use super::{LARGEST, Shape, Stamp, Unread, Unwritten, held, written};
use crate::files::ops::Files as _;
use crate::files::ops::disk::OnDisk;
use crate::testing::Scratch;

fn stamp() -> Stamp {
    Stamp::new(3, "0123456789abcdef0011".into())
}

#[test]
fn a_file_is_held_with_plain_line_ends_and_written_back_as_the_disk_had_it() {
    let held = held("\u{feff}one\r\ntwo\r\n".into(), stamp());
    assert_eq!(held.text, "one\ntwo\n");
    assert_eq!(
        held.shape,
        Shape {
            crlf: true,
            bom: true
        }
    );
    assert_eq!(
        written("one\ntwo\nthree\n", held.shape),
        "\u{feff}one\r\ntwo\r\nthree\r\n"
    );
}

#[test]
fn a_plain_file_keeps_its_line_ends_and_its_missing_last_one() {
    let held = held("fn main() {}\n// é\nlast".into(), stamp());
    assert_eq!(held.text, "fn main() {}\n// é\nlast");
    assert_eq!(held.shape, Shape::default());
    assert_eq!(written(&held.text, held.shape), "fn main() {}\n// é\nlast");
}

#[test]
fn a_stamp_names_its_bytes_and_a_draft_keeps_them_short() {
    let one = stamp();
    assert_eq!(one.bytes(), (3, 0x0123_4567_89ab_cdef));
    assert!(one.same_bytes(&Stamp::new(3, "0123456789abcdef0011".into())));
    assert!(!one.same_bytes(&Stamp::new(3, "0123456789abcdef0012".into())));
    assert_eq!(Stamp::new(0, "short".into()).bytes(), (0, 0));
}

#[test]
fn what_is_not_text_is_not_read_as_text() {
    let dir = Scratch::new();
    assert!(matches!(OnDisk.read(dir.path(), "none"), Err(Unread::Gone)));
    dir.file("sub/a.txt", "");
    assert!(matches!(
        OnDisk.read(dir.path(), "sub"),
        Err(Unread::Folder)
    ));
    dir.file("a.bin", b"\x7fELF\0\0\0");
    assert!(matches!(
        OnDisk.read(dir.path(), "a.bin"),
        Err(Unread::Binary)
    ));
    dir.file("latin.txt", b"caf\xe9\n");
    assert!(matches!(
        OnDisk.read(dir.path(), "latin.txt"),
        Err(Unread::Binary)
    ));
    let large = dir.file("large.txt", "");
    let file = std::fs::File::options().write(true).open(&large).unwrap();
    file.set_len(LARGEST + 1).unwrap();
    let read = OnDisk.read(dir.path(), "large.txt");
    assert!(matches!(read, Err(Unread::Large(len)) if len == LARGEST + 1));
}

#[test]
fn a_write_goes_only_over_the_version_it_names_and_makes_a_file_that_is_gone() {
    let dir = Scratch::new();
    let path = dir.file("a.txt", "one\n");
    let first = OnDisk.read(dir.path(), "a.txt").unwrap();
    let mine = OnDisk.write(
        dir.path(),
        "a.txt",
        "two\n",
        first.shape,
        Some(&first.stamp),
    );
    let mine = mine.unwrap();
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "two\n");
    // The editor's own save is no news: the disk holds what it named.
    assert!(
        OnDisk
            .read(dir.path(), "a.txt")
            .unwrap()
            .stamp
            .same_bytes(&mine)
    );
    std::fs::write(&path, "three\n").unwrap();
    let late = OnDisk.write(dir.path(), "a.txt", "four\n", Shape::default(), Some(&mine));
    assert_eq!(late, Err(Unwritten::Moved));
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "three\n");
    let made = OnDisk.write(dir.path(), "new.txt", "made\n", Shape::default(), None);
    assert!(made.is_ok());
    let again = OnDisk.write(dir.path(), "new.txt", "again\n", Shape::default(), None);
    assert_eq!(again, Err(Unwritten::Moved));
    assert_eq!(
        std::fs::read_to_string(dir.path().join("new.txt")).unwrap(),
        "made\n"
    );
}
