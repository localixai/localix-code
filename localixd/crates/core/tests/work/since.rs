//! `_ai.localix/work/since`: a client that comes back is given each task changed after its
//! cursor once, as it is now; one that paged a list while tasks changed misses none of them
//! when it asks with the first page's cursor; a cursor of another run, ahead of this one, older
//! than is kept or from before the grants changed is lost, and the client reads the lists again;
//! and nothing reaches a device that may no longer read it (S1).

use localixd_core::Input;
use serde_json::{Value, json};

use crate::kit::{call, create, device, told};
use crate::rig::{CWD, Rig};

fn since(rig: &mut Rig, conn: localixd_core::ConnId, cursor: &Value) -> Value {
    call(
        rig,
        conn,
        "_ai.localix/work/since",
        json!({ "cursor": cursor }),
    )
    .unwrap()
}

fn rename(
    rig: &mut Rig,
    conn: localixd_core::ConnId,
    task: &Value,
    op: &str,
    title: &str,
) -> Value {
    let params = json!({ "operationId": op, "workId": task["workId"], "revision": task["revision"], "title": title });
    call(rig, conn, "_ai.localix/work/update", params).unwrap()["work"].clone()
}

fn first_page(rig: &mut Rig, conn: localixd_core::ConnId) -> Value {
    call(rig, conn, "_ai.localix/work/list", json!({ "root": CWD })).unwrap()
}

#[test]
fn a_client_that_comes_back_is_given_each_task_it_missed_once_as_it_is_now() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let cursor = first_page(&mut rig, web)["cursor"].clone();
    let one = create(&mut rig, desk, "op-1", "One").unwrap();
    let two = create(&mut rig, desk, "op-2", "Two").unwrap();
    let one = rename(&mut rig, desk, &one, "op-3", "One, renamed");
    told(&mut rig, web);
    let missed = since(&mut rig, web, &cursor);
    assert_eq!(
        missed["work"],
        json!([two, one]),
        "the least recently changed first"
    );
    assert!(missed.get("reset").is_none());
    let nothing = since(&mut rig, web, &missed["cursor"]);
    assert_eq!(nothing["work"], json!([]));
}

#[test]
fn each_change_told_carries_the_cursor_that_since_continues_from() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    create(&mut rig, desk, "op-1", "One").unwrap();
    let note = rig
        .drain(web)
        .into_iter()
        .find_map(|got| match got {
            crate::rig::Got::Note("_ai.localix/work/changed", note) => Some(note),
            crate::rig::Got::Answer(..)
            | crate::rig::Got::Note(..)
            | crate::rig::Got::Ask(..)
            | crate::rig::Got::Withdraw(_) => None,
        })
        .unwrap();
    let after = since(&mut rig, web, &note["cursor"]);
    assert_eq!(
        after["work"],
        json!([]),
        "nothing after the change it was told"
    );
    assert_eq!(after["cursor"], note["cursor"]);
}

#[test]
fn a_task_changed_while_the_pages_are_read_is_given_by_the_first_pages_cursor() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    for n in 0..150 {
        create(&mut rig, desk, &format!("op-{n}"), &format!("Task {n}")).unwrap();
    }
    let first = first_page(&mut rig, desk);
    assert_eq!(first["work"].as_array().unwrap().len(), 100);
    let next = json!({ "root": CWD, "page": first["nextPage"] });
    // A task the second page would hold changes before that page is read: it moves to the top.
    let peek = call(&mut rig, desk, "_ai.localix/work/list", next.clone()).unwrap();
    rig.now += 1_000;
    let late = rename(
        &mut rig,
        desk,
        &peek["work"][0],
        "op-late",
        "Changed while paging",
    );
    let second = call(&mut rig, desk, "_ai.localix/work/list", next).unwrap();
    let ids = |page: &Value| {
        page["work"]
            .as_array()
            .unwrap()
            .iter()
            .map(|w| w["workId"].clone())
            .collect::<Vec<_>>()
    };
    assert!(!ids(&second).contains(&late["workId"]), "no page holds it");
    assert!(!ids(&first).contains(&late["workId"]));
    let caught = since(&mut rig, desk, &first["cursor"]);
    assert_eq!(caught["work"], json!([late]));
}

#[test]
fn a_cursor_of_another_run_ahead_or_older_than_is_kept_is_lost() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let start = first_page(&mut rig, desk)["cursor"].clone();
    let other = since(&mut rig, desk, &json!("zzzzzzzzzzzz:0"));
    assert_eq!(other["reset"], true, "another run");
    let epoch = start
        .as_str()
        .unwrap()
        .split(':')
        .next()
        .unwrap()
        .to_owned();
    let ahead = since(&mut rig, desk, &json!(format!("{epoch}:9")));
    assert_eq!(ahead["reset"], true, "ahead of this run");
    let mut task = create(&mut rig, desk, "op-0", "Task").unwrap();
    for n in 0..localixd_core::work::CHANGES_KEPT {
        task = rename(
            &mut rig,
            desk,
            &task,
            &format!("op-r{n}"),
            &format!("Title {n}"),
        );
    }
    let old = since(&mut rig, desk, &start);
    assert_eq!(
        (old["reset"].clone(), old["work"].clone()),
        (json!(true), json!([])),
        "older than is kept"
    );
}

#[test]
fn after_the_grants_change_a_cursor_is_lost_and_nothing_unreadable_is_given() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let phone = rig.client_with(device("phone", None));
    let task = create(&mut rig, desk, "op-1", "Secret").unwrap();
    let cursor = first_page(&mut rig, phone)["cursor"].clone();
    told(&mut rig, phone);
    let narrowed = device("phone", Some(&["/elsewhere"]));
    rig.feed(Input::Grants(vec![device("desk", None), narrowed]));
    rename(&mut rig, desk, &task, "op-2", "Still secret");
    assert!(told(&mut rig, phone).is_empty(), "not told");
    let after = since(&mut rig, phone, &cursor);
    assert_eq!(
        (after["reset"].clone(), after["work"].clone()),
        (json!(true), json!([]))
    );
    let again = since(&mut rig, phone, &after["cursor"]);
    assert_eq!(again["work"], json!([]), "nor given after the reset");
    let (code, _) = call(
        &mut rig,
        phone,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap_err();
    assert_eq!(code, -32003);
}

#[test]
fn the_same_grants_given_again_lose_no_cursor() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let grants = vec![device("desk", None)];
    rig.feed(Input::Grants(grants.clone()));
    let cursor = first_page(&mut rig, desk)["cursor"].clone();
    rig.feed(Input::Grants(grants));
    let after = since(&mut rig, desk, &cursor);
    assert!(after.get("reset").is_none(), "{after}");
}
