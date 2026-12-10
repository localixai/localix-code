//! The window's Git calls against a stand-in `serve`: each asks localixd the method and params of
//! the contract, its answer reads into the generated shapes, and a refusal comes back by its
//! kind with the end of what git said.

use std::sync::{Arc, Mutex};

use serde_json::{Value, json};

use super::{GitChange, GitRefused};
use crate::terminal::daemon::fake::{Fake, Script, answer};
use crate::terminal::daemon::{Client, Starter};

fn never() -> Starter {
    Arc::new(|| Err("no localixd to start".into()))
}

/// A serve that keeps what it was asked (the handshake aside) and answers by method: a commit is refused for want of
/// an identity, a push fails with what git said, the rest as the contract's examples.
fn answering(asked: &Arc<Mutex<Vec<Value>>>) -> Script {
    let asked = Arc::clone(asked);
    Arc::new(move |message: &Value| {
        if message["method"] != "initialize" {
            asked.lock().unwrap().push(message.clone());
        }
        let refused = |kind: &str, output: Option<&str>| {
            json!({ "jsonrpc": "2.0", "id": message["id"], "error": { "code": -32011,
                "message": "refused", "data": { "kind": kind, "message": "refused",
                "output": output } } })
        };
        vec![match message["method"].as_str().unwrap_or_default() {
            "_ai.localix/git/commit" => refused("no-identity", None),
            "_ai.localix/git/push" => refused("failed", Some("! [rejected] main -> main")),
            "_ai.localix/git/status" => answer(
                message,
                json!({ "repository": true, "branch": "main", "head": "abc1", "ahead": 1,
                    "behind": 0, "truncated": false, "defaultBranch": "main",
                    "files": [{ "path": "src/a.rs", "index": "modified",
                        "worktree": "unmodified", "staged": { "added": 2, "removed": 1 } }],
                    "ignored": ["target/"] }),
            ),
            _ => answer(message, json!({})),
        }]
    })
}

#[test]
fn a_status_asks_for_counts_and_reads_the_answer() {
    let asked = Arc::default();
    let fake = Fake::new(answering(&asked));
    let client = Client::new(fake.socket.clone(), never());
    let status = client.git_status("/w/shop", true).unwrap();
    assert_eq!(status.branch.as_deref(), Some("main"));
    assert_eq!(status.default_branch.as_deref(), Some("main"));
    assert_eq!(status.files[0].index, "modified");
    let staged = status.files[0].staged.as_ref().unwrap();
    assert_eq!(staged.added.as_u64(), Some(2));
    let sent = &asked.lock().unwrap()[0];
    assert_eq!(sent["method"], "_ai.localix/git/status");
    assert_eq!(
        sent["params"],
        json!({ "root": "/w/shop", "counts": true, "ignored": true })
    );
    drop(fake);
}

#[test]
fn a_change_names_its_root_and_a_refusal_comes_back_by_kind() {
    let asked = Arc::default();
    let fake = Fake::new(answering(&asked));
    let client = Client::new(fake.socket.clone(), never());
    let stage = GitChange {
        method: "stage",
        params: json!({ "paths": ["src/a.rs"] }),
    };
    assert_eq!(client.git_change("/w/shop", stage), Ok(()));
    let commit = GitChange {
        method: "commit",
        params: json!({ "message": "Fix" }),
    };
    let refused = client.git_change("/w/shop", commit).unwrap_err();
    assert_eq!(refused.kind, "no-identity");
    let push = GitChange {
        method: "push",
        params: json!({}),
    };
    let refused = client.git_change("/w/shop", push).unwrap_err();
    assert_eq!(
        refused,
        GitRefused {
            kind: "failed".into(),
            message: "refused".into(),
            output: Some("! [rejected] main -> main".into()),
        }
    );
    let asked = asked.lock().unwrap();
    assert_eq!(asked[0]["method"], "_ai.localix/git/stage");
    assert_eq!(
        asked[0]["params"],
        json!({ "paths": ["src/a.rs"], "root": "/w/shop" })
    );
    drop(fake);
}

#[test]
fn with_no_daemon_a_call_is_unreached() {
    let fake = Fake::new(answering(&Arc::default()));
    let client = Client::new(fake.socket.clone(), never());
    fake.stop();
    let refused = client.git_branches("/w/shop").unwrap_err();
    assert_eq!(refused.kind, "unreached");
}
