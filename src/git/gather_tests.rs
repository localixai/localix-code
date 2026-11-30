//! Tests of `gather`'s pure parts: the cut and the changes as one text.

use super::{changes_text, cut};

#[test]
fn a_text_within_the_most_is_kept_whole() {
    assert_eq!(cut("a\nb\n".into(), 10), ("a\nb\n".to_string(), false));
    assert_eq!(cut(String::new(), 0), (String::new(), false));
}

#[test]
fn a_longer_text_is_cut_at_a_line_and_says_so_at_its_end() {
    let text = "first line\nsecond line\nthird line\n".to_string();
    let (kept, cut_off) = cut(text, 25);
    assert!(cut_off);
    assert!(kept.starts_with("first line\nsecond line\n"), "{kept}");
    assert!(!kept.contains("third"), "{kept}");
    assert!(
        kept.ends_with("[Cut: 11 more bytes were left out.]\n"),
        "{kept}"
    );
}

#[test]
fn a_cut_never_splits_a_character_even_on_one_long_line() {
    let text = "ééééé".to_string();
    let (kept, cut_off) = cut(text, 5);
    assert!(cut_off);
    assert!(kept.starts_with("éé\n"), "{kept}");
}

#[test]
fn the_changes_are_the_diff_then_the_untracked_files() {
    let diff = "diff --git a/a.rs b/a.rs\n+new\n";
    assert_eq!(
        changes_text(diff, &["b.txt", "c/d.md"]),
        "diff --git a/a.rs b/a.rs\n+new\n\nUntracked files:\nb.txt\nc/d.md\n"
    );
    assert_eq!(changes_text(diff, &[]), diff);
    assert_eq!(changes_text("", &["b.txt"]), "Untracked files:\nb.txt\n");
    assert_eq!(changes_text("", &[]), "No uncommitted changes.\n");
}
