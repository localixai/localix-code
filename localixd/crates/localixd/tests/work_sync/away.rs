//! The cases where `ci` is not there for what happens: away while `local` works in both projects,
//! paging while tasks move between its pages, no longer reading while `local` changes on, and its
//! grant narrowed to the other project and widened again.

use std::collections::BTreeSet;
use std::time::Instant;

use serde_json::{Value, json};

use super::rig::{Mirror, Rig};
use super::{WITHIN, create, rename};

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_client_away_catches_up_with_no_gap_and_no_repeat() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let mut ci = rig.ci().await;
    let mut held = Mirror::load(&mut ci, &rig.a).await;
    drop(ci);

    let one = create(&mut local, "l-1", &rig.a, "One").await;
    let two = create(&mut local, "l-2", &rig.a, "Two").await;
    create(&mut local, "l-3", &rig.b, "Elsewhere").await;
    let one = rename(&mut local, "l-4", &one, "One again").await;
    rename(&mut local, "l-5", &one, "One last").await;
    let archive =
        json!({ "operationId": "l-6", "workId": two["workId"], "revision": 1, "archived": true });
    local.result("_ai.localix/work/update", &archive).await;

    let mut ci = rig.ci().await;
    let changed = held
        .catch_up(&mut ci)
        .await
        .expect("the same run: no reset");
    let ids: Vec<&Value> = changed.iter().map(|task| &task["workId"]).collect();
    let unique: BTreeSet<String> = ids.iter().map(ToString::to_string).collect();
    // Both projects `ci` may read, each changed task once, as it is now.
    assert_eq!(ids.len(), 3, "each changed task once: {changed:?}");
    assert_eq!(unique.len(), 3, "{changed:?}");
    assert!(
        changed.iter().any(|task| task["root"] == rig.b.as_str()),
        "{changed:?}"
    );
    assert_eq!(held.tasks, Mirror::load(&mut local, &rig.a).await.tasks);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_task_moving_between_pages_is_given_by_since() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let mut tasks = Vec::new();
    for n in 0..101 {
        tasks.push(create(&mut local, &format!("l-{n}"), &rig.a, &format!("Task {n}")).await);
    }
    let mut ci = rig.ci().await;
    let first = ci
        .result("_ai.localix/work/list", &json!({ "root": rig.a }))
        .await;
    assert_eq!(
        first["work"].as_array().unwrap().len(),
        100,
        "a page is 100"
    );
    // The oldest task, not on the first page, is changed: it moves to the front, past the page read.
    rename(&mut local, "l-moved", &tasks[0], "Moved").await;
    let rest = json!({ "root": rig.a, "page": first["nextPage"] });
    let second = ci.result("_ai.localix/work/list", &rest).await;

    let mut held = Mirror::load(&mut local, &rig.a).await;
    held.tasks.clear();
    held.hold(&first["work"]);
    held.hold(&second["work"]);
    let since = ci
        .result(
            "_ai.localix/work/since",
            &json!({ "cursor": first["cursor"] }),
        )
        .await;
    held.hold(&since["work"]);
    assert_eq!(held.tasks, Mirror::load(&mut local, &rig.a).await.tasks);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_client_that_stops_reading_holds_no_one_and_catches_up_after() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let mut task = create(&mut local, "l-0", &rig.a, "Title 0").await;
    let mut ci = rig.ci().await;
    let mut held = Mirror::load(&mut ci, &rig.a).await;
    // `ci` reads nothing more while `local` changes the task 300 times, each told to both.
    let started = Instant::now();
    for n in 1..=300 {
        task = rename(&mut local, &format!("l-{n}"), &task, &format!("Title {n}")).await;
    }
    assert!(
        started.elapsed() < WITHIN,
        "local waited on ci: {:?}",
        started.elapsed()
    );
    drop(ci);
    let mut ci = rig.ci().await;
    held.catch_up(&mut ci)
        .await
        .expect("the same run: no reset");
    assert_eq!(held.tasks[task["workId"].as_str().unwrap()], task);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_grant_narrowed_then_widened_shows_an_old_cursor_nothing_unreadable() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let task = create(&mut local, "l-1", &rig.a, "Secret plan").await;
    let mut ci = rig.ci().await;
    let held = Mirror::load(&mut ci, &rig.a).await;
    let old = held_cursor(&mut ci, &rig.a).await;

    rig.cli(&["devices", "set", "ci", "--folders", &rig.b])
        .await;
    ci.told("_ai.localix/access/changed").await;
    let renamed = rename(&mut local, "l-2", &task, "Secret plan, renamed").await;
    let elsewhere = create(&mut local, "l-3", &rig.b, "Visible").await;
    // The next change `ci` is told of is the one it may read: never the renamed task.
    assert_eq!(ci.told("_ai.localix/work/changed").await["work"], elsewhere);
    let since = ci
        .result("_ai.localix/work/since", &json!({ "cursor": old }))
        .await;
    assert_eq!(
        since["reset"], true,
        "a cursor from before the grant changed: {since}"
    );
    assert_eq!(since["work"], json!([]));
    let get = ci
        .call("_ai.localix/work/get", &json!({ "workId": task["workId"] }))
        .await;
    assert_eq!(
        get["error"]["code"], -32602,
        "unreadable reads as unknown: {get}"
    );
    assert!(!get.to_string().contains("Secret"), "{get}");

    rig.cli(&[
        "devices",
        "set",
        "ci",
        "--folders",
        &format!("{},{}", rig.a, rig.b),
    ])
    .await;
    ci.told("_ai.localix/access/changed").await;
    let since = ci
        .result("_ai.localix/work/since", &json!({ "cursor": old }))
        .await;
    assert_eq!(
        since["reset"], true,
        "still from before a grant changed: {since}"
    );
    let again = Mirror::load(&mut ci, &rig.a).await;
    assert_eq!(again.tasks[task["workId"].as_str().unwrap()], renamed);
    assert_eq!(again.tasks, Mirror::load(&mut local, &rig.a).await.tasks);
    drop(held);
}

/// The cursor a first page gives now.
async fn held_cursor(client: &mut super::wire::Client, root: &str) -> Value {
    client
        .result("_ai.localix/work/list", &json!({ "root": root }))
        .await["cursor"]
        .clone()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_task_deleted_while_a_client_was_away_is_forgotten_and_told_to_the_one_there() {
    let rig = Rig::start().await;
    let mut local = rig.local().await;
    let keep = create(&mut local, "l-1", &rig.a, "Keep").await;
    let drop_it = create(&mut local, "l-2", &rig.a, "Drop").await;
    let mut ci = rig.ci().await;
    let mut away = rig.ci().await;
    let mut away_held = Mirror::load(&mut away, &rig.a).await;
    drop(away);

    rig.cli(&["devices", "allow", "ci", "sessions.delete"])
        .await;
    ci.told("_ai.localix/access/changed").await;
    let mut held = Mirror::load(&mut ci, &rig.a).await;
    let delete = json!({ "operationId": "c-d", "workId": drop_it["workId"], "revision": 1 });
    let gone = ci.result("_ai.localix/work/delete", &delete).await;
    assert_eq!(
        local.told("_ai.localix/work/deleted").await["deleted"],
        gone["deleted"]
    );
    let again = ci.result("_ai.localix/work/delete", &delete).await;
    assert_eq!(again, gone, "sent again: as the first time");

    let mut away = rig.ci().await;
    away_held.catch_up(&mut away).await;
    held.catch_up(&mut ci).await;
    let now = Mirror::load(&mut local, &rig.a).await.tasks;
    assert_eq!(now.len(), 1, "{now:?}");
    assert!(now.contains_key(keep["workId"].as_str().unwrap()));
    assert_eq!(held.tasks, now);
    assert_eq!(
        away_held.tasks, now,
        "the grant changed, so the lists were read again"
    );
}
