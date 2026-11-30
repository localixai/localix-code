//! Tests of `numstat`, from what `git diff --numstat -z -M --relative` prints.

use super::{Counts, parse};

#[test]
fn counts_are_read_by_path_and_a_rename_by_where_it_went() {
    // Git 2.50: a binary file added, a text file changed, a file renamed whole.
    let read = parse("-\t-\tbin.dat\x002\t1\tf.txt\x000\t0\t\0old.txt\0new.txt\0");
    assert_eq!(read.get("bin.dat"), Some(&Counts::default()));
    assert_eq!(
        read.get("f.txt"),
        Some(&Counts {
            added: Some(2),
            removed: Some(1)
        })
    );
    assert_eq!(
        read.get("new.txt"),
        Some(&Counts {
            added: Some(0),
            removed: Some(0)
        })
    );
    assert_eq!(read.get("old.txt"), None);
}

#[test]
fn a_path_with_tabs_or_newlines_is_one_path() {
    let read = parse("1\t0\ta\tb\nc\0");
    assert_eq!(read.keys().collect::<Vec<_>>(), ["a\tb\nc"]);
}

#[test]
fn nothing_and_junk_count_nothing() {
    assert!(parse("").is_empty());
    assert!(parse("junk\0\0").is_empty());
}
