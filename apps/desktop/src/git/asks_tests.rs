//! Tests of `asks`: what a discard says by how many files and whether some go to the Trash,
//! and which operations ask at all.

use super::super::state::{LastCommit, Repo, Snapshot};
use super::super::status::Change;
use super::{Checked, before, discard};

fn change(path: &str, status: char) -> Change {
    Change {
        path: path.into(),
        from: None,
        status,
    }
}

#[test]
fn a_discard_names_its_file_or_counts_them_and_says_where_untracked_ones_go() {
    let one = discard(&[change("src/a.rs", 'M')]);
    assert_eq!(one.title, "Discard changes in \u{201c}a.rs\u{201d}?");
    assert_eq!(one.detail, "This can\u{2019}t be undone.");
    assert_eq!(one.yes, "Discard Changes");
    assert!(one.danger);
    let untracked = discard(&[change("n.txt", 'U'), change("m.txt", 'U')]);
    assert_eq!(untracked.title, "Discard changes in 2 files?");
    assert_eq!(untracked.detail, "The untracked files go to the Trash.");
    let mixed = discard(&[change("n.txt", 'U'), change("a.rs", 'M')]);
    assert!(mixed.detail.contains("can\u{2019}t be undone") && mixed.detail.contains("Trash"));
}

#[test]
fn a_push_asks_only_for_the_default_branch_and_an_amend_only_when_pushed() {
    let mut snap = Snapshot::bare(Repo::Ok, 1);
    snap.state.head.branch = Some("main".into());
    assert_eq!(before(&Checked::Push, &snap), None);
    snap.default_branch = Some("main".into());
    assert_eq!(before(&Checked::Push, &snap).unwrap().yes, "Push");
    let amend = Checked::Commit {
        message: String::new(),
        amend: true,
        tracked: false,
    };
    snap.state.last_commit = Some(LastCommit {
        summary: "x".into(),
        pushed: false,
    });
    assert_eq!(before(&amend, &snap), None);
    snap.state.last_commit = Some(LastCommit {
        summary: "x".into(),
        pushed: true,
    });
    assert!(before(&amend, &snap).is_some());
    assert_eq!(
        before(&Checked::NameBranch, &snap).unwrap().name,
        Some("feature/name")
    );
    assert_eq!(before(&Checked::StageAll, &snap), None);
}
