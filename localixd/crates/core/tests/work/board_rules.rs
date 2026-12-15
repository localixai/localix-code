//! Who may do what on the board, and the project's limit: a worker changes only its own task or
//! one nobody holds and names only itself, only a person moves a task into `done`, the agent or a
//! worker taking a task into `doing` holds it and is refused past the limit (a blocked task not
//! counted, a person going past it), and the limit set once per operation, told as
//! `work/projectChanged` and given by `work/since` to the devices that may read the project.

use serde_json::{Value, json};

use crate::board::{made_in, reason, update};
use crate::kit::{call, create, device, told};
use crate::rig::{CWD, Rig};

#[test]
fn a_worker_changes_only_its_own_task_or_one_nobody_holds_and_only_a_person_accepts() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let tests = json!({ "kind": "worker", "name": "tests" });
    let ui = json!({ "kind": "worker", "name": "ui" });
    let task = made_in(&mut rig, desk, "a", "todo");
    let taken = update(
        &mut rig,
        desk,
        "op-1",
        &task,
        json!({ "column": "doing", "actor": tests }),
    );
    let taken = taken.unwrap();
    assert_eq!(taken["worker"], "tests", "a worker taking a task holds it");
    let by = &taken["steps"].as_array().unwrap().last().unwrap()["by"];
    assert_eq!(by, &tests);
    let other = update(
        &mut rig,
        desk,
        "op-2",
        &taken,
        json!({ "comment": "mine", "actor": ui }),
    );
    assert!(reason(other.unwrap_err()).contains("tests"));
    let named = update(
        &mut rig,
        desk,
        "op-3",
        &taken,
        json!({ "worker": "ui", "actor": tests }),
    );
    assert!(reason(named.unwrap_err()).contains("only itself"));
    let fields = json!({ "column": "review", "result": "Done, tested.", "actor": tests });
    let handed = update(&mut rig, desk, "op-4", &taken, fields).unwrap();
    let steps = handed["steps"].as_array().unwrap();
    let (moved, said) = (&steps[steps.len() - 2], &steps[steps.len() - 1]);
    assert_eq!(
        (moved["to"].clone(), said["text"].clone()),
        (json!("review"), json!("Done, tested."))
    );
    for actor in [tests, json!({ "kind": "agent" })] {
        let accepted = update(
            &mut rig,
            desk,
            "op-5",
            &handed,
            json!({ "column": "done", "actor": actor }),
        );
        assert!(reason(accepted.unwrap_err()).contains("only a person"));
    }
    let accepted = update(&mut rig, desk, "op-6", &handed, json!({ "column": "done" })).unwrap();
    assert_eq!(accepted["column"], "done");
    let deleted = call(
        &mut rig,
        desk,
        "_ai.localix/work/delete",
        json!({ "operationId": "op-7",
        "workId": accepted["workId"], "revision": accepted["revision"], "actor": ui }),
    );
    assert!(
        reason(deleted.unwrap_err()).contains("tests"),
        "nor deletes another's"
    );
}

#[test]
fn a_worker_or_the_agent_past_the_limit_is_refused_and_a_person_goes_past_it() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let web = rig.client_with(device("web", None));
    let tests = json!({ "kind": "worker", "name": "tests" });
    let [a, b, c, d] = ["a", "b", "c", "d"].map(|name| made_in(&mut rig, desk, name, "todo"));
    let doing = |actor: &Value| json!({ "column": "doing", "actor": actor });
    let a = update(&mut rig, desk, "op-1", &a, doing(&tests)).unwrap();
    let past = update(&mut rig, desk, "op-2", &b, doing(&tests)).unwrap_err();
    assert!(reason(past).contains("limit is 1"));
    let agent = json!({ "kind": "agent" });
    let _ = update(&mut rig, desk, "op-3", &c, doing(&agent)).unwrap();
    assert!(
        reason(update(&mut rig, desk, "op-4", &d, doing(&agent)).unwrap_err()).contains("agent")
    );
    let person = update(&mut rig, desk, "op-5", &b, json!({ "column": "doing" })).unwrap();
    assert_eq!(person["column"], "doing", "a person may go past it");
    // A blocked task does not count, and leaving doing unblocks it.
    let blocked = update(
        &mut rig,
        desk,
        "op-6",
        &a,
        json!({ "blocked": "waits", "actor": tests }),
    );
    let blocked = blocked.unwrap();
    let d = update(&mut rig, desk, "op-7", &d, doing(&tests)).unwrap();
    assert_eq!(d["worker"], "tests");
    let back = update(
        &mut rig,
        desk,
        "op-8",
        &blocked,
        json!({ "column": "todo" }),
    )
    .unwrap();
    assert!(
        back.get("blocked").is_none(),
        "unblocked as it leaves doing"
    );
    // The limit raised: told, and kept for the next take.
    told(&mut rig, web);
    let limit = json!({ "operationId": "op-9", "root": CWD, "doing": 2 });
    let set = call(&mut rig, desk, "_ai.localix/work/limit", limit.clone()).unwrap();
    assert_eq!(set["project"]["doingLimit"], 2);
    let heard: Vec<Value> = rig
        .drain(web)
        .into_iter()
        .filter_map(|got| match got {
            crate::rig::Got::Note("_ai.localix/work/projectChanged", note) => Some(note),
            crate::rig::Got::Answer(..)
            | crate::rig::Got::Note(..)
            | crate::rig::Got::Ask(..)
            | crate::rig::Got::Withdraw(_) => None,
        })
        .collect();
    assert_eq!(heard.len(), 1);
    assert_eq!(heard[0]["project"], set["project"]);
    assert_eq!(
        call(&mut rig, desk, "_ai.localix/work/limit", limit),
        Ok(set),
        "once per operation"
    );
    let page = call(
        &mut rig,
        desk,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    assert_eq!(page["doingLimit"], 2);
    let ten = json!({ "operationId": "op-10", "root": CWD, "doing": 10 });
    assert_eq!(
        call(&mut rig, desk, "_ai.localix/work/limit", ten)
            .unwrap_err()
            .0,
        -32602
    );
}

#[test]
fn since_gives_a_projects_limit_changed_after_the_cursor_to_a_device_that_may_read_it() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let elsewhere = rig.client_with(device("elsewhere", Some(&["/elsewhere"])));
    create(&mut rig, desk, "op-1", "One").unwrap();
    let page = call(
        &mut rig,
        desk,
        "_ai.localix/work/list",
        json!({ "root": CWD }),
    )
    .unwrap();
    let limit = json!({ "operationId": "op-2", "projectId": page["projectId"], "doing": 3 });
    let set = call(&mut rig, desk, "_ai.localix/work/limit", limit).unwrap();
    let since = json!({ "cursor": page["cursor"] });
    let seen = call(&mut rig, desk, "_ai.localix/work/since", since.clone()).unwrap();
    assert_eq!(seen["projects"], json!([set["project"]]));
    assert_eq!(seen["work"], json!([]));
    let unseen = call(&mut rig, elsewhere, "_ai.localix/work/since", since).unwrap();
    assert!(unseen.get("projects").is_none(), "{unseen}");
    let theirs = json!({ "operationId": "op-3", "projectId": page["projectId"], "doing": 2 });
    let refused = call(&mut rig, elsewhere, "_ai.localix/work/limit", theirs).unwrap_err();
    assert_eq!(refused.0, -32602, "a project it may not read is none");
}
