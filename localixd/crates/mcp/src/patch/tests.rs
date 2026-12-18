//! Unit tests for the pure patch parser and applier.

#![allow(clippy::unwrap_used, reason = "test code")]

use super::{Hunk, apply_update, parse};

#[test]
fn parses_add_update_move_and_delete() {
    let raw = "\
*** Begin Patch
*** Add File: a/new.txt
+hello
+world
*** Update File: src/lib.rs
*** Move to: src/core.rs
@@ pub fn answer
-pub fn answer() -> u32 { 41 }
+pub fn answer() -> u32 { 42 }
*** Delete File: old.txt
*** End Patch
";
    let hunks = parse(raw).unwrap();
    assert_eq!(hunks.len(), 3);
    assert_eq!(
        hunks.first(),
        Some(&Hunk::Add {
            path: "a/new.txt".to_owned(),
            content: "hello\nworld\n".to_owned(),
        })
    );
    match hunks.get(1) {
        Some(Hunk::Update { path, to, chunks }) => {
            assert_eq!(path, "src/lib.rs");
            assert_eq!(to.as_deref(), Some("src/core.rs"));
            assert_eq!(chunks.len(), 1);
        }
        other => panic!("expected update hunk, got {other:?}"),
    }
    assert_eq!(
        hunks.get(2),
        Some(&Hunk::Delete {
            path: "old.txt".to_owned(),
        })
    );
}

#[test]
fn applies_fuzzy_indentation_and_preserves_crlf() {
    let raw = "\
*** Begin Patch
*** Update File: demo.txt
@@
 first
-second
+SECOND
 third
*** End Patch
";
    let hunks = parse(raw).unwrap();
    let Some(Hunk::Update { chunks, .. }) = hunks.first() else {
        panic!("expected update");
    };
    let updated = apply_update("  first\r\n  second\r\n  third\r\n", chunks, "demo.txt").unwrap();
    assert_eq!(updated, "  first\r\nSECOND\r\n  third\r\n");
}

#[test]
fn mismatch_reports_file_contents_for_retry() {
    let raw = "\
*** Begin Patch
*** Update File: demo.txt
@@
-missing line
+new line
*** End Patch
";
    let hunks = parse(raw).unwrap();
    let Some(Hunk::Update { chunks, .. }) = hunks.first() else {
        panic!("expected update");
    };
    let err = apply_update("alpha\nbeta\n", chunks, "demo.txt").unwrap_err();
    assert!(
        err.contains("could not find these lines in demo.txt"),
        "{err}"
    );
    assert!(err.contains("1\talpha"), "{err}");
}
