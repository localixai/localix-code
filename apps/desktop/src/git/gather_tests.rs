//! Tests of `gather`: the cut and the changes as one text, and a repository's changes read,
//! the work tree's or only what is staged.

use std::path::Path;

use super::super::op::Limit;
use super::super::run::Git;
use super::{changes, changes_text, cut};
use crate::testing::Scratch;

fn git(dir: &Path, args: &[&str]) {
    let ran = Git::find(dir)
        .unwrap()
        .write(args, Limit::Local, &[])
        .unwrap();
    assert!(ran.ok, "git {args:?}: {}{}", ran.err, ran.out);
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
fn the_work_trees_changes_hold_every_change_and_the_staged_ones_only_what_is_staged() {
    let dir = Scratch::new();
    dir.file("staged.txt", "one\n");
    dir.file("changed.txt", "one\n");
    git(dir.path(), &["init", "-q"]);
    git(dir.path(), &["add", "-A"]);
    git(
        dir.path(),
        &[
            "-c",
            "user.name=A",
            "-c",
            "user.email=a@b",
            "commit",
            "-qm",
            "a",
        ],
    );
    dir.file("staged.txt", "one\nstaged line\n");
    dir.file("changed.txt", "one\nchanged line\n");
    dir.file("new.txt", "new\n");
    git(dir.path(), &["add", "staged.txt"]);

    let (working, _) = changes(dir.path(), false).unwrap();
    for held in ["+staged line", "+changed line", "Untracked files:\nnew.txt"] {
        assert!(working.contains(held), "{held}: {working}");
    }
    let (staged, _) = changes(dir.path(), true).unwrap();
    assert!(staged.contains("+staged line"), "{staged}");
    assert!(
        !staged.contains("changed line") && !staged.contains("new.txt"),
        "{staged}"
    );
}

/// What a message's context costs to gather: a repository of 200 files, 40 of them changed,
/// read as the work tree's changes and as its last commit. Run with `cargo test --release --lib
/// gather_bench -- --ignored --nocapture`; the figures go to the plan's item.
#[test]
#[ignore = "a measurement: run on demand, in release"]
fn gather_bench_a_messages_changes_are_read_at_once() {
    let dir = Scratch::new();
    for n in 0..200 {
        dir.file(
            &format!("src/file{n}.ts"),
            "export const line = 1\n".repeat(40),
        );
    }
    git(dir.path(), &["init", "-q"]);
    git(dir.path(), &["add", "-A"]);
    let who = ["-c", "user.name=A", "-c", "user.email=a@b"];
    git(dir.path(), &[&who[..], &["commit", "-qm", "a"]].concat());
    for n in 0..40 {
        dir.file(
            &format!("src/file{n}.ts"),
            "export const line = 2\n".repeat(40),
        );
    }
    let mut times = vec![];
    let mut size = 0;
    for _ in 0..20 {
        let started = std::time::Instant::now();
        let (text, _) = changes(dir.path(), false).unwrap();
        times.push(started.elapsed());
        size = text.len();
    }
    times.sort_unstable();
    let head = (Git::find(dir.path()).unwrap())
        .write(&["rev-parse", "HEAD"], Limit::Local, &[])
        .unwrap();
    let sha = head.out.trim().to_string();
    let started = std::time::Instant::now();
    let (commit, _) = super::commit(dir.path(), &sha).unwrap();
    let once = started.elapsed();
    println!(
        "changes of 40 files: median {:?}, {size} bytes; the last commit: {once:?}, {} bytes",
        times[times.len() / 2],
        commit.len()
    );
    assert!(times[times.len() / 2] < std::time::Duration::from_millis(250));
}
