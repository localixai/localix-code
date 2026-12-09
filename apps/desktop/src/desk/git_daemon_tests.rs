//! Tests of `git_daemon`: each change the window makes is the git call of the contract, and
//! what localixd names (a refusal's kind, a file's state, an operation) reads in the window's
//! words, a name it does not know read as the contract says.

use serde_json::json;

use super::{change, mark, operation, why};
use crate::git::port::{Block, Doing, HunkAction, Mark, Operation, Paths, Why};

#[test]
fn each_change_is_its_call_with_its_params() {
    let these = || Paths::These(vec!["src/a.rs".into()]);
    let cases = [
        (
            Doing::Stage(these()),
            "stage",
            json!({ "paths": ["src/a.rs"] }),
        ),
        (
            Doing::Unstage(Paths::All),
            "unstage",
            json!({ "all": true }),
        ),
        (
            Doing::Discard(these()),
            "discard",
            json!({ "paths": ["src/a.rs"], "trash": true }),
        ),
        (
            Doing::Commit {
                message: Some("Fix".into()),
                amend: false,
                all: true,
            },
            "commit",
            json!({ "message": "Fix", "amend": false, "all": true }),
        ),
        (
            Doing::Commit {
                message: None,
                amend: true,
                all: false,
            },
            "commit",
            json!({ "amend": true, "all": false }),
        ),
        (Doing::Uncommit, "uncommit", json!({})),
        (
            Doing::Checkout("dev".into()),
            "checkout",
            json!({ "branch": "dev" }),
        ),
        (
            Doing::Branch("new".into()),
            "branch",
            json!({ "branch": "new" }),
        ),
        (Doing::Fetch, "fetch", json!({})),
        (Doing::Pull, "pull", json!({})),
        (Doing::Push, "push", json!({})),
        (Doing::Init, "init", json!({})),
    ];
    for (doing, method, params) in cases {
        let made = change(&doing);
        assert_eq!((made.method, made.params), (method, params), "{doing:?}");
    }
}

#[test]
fn a_block_is_applied_where_it_was_seen() {
    let doing = Doing::Apply {
        path: "b.rs".into(),
        from: Some("a.rs".into()),
        action: HunkAction::Unstage,
        block: Block {
            old_start: 3,
            old_lines: 1,
            new_start: 3,
            new_lines: 2,
            lines: vec![" x".into(), "+y".into()],
        },
    };
    let made = change(&doing);
    assert_eq!(made.method, "apply");
    assert_eq!(
        made.params,
        json!({ "path": "b.rs", "from": "a.rs", "action": "unstage", "block": {
            "oldStart": 3, "oldLines": 1, "newStart": 3, "newLines": 2,
            "lines": [" x", "+y"] } })
    );
}

#[test]
fn what_localixd_names_reads_in_the_windows_words() {
    assert_eq!(why("no-identity"), Why::NoIdentity);
    assert_eq!(why("stale"), Why::Stale);
    assert_eq!(why("no-git"), Why::NoGit);
    assert_eq!(why("_something-newer"), Why::Other);
    assert_eq!(mark("type-changed"), Mark::TypeChanged);
    assert_eq!(mark("untracked"), Mark::Untracked);
    assert_eq!(mark("_newer"), Mark::Other);
    assert_eq!(operation("cherry-pick"), Operation::CherryPick);
    // An operation this window does not know is still one under way.
    assert_eq!(operation("bisect"), Operation::Merge);
}
