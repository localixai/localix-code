//! Property (V1): whatever changes several clients send at once, and whatever the store answers
//! each write, the work every client reads is the model's: each change applied in the order sent,
//! one at a time, a change at a stale revision refused, a change that changes nothing never
//! written, a write the store refused leaving nothing behind, a deleted task gone for every
//! change after it. And `since` from the cursor read before any change gives every task kept,
//! once, as it is now, and every task made and deleted since as deleted. Seeded, so a failure
//! repeats.

use std::collections::{BTreeMap, BTreeSet};

use localixd_contracts::frame::ReqId;
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};
use serde_json::{Value, json};

use crate::kit::{call, device, hold, waiting};
use crate::rig::{CWD, Rig};

/// One request of a batch.
#[derive(Debug, Clone)]
enum Ask {
    Create(u8),
    Update {
        pick: usize,
        title: Option<u8>,
        archived: Option<bool>,
    },
    Delete(usize),
}

fn ask() -> impl Strategy<Value = Ask> {
    prop_oneof![
        (0_u8..3).prop_map(Ask::Create),
        (
            any::<usize>(),
            proptest::option::of(0_u8..3),
            proptest::option::of(any::<bool>())
        )
            .prop_map(|(pick, title, archived)| Ask::Update {
                pick,
                title,
                archived
            }),
        any::<usize>().prop_map(Ask::Delete),
    ]
}

/// A task as the model holds it.
#[derive(Debug, Clone, PartialEq)]
struct Task {
    title: String,
    revision: u64,
    archived: bool,
}

/// Every task kept, by id, as the work lists it (open and archived).
fn read_all(rig: &mut Rig, conn: localixd_core::ConnId) -> BTreeMap<String, Task> {
    let mut all = BTreeMap::new();
    for archived in [false, true] {
        let page = call(
            rig,
            conn,
            "_ai.localix/work/list",
            json!({ "root": CWD, "archived": archived }),
        );
        let Ok(page) = page else { continue };
        for work in page["work"].as_array().unwrap() {
            all.insert(work["workId"].as_str().unwrap().to_owned(), of(work));
        }
    }
    all
}

fn of(work: &Value) -> Task {
    Task {
        title: work["title"].as_str().unwrap().to_owned(),
        revision: work["revision"].as_u64().unwrap(),
        archived: work.get("archivedAt").is_some(),
    }
}

/// A request sent: by whom, its id, what it asked, and for an update the task and revision read.
struct Sent {
    conn: localixd_core::ConnId,
    req: ReqId,
    asked: Ask,
    read: Option<(String, u64)>,
}

/// Sends a batch at once while the store holds its writes; an update names a task the model
/// holds, at the revision the model reads.
fn send(
    rig: &mut Rig,
    conns: [localixd_core::ConnId; 2],
    model: &BTreeMap<String, Task>,
    asks: &[Ask],
    n: &mut u32,
) -> Vec<Sent> {
    let ids: Vec<String> = model.keys().cloned().collect();
    let mut sent = Vec::new();
    for (at, asked) in asks.iter().enumerate() {
        *n += 1;
        let (method, params, read) = match asked {
            Ask::Create(title) => {
                let params = json!({ "operationId": format!("op-{n}"), "root": CWD, "title": format!("T{title}") });
                ("create", params, None)
            }
            Ask::Update {
                pick,
                title,
                archived,
            } => {
                let Some(id) = ids.get(pick % ids.len().max(1)) else {
                    continue;
                };
                let revision = model[id].revision;
                let mut params =
                    json!({ "operationId": format!("op-{n}"), "workId": id, "revision": revision });
                if let Some(title) = title {
                    params["title"] = json!(format!("T{title}"));
                }
                if let Some(archived) = archived {
                    params["archived"] = json!(archived);
                }
                ("update", params, Some((id.clone(), revision)))
            }
            Ask::Delete(pick) => {
                let Some(id) = ids.get(pick % ids.len().max(1)) else {
                    continue;
                };
                let revision = model[id].revision;
                let params =
                    json!({ "operationId": format!("op-{n}"), "workId": id, "revision": revision });
                ("delete", params, Some((id.clone(), revision)))
            }
        };
        let conn = conns[at % 2];
        let req = rig.request(conn, &format!("_ai.localix/work/{method}"), params);
        sent.push(Sent {
            conn,
            req,
            asked: asked.clone(),
            read,
        });
    }
    sent
}

/// Sends a batch, lets its writes go in turn as `kept` says, and holds each answer to the model,
/// which takes the same changes one at a time in the order sent.
fn batch(
    rig: &mut Rig,
    conns: [localixd_core::ConnId; 2],
    model: &mut BTreeMap<String, Task>,
    asks: &[Ask],
    kept: &mut impl Iterator<Item = bool>,
    n: &mut u32,
) {
    hold(rig);
    let sent = send(rig, conns, model, asks, n);
    let mut outcomes = Vec::new();
    while waiting(rig) > 0 {
        let ok = kept.next().unwrap_or(true);
        outcomes.push(ok);
        crate::kit::let_go(rig, ok);
    }
    rig.store_held = None;
    let mut outcomes = outcomes.into_iter();
    let got: BTreeMap<_, _> = conns.iter().map(|conn| (*conn, rig.drain(*conn))).collect();
    for Sent {
        conn,
        req,
        asked,
        read,
    } in sent
    {
        let answer = Rig::answer_to(&got[&conn], req);
        judge(model, &mut outcomes, asked, read, answer);
    }
}

/// One answer held to the model, which takes the change it asked as the store kept it.
fn judge(
    model: &mut BTreeMap<String, Task>,
    outcomes: &mut impl Iterator<Item = bool>,
    asked: Ask,
    read: Option<(String, u64)>,
    answer: Result<Value, i32>,
) {
    let (id, before, after) = match (asked, read) {
        (Ask::Create(title), _) => {
            let ok = outcomes.next().unwrap();
            assert_eq!(
                answer.is_ok(),
                ok,
                "a create is answered as the store kept it"
            );
            if let Ok(made) = answer {
                let id = made["work"]["workId"].as_str().unwrap().to_owned();
                MADE.with(|made| made.borrow_mut().insert(id.clone()));
                model.insert(
                    id,
                    Task {
                        title: format!("T{title}"),
                        revision: 1,
                        archived: false,
                    },
                );
            }
            return;
        }
        (Ask::Update { .. } | Ask::Delete(_), None) => return,
        (_, Some((id, _))) if !model.contains_key(&id) => {
            assert_eq!(answer.unwrap_err(), -32602, "deleted earlier in the batch");
            return;
        }
        (Ask::Delete(_), Some((id, revision))) => {
            if model[&id].revision != revision {
                assert_eq!(answer.unwrap_err(), -32013, "stale");
                return;
            }
            let ok = outcomes.next().unwrap();
            assert_eq!(
                answer.is_ok(),
                ok,
                "a delete is answered as the store kept it"
            );
            if ok {
                model.remove(&id);
            }
            return;
        }
        (
            Ask::Update {
                title, archived, ..
            },
            Some((id, revision)),
        ) => {
            let task = model[&id].clone();
            if task.revision != revision {
                assert_eq!(answer.unwrap_err(), -32013, "stale");
                return;
            }
            let mut after = task.clone();
            if let Some(title) = title {
                after.title = format!("T{title}");
            }
            if let Some(archived) = archived {
                after.archived = archived;
            }
            (id, task, after)
        }
    };
    if after == before {
        assert!(answer.is_ok(), "nothing to change is answered");
        return;
    }
    let ok = outcomes.next().unwrap();
    assert_eq!(answer.is_ok(), ok);
    if ok {
        model.insert(
            id,
            Task {
                revision: before.revision + 1,
                ..after
            },
        );
    }
}

thread_local! {
    /// Every task made in the case running, deleted or not.
    static MADE: std::cell::RefCell<BTreeSet<String>> = const { std::cell::RefCell::new(BTreeSet::new()) };
}

proptest! {
    #![proptest_config(Config { cases: 48, rng_seed: RngSeed::Fixed(20_261_212), failure_persistence: None, ..Config::default() })]

    #[test]
    fn the_work_read_is_the_models_whatever_is_sent_at_once_and_whatever_the_store_answers(
        batches in proptest::collection::vec(proptest::collection::vec(ask(), 1..5), 1..8),
        kept in proptest::collection::vec(prop_oneof![4 => Just(true), 1 => Just(false)], 64),
    ) {
        MADE.with(|made| made.borrow_mut().clear());
        let mut rig = Rig::new();
        let desk = rig.client_with(device("desk", None));
        let web = rig.client_with(device("web", None));
        let start = call(&mut rig, desk, "_ai.localix/work/list", json!({ "root": CWD })).unwrap()["cursor"].clone();
        let (mut model, mut kept, mut n) = (BTreeMap::new(), kept.into_iter(), 0);
        for asks in &batches {
            batch(&mut rig, [desk, web], &mut model, asks, &mut kept, &mut n);
            prop_assert_eq!(&read_all(&mut rig, desk), &model);
        }
        let since = call(&mut rig, desk, "_ai.localix/work/since", json!({ "cursor": start })).unwrap();
        let given: BTreeMap<String, Task> = since["work"].as_array().unwrap().iter()
            .map(|work| (work["workId"].as_str().unwrap().to_owned(), of(work))).collect();
        prop_assert_eq!(given.len(), since["work"].as_array().unwrap().len(), "each task once");
        prop_assert_eq!(&given, &model);
        let gone: BTreeSet<String> = since["deleted"].as_array().into_iter().flatten()
            .map(|gone| gone["workId"].as_str().unwrap().to_owned()).collect();
        let made = MADE.with(|made| made.borrow().clone());
        let deleted: BTreeSet<String> = made.difference(&model.keys().cloned().collect()).cloned().collect();
        prop_assert_eq!(gone, deleted, "every task made and deleted, as deleted");
    }
}
