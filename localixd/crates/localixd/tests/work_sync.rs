//! The work kept in step across clients on a running daemon (docs/protocol.md "`work/*`", PLT-016
//! §3.3; S1, S6, D5): `serve` as a person runs it, `local` on its socket and the device `ci` on
//! the TCP port with its token, each holding a copy of a project's tasks as a client does (the
//! lists, then `work/since`). After a race on one task, a connection lost before its answer, a
//! client away while the other worked, a restart, more changes than are kept, tasks moving while
//! a client pages, a client that stopped reading, and a grant narrowed then widened, both copies
//! are the same, hold only what their device may read, and nothing was done twice. Waits are for
//! a message, each bounded; nothing sleeps for a fixed time.

#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "work_sync/away.rs"]
mod away;
#[path = "work_sync/links.rs"]
mod links;
#[path = "work_sync/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod rig;
#[path = "work_sync/wire.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod wire;

use std::time::Duration;

use rig::{Mirror, Rig};
use serde_json::{Value, json};
use wire::Client;

/// Far longer than any answer takes: a failure is a missing answer, never a slow machine.
const WITHIN: Duration = Duration::from_secs(30);

/// A task made by `client` in `root`, as answered.
async fn create(client: &mut Client, op: &str, root: &str, title: &str) -> Value {
    let params = json!({ "operationId": op, "root": root, "title": title });
    client.result("_ai.localix/work/create", &params).await["work"].clone()
}

/// `task` renamed by `client` at its revision, as answered.
async fn rename(client: &mut Client, op: &str, task: &Value, title: &str) -> Value {
    let params = json!({ "operationId": op, "workId": task["workId"],
        "revision": task["revision"], "title": title });
    client.result("_ai.localix/work/update", &params).await["work"].clone()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_clients_racing_on_one_task_meet_at_one_state() {
    let rig = Rig::start().await;
    let (mut local, mut ci) = (rig.local().await, rig.ci().await);
    let mut by_local = Mirror::load(&mut local, &rig.a).await;
    let mut by_ci = Mirror::load(&mut ci, &rig.a).await;

    let task = create(&mut local, "l-1", &rig.a, "Review").await;
    assert_eq!(ci.told("_ai.localix/work/changed").await["work"], task);

    // Both rename the task at revision 1, sent before either answer is read.
    let at = |op: &str, title: &str| json!({ "operationId": op, "workId": task["workId"], "revision": 1, "title": title });
    let from_local = local
        .ask("_ai.localix/work/update", &at("l-2", "By local"))
        .await;
    let from_ci = ci.ask("_ai.localix/work/update", &at("c-1", "By ci")).await;
    let (local_said, ci_said) = (local.answer(from_local).await, ci.answer(from_ci).await);
    let (won, lost, winner_op) = match (local_said.get("result"), ci_said.get("result")) {
        (Some(_), None) => (&local_said, &ci_said, "l-2"),
        (None, Some(_)) => (&ci_said, &local_said, "c-1"),
        _ => panic!("one change wins: {local_said} {ci_said}"),
    };
    assert_eq!(lost["error"]["code"], -32013, "{lost}");
    assert_eq!(
        lost["error"]["data"]["work"], won["result"]["work"],
        "{lost}"
    );

    // The winner's operation sent again is answered as the first time; with other params, refused.
    let winner = if winner_op == "l-2" {
        &mut local
    } else {
        &mut ci
    };
    let title = won["result"]["work"]["title"].as_str().unwrap().to_owned();
    let again = winner
        .call("_ai.localix/work/update", &at(winner_op, &title))
        .await;
    assert_eq!(again["result"]["work"], won["result"]["work"], "{again}");
    let other = winner
        .call("_ai.localix/work/update", &at(winner_op, "Else"))
        .await;
    assert_eq!(other["error"]["code"], -32602, "{other}");

    // A create whose connection closes before its answer, sent again on a new one: one task.
    let lost_op = json!({ "operationId": "c-2", "root": rig.a, "title": "Sent once" });
    ci.ask("_ai.localix/work/create", &lost_op).await;
    drop(ci);
    let mut ci = rig.ci().await;
    let made = ci.result("_ai.localix/work/create", &lost_op).await;
    assert_eq!(made["work"]["title"], "Sent once");

    by_local.catch_up(&mut local).await;
    by_ci.catch_up(&mut ci).await;
    let fresh = Mirror::load(&mut local, &rig.a).await;
    assert_eq!(by_local.tasks, fresh.tasks);
    assert_eq!(by_ci.tasks, fresh.tasks);
    let sent_once = fresh
        .tasks
        .values()
        .filter(|task| task["title"] == "Sent once")
        .count();
    assert_eq!(sent_once, 1, "{:?}", fresh.tasks);
    assert_eq!(fresh.tasks[task["workId"].as_str().unwrap()]["revision"], 2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_restart_resets_old_cursors_and_the_lists_give_the_same_tasks() {
    let mut rig = Rig::start().await;
    let mut local = rig.local().await;
    let mut held = Mirror::load(&mut local, &rig.a).await;
    let task = create(&mut local, "l-1", &rig.a, "One").await;
    rename(&mut local, "l-2", &task, "Two").await;
    create(&mut local, "l-3", &rig.a, "Three").await;
    held.catch_up(&mut local).await.unwrap();
    let before = held.tasks.clone();

    drop(local);
    rig.restart().await;
    let mut local = rig.local().await;
    assert!(
        held.catch_up(&mut local).await.is_none(),
        "another run's cursor resets"
    );
    assert_eq!(held.tasks, before);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn more_changes_than_kept_reset_the_cursor_and_the_lists_restore() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let mut task = create(&mut local, "l-0", &rig.a, "Title 0").await;
    let mut held = Mirror::load(&mut local, &rig.a).await;
    for n in 1..=1001 {
        task = rename(&mut local, &format!("l-{n}"), &task, &format!("Title {n}")).await;
    }
    assert!(
        held.catch_up(&mut local).await.is_none(),
        "a cursor past the kept changes resets"
    );
    let id = task["workId"].as_str().unwrap();
    assert_eq!(held.tasks[id], task);
    assert_eq!(task["revision"], 1002);
}
