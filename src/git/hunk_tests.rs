//! Tests of `hunk`, on a full-context comparison Git 2.50 printed: a block the page names is
//! found only where those exact lines are at those numbers, and becomes a patch of its own
//! with no context, which `git apply --unidiff-zero` takes.

use super::{Block, patch_for};

/// `one two three four five six` (no line end after `six`) changed to `TWO` and `seven` added.
const PATCH: &str = concat!(
    "diff --git a/f.txt b/f.txt\n",
    "index 55a2cc0..72301e8 100644\n",
    "--- a/f.txt\n",
    "+++ b/f.txt\n",
    "@@ -1,6 +1,7 @@\n",
    " one\n",
    "-two\n",
    "+TWO\n",
    " three\n",
    " four\n",
    " five\n",
    "-six\n",
    "\\ No newline at end of file\n",
    "+six\n",
    "+seven\n",
    "\\ No newline at end of file\n",
);

fn block(old: (u32, u32), new: (u32, u32), lines: &[&str]) -> Block {
    Block {
        old_start: old.0,
        old_lines: old.1,
        new_start: new.0,
        new_lines: new.1,
        lines: lines.iter().map(ToString::to_string).collect(),
    }
}

#[test]
fn a_block_still_there_is_a_patch_of_its_own() {
    let first = block((2, 1), (2, 1), &["-two", "+TWO"]);
    assert_eq!(
        patch_for(PATCH, &first).as_deref(),
        Some(concat!(
            "diff --git a/f.txt b/f.txt\n",
            "index 55a2cc0..72301e8 100644\n",
            "--- a/f.txt\n",
            "+++ b/f.txt\n",
            "@@ -2,1 +2,1 @@\n",
            "-two\n",
            "+TWO\n",
        ))
    );
    let last = block((6, 1), (6, 2), &["-six", "+six", "+seven"]);
    let made = patch_for(PATCH, &last).unwrap();
    assert!(made.ends_with(concat!(
        "@@ -6,1 +6,2 @@\n",
        "-six\n",
        "\\ No newline at end of file\n",
        "+six\n",
        "+seven\n",
        "\\ No newline at end of file\n",
    )));
}

#[test]
fn a_block_that_moved_or_changed_is_not_found() {
    for gone in [
        block((3, 1), (3, 1), &["-two", "+TWO"]),
        block((2, 1), (2, 1), &["-two", "+Two"]),
        block((2, 1), (2, 0), &["-two"]),
        block((6, 1), (6, 2), &["-six", "+six"]),
    ] {
        assert_eq!(patch_for(PATCH, &gone), None, "{gone:?}");
    }
    assert_eq!(
        patch_for(
            "Binary files a/x and b/x differ\n",
            &block((1, 1), (1, 1), &[])
        ),
        None
    );
}

#[test]
fn an_added_run_is_placed_after_the_line_before_it() {
    let patch = concat!("--- a/g\n+++ b/g\n@@ -1,2 +1,4 @@\n", " a\n+x\n+y\n b\n",);
    let added = block((1, 0), (2, 2), &["+x", "+y"]);
    assert!(
        patch_for(patch, &added)
            .unwrap()
            .ends_with("@@ -1,0 +2,2 @@\n+x\n+y\n")
    );
    let new_file = "--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+a\n";
    assert!(patch_for(new_file, &block((0, 0), (1, 1), &["+a"])).is_some());
}

#[test]
fn the_pages_no_newline_marks_are_taken_as_git_writes_them() {
    let marked = block(
        (6, 1),
        (6, 2),
        &[
            "-six",
            "\\ No newline at end of file",
            "+six",
            "+seven",
            "\\ No newline at end of file",
        ],
    );
    assert!(patch_for(PATCH, &marked).is_some());
}
