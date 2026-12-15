//! A harness's session file's new lines (`ReadCall::Lines`, the core's `io/lines.rs`): the file
//! opened once, `localixd-files`'s `TailRead` driven over it from where the last read stopped, or
//! afresh over its last [`LINES_MOST_BYTES`] when there was none, or the file was replaced or cut
//! shorter since. A fresh read that starts within the file drops its first line, which may be the
//! end of one begun before it.

use std::path::Path;

use localixd_core::{LINES_MOST_BYTES, Lines, LinesPlace};
use localixd_files::tail::TailRead;
use localixd_fs::session::Opened;

/// The new lines of the file at `path` after `from`; `None` when no regular file is there.
///
/// # Errors
/// The file system's, when the file cannot be opened or read.
pub fn read(path: &Path, from: Option<LinesPlace>) -> Result<Option<Lines>, localixd_fs::Error> {
    let Some(opened) = Opened::open(path)? else {
        return Ok(None);
    };
    let file = opened.identity();
    let kept =
        from.filter(|from| from.dev == file.dev && from.ino == file.ino && from.next <= file.size);
    let (start, fresh) = match kept {
        Some(from) => (from.next, false),
        None => (file.size.saturating_sub(LINES_MOST_BYTES), true),
    };
    let mut read = TailRead::new(start, LINES_MOST_BYTES, file.size);
    let mut buffer = Vec::new();
    while let Some(span) = read.next_read() {
        buffer.resize(span.len, 0);
        let got = opened.read_at(span.offset, &mut buffer)?;
        read.feed(buffer.get(..got).unwrap_or_default());
    }
    let tail = read.finish();
    let mut lines = tail.lines;
    if fresh && start > 0 && !lines.is_empty() {
        lines.remove(0);
    }
    Ok(Some(Lines {
        place: LinesPlace {
            dev: file.dev,
            ino: file.ino,
            next: tail.next,
        },
        lines,
        // The window was cut at its most and moved on: what follows is read next.
        more: file.size.saturating_sub(start) > LINES_MOST_BYTES && tail.next > start,
        fresh,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write as _;

    fn append(path: &Path, text: &str) {
        let mut file = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .unwrap();
        file.write_all(text.as_bytes()).unwrap();
    }

    #[test]
    fn lines_are_read_once_a_half_line_waits_and_a_replaced_file_is_read_afresh() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("s.jsonl");
        assert_eq!(read(&path, None).unwrap(), None, "no file");
        append(&path, "{\"a\":1}\n{\"b\":");
        let first = read(&path, None).unwrap().unwrap();
        assert_eq!(
            (first.lines.clone(), first.fresh, first.more),
            (vec!["{\"a\":1}".to_owned()], true, false)
        );
        append(&path, "2}\n");
        let second = read(&path, Some(first.place)).unwrap().unwrap();
        assert_eq!(
            (second.lines.clone(), second.fresh),
            (vec!["{\"b\":2}".to_owned()], false)
        );
        let none = read(&path, Some(second.place)).unwrap().unwrap();
        assert!(none.lines.is_empty() && !none.fresh, "nothing new");
        // Replaced by a shorter file: read afresh, not from the old place.
        let other = folder.path().join("t.jsonl");
        append(&other, "{\"c\":3}\n");
        std::fs::rename(&other, &path).unwrap();
        let replaced = read(&path, Some(second.place)).unwrap().unwrap();
        assert_eq!(
            (replaced.lines, replaced.fresh),
            (vec!["{\"c\":3}".to_owned()], true)
        );
    }

    #[test]
    fn a_first_read_of_a_long_file_takes_its_last_bytes_without_a_cut_line() {
        let folder = tempfile::tempdir().unwrap();
        let path = folder.path().join("s.jsonl");
        let line = format!("{{\"x\":\"{}\"}}\n", "y".repeat(1000));
        append(&path, &line.repeat(600));
        let read = read(&path, None).unwrap().unwrap();
        assert!(read.fresh && !read.lines.is_empty());
        assert!(
            read.lines.iter().all(|it| it.len() == line.len() - 1),
            "only whole lines"
        );
        assert_eq!(read.place.next, std::fs::metadata(&path).unwrap().len());
    }
}
