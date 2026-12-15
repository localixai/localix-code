//! A task's links (`resources`, S1): added and taken off by `work/update` at a revision, each
//! once in the order added, at most 32; a file or branch seen only with `files.read`, a terminal
//! only with `terminals.shell`; a device adds and takes off only links it may see, so the others
//! stay; a terminal that is not open (or not reachable) is refused.

use localixd_contracts::access::{Capability, Decision};
use localixd_core::ConnId;
use proptest::prelude::*;
use serde_json::{Value, json};

use crate::kit::{call, create, device};
use crate::rig::Rig;

fn file(path: &str) -> Value {
    json!({ "kind": "file", "path": path })
}

fn relink(
    rig: &mut Rig,
    conn: ConnId,
    task: &Value,
    op: &str,
    add: &[Value],
    remove: &[Value],
) -> Result<Value, (i32, Value)> {
    let mut params =
        json!({ "operationId": op, "workId": task["workId"], "revision": task["revision"] });
    if !add.is_empty() {
        params["addResources"] = json!(add);
    }
    if !remove.is_empty() {
        params["removeResources"] = json!(remove);
    }
    call(rig, conn, "_ai.localix/work/update", params).map(|kept| kept["work"].clone())
}

#[test]
fn links_are_added_once_in_order_and_taken_off_at_a_revision() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let task = create(&mut rig, desk, "a", "Review").unwrap();
    let branch = json!({ "kind": "gitBranch", "repoPath": "vendored", "branch": "fix/login" });
    let task = relink(
        &mut rig,
        desk,
        &task,
        "l1",
        &[file("b.rs"), branch.clone(), file("a.rs")],
        &[],
    )
    .unwrap();
    assert_eq!(
        task["resources"],
        json!([file("b.rs"), branch, file("a.rs")])
    );
    assert_eq!(task["revision"], 2);
    let same = relink(&mut rig, desk, &task, "l2", &[file("a.rs")], &[]).unwrap();
    assert_eq!(
        same, task,
        "a link held already: nothing changes, nothing written"
    );
    let task = relink(
        &mut rig,
        desk,
        &task,
        "l3",
        &[],
        &[file("b.rs"), file("never.rs")],
    )
    .unwrap();
    assert_eq!(task["resources"].as_array().unwrap().len(), 2);
    assert_eq!(task["revision"], 3);
    let stale = json!({ "revision": 2, "workId": task["workId"] });
    assert_eq!(
        relink(&mut rig, desk, &stale, "l4", &[file("c.rs")], &[])
            .unwrap_err()
            .0,
        -32013
    );
    let all = relink(&mut rig, desk, &task, "l5", &[], &[file("a.rs")]).unwrap();
    let left = relink(
        &mut rig,
        desk,
        &all,
        "l6",
        &[],
        &[all["resources"][0].clone()],
    )
    .unwrap();
    assert!(
        left.get("resources").is_none(),
        "no link left: absent, {left}"
    );
}

#[test]
fn at_most_32_links_and_a_terminal_must_be_open() {
    let mut rig = Rig::new();
    let mut shell = device("desk", None);
    shell.decisions = shell
        .decisions
        .with(Capability::TerminalsShell, Decision::Allow);
    let desk = rig.client_with(shell);
    let task = create(&mut rig, desk, "a", "Review").unwrap();
    let many: Vec<Value> = (0..32).map(|n| file(&format!("f{n}.rs"))).collect();
    let task = relink(&mut rig, desk, &task, "m", &many, &[]).unwrap();
    let (code, _) = relink(&mut rig, desk, &task, "n", &[file("one-more.rs")], &[]).unwrap_err();
    assert_eq!(code, -32602, "a 33rd link");
    let terminal = json!({ "kind": "terminal", "terminalId": "t-none" });
    let (code, data) =
        relink(&mut rig, desk, &task, "t", &[terminal], &[file("f0.rs")]).unwrap_err();
    assert_eq!(code, -32602, "{data}");
    let bad = json!({ "kind": "file", "path": "../outside" });
    assert_eq!(
        relink(&mut rig, desk, &task, "b", &[bad], &[])
            .unwrap_err()
            .0,
        -32602
    );
}

#[test]
fn a_device_sees_adds_and_takes_off_only_the_links_its_grant_lets_it_see() {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let mut blind = device("blind", None);
    blind.decisions = blind.decisions.with(Capability::FilesRead, Decision::Deny);
    let blind = rig.client_with(blind);
    let task = create(&mut rig, desk, "a", "Review").unwrap();
    let task = relink(&mut rig, desk, &task, "l1", &[file("secret.rs")], &[]).unwrap();
    let seen = call(
        &mut rig,
        blind,
        "_ai.localix/work/get",
        json!({ "workId": task["workId"] }),
    )
    .unwrap();
    assert!(seen["work"].get("resources").is_none(), "{seen}");
    let at = &seen["work"];
    let (code, _) = relink(&mut rig, blind, at, "b1", &[], &[file("secret.rs")]).unwrap_err();
    assert_eq!(code, -32003, "it may not take off a link it may not see");
    let (code, _) = relink(&mut rig, blind, at, "b2", &[file("mine.rs")], &[]).unwrap_err();
    assert_eq!(code, -32003, "nor add one");
    let renamed =
        json!({ "operationId": "b3", "workId": task["workId"], "revision": 2, "title": "Renamed" });
    call(&mut rig, blind, "_ai.localix/work/update", renamed).unwrap();
    let now = call(
        &mut rig,
        desk,
        "_ai.localix/work/get",
        json!({ "workId": task["workId"] }),
    )
    .unwrap();
    assert_eq!(
        now["work"]["resources"],
        json!([file("secret.rs")]),
        "its change kept the link it could not see"
    );
}

/// One change of the property: the desk adds and takes off links of a small pool, or the blind
/// device renames the task.
#[derive(Debug, Clone)]
enum Step {
    Relink { add: Vec<u8>, remove: Vec<u8> },
    Rename(u8),
}

fn pool(n: u8) -> Value {
    match n % 4 {
        0 => file(&format!("f{n}.rs")),
        1 => json!({ "kind": "gitBranch", "branch": format!("b{n}") }),
        2 => json!({ "kind": "gitBranch", "repoPath": "sub", "branch": format!("b{n}") }),
        _ => file(&format!("dir{n}/x")),
    }
}

proptest! {
    #![proptest_config(proptest::test_runner::Config { cases: 48, rng_seed: proptest::test_runner::RngSeed::Fixed(20_261_212), failure_persistence: None, ..Default::default() })]

    /// Whatever is added and taken off, the links are the model's ordered set: each once, in the
    /// order first added, one taken off gone, at most 32; and a device that may not see them
    /// changes the task without losing one.
    #[test]
    fn the_links_are_the_models_ordered_set_and_a_blind_change_keeps_them(
        steps in proptest::collection::vec(proptest::prop_oneof![
            (proptest::collection::vec(0_u8..12, 0..4), proptest::collection::vec(0_u8..12, 0..3))
                .prop_map(|(add, remove)| Step::Relink { add, remove }),
            (0_u8..4).prop_map(Step::Rename),
        ], 1..16),
    ) {
        let mut rig = Rig::new();
        let desk = rig.client_with(device("desk", None));
        let mut blind = device("blind", None);
        blind.decisions = blind.decisions.with(Capability::FilesRead, Decision::Deny);
        let blind = rig.client_with(blind);
        let mut task = create(&mut rig, desk, "a", "Task").unwrap();
        let mut model: Vec<Value> = Vec::new();
        for (n, step) in steps.iter().enumerate() {
            let op = format!("op-{n}");
            match step {
                Step::Relink { add, remove } => {
                    if add.is_empty() && remove.is_empty() {
                        continue;
                    }
                    let (add, remove): (Vec<Value>, Vec<Value>) =
                        (add.iter().map(|n| pool(*n)).collect(), remove.iter().map(|n| pool(*n)).collect());
                    task = relink(&mut rig, desk, &task, &op, &add, &remove).unwrap();
                    model.retain(|held| !remove.contains(held));
                    for link in add {
                        if !model.contains(&link) {
                            model.push(link);
                        }
                    }
                }
                Step::Rename(title) => {
                    let rename = json!({ "operationId": op, "workId": task["workId"],
                        "revision": task["revision"], "title": format!("T{title}") });
                    call(&mut rig, blind, "_ai.localix/work/update", rename).unwrap();
                    task = call(&mut rig, desk, "_ai.localix/work/get", json!({ "workId": task["workId"] })).unwrap()["work"].clone();
                }
            }
            let held = task.get("resources").cloned().unwrap_or(json!([]));
            prop_assert_eq!(&held, &json!(model), "after {:?}", step);
        }
    }
}
