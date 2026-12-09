//! Tests of `op`: a page's words read as an operation, checked against the last snapshot (a
//! path it does not hold is refused, a folder means everything of its group under it), and
//! the change each one asks of localixd.

use super::super::port::{Doing, Paths};
use super::super::state::{Branch, LastCommit, Repo, Snapshot, State};
use super::super::status::{Change, Groups};
use super::{Checked, Op, check, doing};

fn change(path: &str, from: Option<&str>, status: char) -> Change {
    Change {
        path: path.into(),
        from: from.map(Into::into),
        status,
    }
}

fn snapshot() -> Snapshot {
    let mut snap = Snapshot::bare(Repo::Ok, 3);
    snap.groups = Groups {
        conflicts: vec![change("both.rs", None, '!')],
        staged: vec![change("src/new.rs", Some("src/old.rs"), 'R')],
        changes: vec![
            change("README.md", None, 'M'),
            change("src/a.rs", None, 'M'),
            change("src/deep/b.rs", None, 'D'),
            change("src/n.txt", None, 'U'),
        ],
    };
    snap.state.head.branch = Some("main".into());
    snap.state.head.head = Some("abc1234".into());
    snap.state.branches = vec![
        Branch {
            name: "main".into(),
            current: true,
        },
        Branch {
            name: "dev".into(),
            current: false,
        },
    ];
    snap.state.last_commit = Some(LastCommit {
        summary: "Last".into(),
        pushed: false,
    });
    snap.remote = Some("origin".into());
    snap
}

fn op(json: &str) -> Op {
    serde_json::from_str(json).unwrap()
}

fn asked(json: &str, snap: &Snapshot) -> Option<Doing> {
    doing(&check(op(json), snap).unwrap())
}

fn these(paths: &[&str]) -> Paths {
    Paths::These(paths.iter().map(|path| (*path).to_owned()).collect())
}

#[test]
fn the_pages_words_are_read_as_operations() {
    assert_eq!(
        op(r#"{"op":"stage","paths":["a"]}"#),
        Op::Stage {
            paths: vec!["a".into()]
        }
    );
    assert_eq!(
        op(r#"{"op":"commit","message":"m","amend":false,"tracked":true}"#),
        Op::Commit {
            message: "m".into(),
            amend: false,
            tracked: true
        }
    );
    assert_eq!(op(r#"{"op":"undo-commit"}"#), Op::UndoCommit);
    assert_eq!(op(r#"{"op":"new-branch"}"#), Op::NewBranch { name: None });
    assert!(serde_json::from_str::<Op>(r#"{"op":"rm -rf"}"#).is_err());
}

#[test]
fn a_path_must_be_in_its_group_of_the_last_snapshot() {
    let snap = snapshot();
    let refused = [
        r#"{"op":"stage","paths":["nowhere.rs"]}"#,
        r#"{"op":"unstage","paths":["src/a.rs"]}"#,
        r#"{"op":"discard","paths":["../etc/passwd"]}"#,
        r#"{"op":"discard","paths":["/etc/passwd"]}"#,
        r#"{"op":"stage","paths":[]}"#,
        r#"{"op":"checkout","branch":"nope"}"#,
        r#"{"op":"checkout","branch":"main"}"#,
        r#"{"op":"init"}"#,
    ];
    for words in refused {
        assert!(check(op(words), &snap).is_err(), "{words}");
    }
    let mut none = Snapshot::bare(Repo::None, 1);
    none.state = State::of(Repo::None, 1);
    assert!(check(op(r#"{"op":"stage-all"}"#), &none).is_err());
    assert_eq!(check(op(r#"{"op":"init"}"#), &none), Ok(Checked::Init));
}

#[test]
fn a_folder_means_everything_of_its_group_under_it() {
    let snap = snapshot();
    let Ok(Checked::Discard(picked)) = check(op(r#"{"op":"discard","paths":["src/"]}"#), &snap)
    else {
        panic!("a folder of changes was refused");
    };
    let paths: Vec<&str> = picked.iter().map(|change| change.path.as_str()).collect();
    assert_eq!(paths, ["src/a.rs", "src/deep/b.rs", "src/n.txt"]);
    // A conflict is staged as resolved.
    assert!(check(op(r#"{"op":"stage","paths":["both.rs"]}"#), &snap).is_ok());
}

#[test]
fn each_operation_asks_its_change() {
    let snap = snapshot();
    assert_eq!(
        asked(r#"{"op":"stage","paths":["src/a.rs","README.md"]}"#, &snap),
        Some(Doing::Stage(these(&["src/a.rs", "README.md"])))
    );
    // A rename is unstaged with where it came from.
    assert_eq!(
        asked(r#"{"op":"unstage","paths":["src/new.rs"]}"#, &snap),
        Some(Doing::Unstage(these(&["src/new.rs", "src/old.rs"])))
    );
    // A folder discards every change of its group under it; localixd trashes the untracked.
    assert_eq!(
        asked(r#"{"op":"discard","paths":["src/"]}"#, &snap),
        Some(Doing::Discard(these(&[
            "src/a.rs",
            "src/deep/b.rs",
            "src/n.txt"
        ])))
    );
    assert_eq!(
        asked(r#"{"op":"stage-all"}"#, &snap),
        Some(Doing::Stage(Paths::All))
    );
    assert_eq!(
        asked(
            r#"{"op":"commit","message":"-m x","amend":false,"tracked":true}"#,
            &snap
        ),
        Some(Doing::Commit {
            message: Some("-m x".into()),
            amend: false,
            all: true
        })
    );
    // An amend with no words keeps the last message.
    assert_eq!(
        asked(
            r#"{"op":"commit","message":" ","amend":true,"tracked":false}"#,
            &snap
        ),
        Some(Doing::Commit {
            message: None,
            amend: true,
            all: false
        })
    );
    assert_eq!(
        asked(r#"{"op":"undo-commit"}"#, &snap),
        Some(Doing::Uncommit)
    );
    assert_eq!(asked(r#"{"op":"push"}"#, &snap), Some(Doing::Push));
    assert_eq!(
        asked(r#"{"op":"checkout","branch":"dev"}"#, &snap),
        Some(Doing::Checkout("dev".into()))
    );
}

#[test]
fn a_branch_with_no_name_asks_the_person_first() {
    let snap = snapshot();
    assert_eq!(asked(r#"{"op":"new-branch"}"#, &snap), None);
}

#[test]
fn a_branch_name_that_reads_as_an_option_is_refused() {
    let snap = snapshot();
    assert!(check(op(r#"{"op":"new-branch","name":"-f"}"#), &snap).is_err());
    assert_eq!(
        asked(r#"{"op":"new-branch","name":"feature/x"}"#, &snap),
        Some(Doing::Branch("feature/x".into()))
    );
}
