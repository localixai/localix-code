//! Tests of `op`: a page's words read as an operation, checked against the last snapshot (a
//! path it does not hold is refused, a folder means everything of its group under it), and
//! the Git commands each one runs.

use super::super::state::{Branch, LastCommit, Repo, Snapshot, State};
use super::super::status::{Change, Groups};
use super::{Checked, Limit, Op, check, plan};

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

fn args(checked: &Checked, snap: &Snapshot) -> Vec<Vec<String>> {
    plan(checked, snap)
        .steps
        .into_iter()
        .map(|step| step.args)
        .collect()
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
fn each_operation_runs_its_commands() {
    let snap = snapshot();
    let checked = check(
        op(r#"{"op":"stage","paths":["src/a.rs","README.md"]}"#),
        &snap,
    );
    assert_eq!(
        args(&checked.unwrap(), &snap),
        [["add", "-A", "--", "src/a.rs", "README.md"]]
    );
    // A rename is unstaged with where it came from.
    let checked = check(op(r#"{"op":"unstage","paths":["src/new.rs"]}"#), &snap).unwrap();
    assert_eq!(
        args(&checked, &snap),
        [["restore", "--staged", "--", "src/new.rs", "src/old.rs"]]
    );
    // Untracked files go to the Trash; the rest are restored from the index.
    let checked = check(op(r#"{"op":"discard","paths":["src/"]}"#), &snap).unwrap();
    let planned = plan(&checked, &snap);
    assert_eq!(planned.trash, ["src/n.txt"]);
    assert_eq!(
        planned.steps[0].args,
        ["restore", "--worktree", "--", "src/a.rs", "src/deep/b.rs"]
    );
    let checked = check(
        op(r#"{"op":"commit","message":"-m x","amend":false,"tracked":true}"#),
        &snap,
    )
    .unwrap();
    let planned = plan(&checked, &snap);
    assert_eq!(planned.steps[0].args, ["add", "-u", "--", "."]);
    assert_eq!(planned.steps[1].args, ["commit", "--message=-m x"]);
    assert_eq!(planned.steps[1].limit, Limit::Commit);
    let amend = check(
        op(r#"{"op":"commit","message":"","amend":true,"tracked":false}"#),
        &snap,
    )
    .unwrap();
    assert_eq!(args(&amend, &snap), [["commit", "--amend", "--no-edit"]]);
}

#[test]
fn pushing_a_branch_with_no_upstream_publishes_it() {
    let mut snap = snapshot();
    let checked = check(op(r#"{"op":"push"}"#), &snap).unwrap();
    let planned = plan(&checked, &snap);
    assert_eq!(planned.steps[0].args, ["push", "-u", "origin", "HEAD"]);
    assert_eq!(planned.steps[0].limit, Limit::Network);
    snap.state.head.upstream = Some("origin/main".into());
    let checked = check(op(r#"{"op":"push"}"#), &snap).unwrap();
    assert_eq!(args(&checked, &snap), [["push"]]);
}

#[test]
fn an_unborn_branch_unstages_by_removing_from_the_index() {
    let mut snap = snapshot();
    snap.state.head.head = None;
    let checked = check(op(r#"{"op":"unstage-all"}"#), &snap).unwrap();
    assert_eq!(
        args(&checked, &snap),
        [["rm", "--cached", "-r", "-q", "--", "."]]
    );
}

#[test]
fn a_branch_name_that_reads_as_an_option_is_refused() {
    let snap = snapshot();
    assert!(check(op(r#"{"op":"new-branch","name":"-f"}"#), &snap).is_err());
    let named = check(op(r#"{"op":"new-branch","name":"feature/x"}"#), &snap).unwrap();
    assert_eq!(args(&named, &snap), [["switch", "-c", "feature/x"]]);
}
