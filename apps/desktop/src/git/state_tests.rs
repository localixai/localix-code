//! Tests of `state`: the counts land on the entry of their group, at most 500 entries are told
//! with how many more there are, and the side is told the contract's words.

use std::collections::BTreeMap;

use serde_json::json;

use super::super::numstat::Counts;
use super::super::status::{Change, Groups, Head, Porcelain};
use super::{Counted, Head as Told, Repo, Snapshot, State, entries, files};

fn change(path: &str, status: char) -> Change {
    Change {
        path: path.into(),
        from: None,
        status,
    }
}

fn counts(added: u32, removed: u32) -> Counts {
    Counts {
        added: Some(added),
        removed: Some(removed),
    }
}

#[test]
fn each_group_takes_its_own_counts() {
    let groups = Groups {
        conflicts: vec![change("both.rs", '!')],
        staged: vec![change("a.rs", 'M')],
        changes: vec![change("a.rs", 'M'), change("new.txt", 'U')],
    };
    let counted = Counted {
        staged: BTreeMap::from([("a.rs".into(), counts(5, 1))]),
        tree: BTreeMap::from([("a.rs".into(), counts(2, 0))]),
        untracked: BTreeMap::from([("new.txt".into(), counts(3, 0))]),
    };
    let (told, more) = entries(&groups, &counted, |_| "rust", 500);
    assert_eq!(more, 0);
    assert_eq!(told.conflicts[0].added, None);
    assert_eq!(told.staged[0].added, Some(5));
    assert_eq!(
        (told.changes[0].added, told.changes[0].removed),
        (Some(2), Some(0))
    );
    assert_eq!(told.changes[1].added, Some(3));
    assert_eq!(told.changes[1].status, "U");
    assert_eq!(told.changes[1].picture, "rust");
}

#[test]
fn at_most_the_limit_is_told_and_the_rest_counted() {
    let groups = Groups {
        conflicts: vec![change("c", '!')],
        staged: (0..3).map(|at| change(&format!("s{at}"), 'A')).collect(),
        changes: (0..4).map(|at| change(&format!("w{at}"), 'M')).collect(),
    };
    let (told, more) = entries(&groups, &Counted::default(), |_| "file", 5);
    assert_eq!(
        (told.conflicts.len(), told.staged.len(), told.changes.len()),
        (1, 3, 1)
    );
    assert_eq!(more, 3);
}

#[test]
fn the_side_is_told_the_contracts_words() {
    let read = Porcelain {
        head: Head::Branch("feature/x".into()),
        oid: Some("abc1234".into()),
        upstream: None,
        ahead: 0,
        behind: 0,
        groups: Groups::default(),
    };
    let mut state = State::of(Repo::Ok, 7);
    state.head = Told::of(&read);
    let said = serde_json::to_value(&state).unwrap();
    assert_eq!(said["seq"], 7);
    assert_eq!(said["repo"], "ok");
    assert_eq!(said["branch"], "feature/x");
    assert_eq!(said["head"], "abc1234");
    assert_eq!(said["detached"], false);
    assert_eq!(said["lastCommit"], json!(null));
    assert_eq!(said["busy"], json!(null));
    assert_eq!(said["more"], 0);
    let none = serde_json::to_value(State::of(Repo::NoGit, 1)).unwrap();
    assert_eq!(none["repo"], "no-git");
    assert_eq!(none["conflicts"], json!([]));
}

#[test]
fn a_file_staged_and_changed_again_is_one_uncommitted() {
    let mut snap = Snapshot::bare(Repo::Ok, 1);
    assert_eq!(snap.uncommitted(), 0);
    snap.groups = Groups {
        conflicts: vec![change("both.rs", '!')],
        staged: vec![change("a.rs", 'M'), change("b.rs", 'A')],
        changes: vec![change("a.rs", 'M'), change("new.rs", 'U')],
    };
    assert_eq!(snap.uncommitted(), 4);
}

#[test]
fn the_lines_changed_are_summed_when_every_file_was_told() {
    let groups = Groups {
        conflicts: vec![],
        staged: vec![change("a.rs", 'M')],
        changes: vec![change("b.rs", 'M'), change("logo.png", 'M')],
    };
    let counted = Counted {
        staged: BTreeMap::from([("a.rs".into(), counts(10, 2))]),
        tree: BTreeMap::from([("b.rs".into(), counts(5, 1))]),
        untracked: BTreeMap::new(),
    };
    let mut snap = Snapshot::bare(Repo::Ok, 1);
    (snap.state.groups, snap.state.more) = entries(&groups, &counted, |_| "file", 500);
    assert!(snap.is_repo());
    // A file with no counts (a picture) adds none.
    assert_eq!(snap.lines(), Some((15, 3)));
    // Past the files told, the sum would be short: none is said.
    snap.state.more = 1;
    assert_eq!(snap.lines(), None);
    assert!(!Snapshot::bare(Repo::None, 1).is_repo());
}

#[test]
fn a_file_staged_and_changed_again_is_one_uncommitted_file() {
    let groups = Groups {
        conflicts: vec![change("both.rs", '!')],
        staged: vec![change("cart.ts", 'M'), change("new.ts", 'A')],
        changes: vec![change("cart.ts", 'M'), change("notes.md", 'U')],
    };
    // Four files, though five entries: what the status bar and a chat's chip both say.
    assert_eq!(files(&groups), 4);
    let mut state = State::of(Repo::Ok, 1);
    state.files = files(&groups);
    assert_eq!(serde_json::to_value(&state).unwrap()["files"], 4);
}
