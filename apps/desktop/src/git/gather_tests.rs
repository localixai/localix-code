//! Tests of `gather`: the cut and the changes as one text, and what localixd says of a
//! repository's changes and commits turned into what a chat attaches.

use std::path::Path;

use super::super::port::fake::Fake;
use super::super::port::{Patch, Refusal, Status, Why};
use super::{changes_by, changes_text, commit_by, cut};

fn repository() -> std::sync::Arc<Fake> {
    let fake = Fake::new();
    fake.set(Path::new("/r"), Status::default());
    fake
}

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

#[test]
fn the_changes_are_localixds_patch_and_untracked_files_and_its_cut_is_kept() {
    let fake = repository();
    *fake.patch.lock().unwrap() = Patch {
        patch: "diff --git a/a.rs b/a.rs\n+new\n".into(),
        untracked: vec!["new.txt".into()],
        truncated: true,
    };
    let (text, cut_off) = changes_by(&*fake, Path::new("/r"), false).unwrap();
    assert_eq!(
        text,
        "diff --git a/a.rs b/a.rs\n+new\n\nUntracked files:\nnew.txt\n"
    );
    assert!(cut_off, "localixd's cut is the chat's cut");
}

#[test]
fn a_refusal_reads_as_what_git_said_or_else_its_message() {
    let fake = repository();
    let mut refusal = Refusal::new(Why::Failed, "git failed");
    refusal.output = Some("fatal: bad object\n".into());
    *fake.refuse.lock().unwrap() = Some(refusal);
    assert_eq!(
        changes_by(&*fake, Path::new("/r"), false),
        Err("fatal: bad object".into())
    );
    assert_eq!(
        changes_by(&*fake, Path::new("/nowhere"), true),
        Err(Fake::NOT_A_REPOSITORY.into())
    );
}

#[test]
fn a_commit_is_shown_only_when_its_name_reads_as_one() {
    let fake = repository();
    *fake.shown.lock().unwrap() = "commit abc1234\n".into();
    assert_eq!(
        commit_by(&*fake, Path::new("/r"), "abc1234"),
        Ok(("commit abc1234\n".into(), false))
    );
    assert!(commit_by(&*fake, Path::new("/r"), "--output=/tmp/x").is_err());
}
