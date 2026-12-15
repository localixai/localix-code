//! Property (V1): whatever tasks are made in which columns and moved where, before which task or
//! to a column's end, and however often into one gap (so the column is numbered again), the
//! board every client reads is the model's: each column a list, a task made at its end, a task
//! moved taken out of its column and put before the one named or at the end. Each column read by
//! the places the daemon gave, the lowest first, is that list; places are unique in a column and
//! within what a client's number holds. Seeded, so a failure repeats.

use std::collections::BTreeMap;

use localixd_contracts::wire::MAX_SAFE;
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};
use serde_json::{Value, json};

use crate::board::{made_in, update};
use crate::kit::{call, device};
use crate::rig::{CWD, Rig};

const COLUMNS: [&str; 6] = ["backlog", "todo", "doing", "review", "done", "discarded"];

/// One step of the board.
#[derive(Debug, Clone)]
enum Ask {
    /// A task made in a column.
    Make(usize),
    /// A task moved to a column, before the task at a place there or to its end.
    Move {
        pick: usize,
        column: usize,
        before: Option<usize>,
    },
    /// A task and another of its column moved in turn before the first one there, again and
    /// again: the gap there halves each time until there is none.
    Squeeze { pick: usize, times: u8 },
}

fn ask() -> impl Strategy<Value = Ask> {
    prop_oneof![
        3 => (0..COLUMNS.len()).prop_map(Ask::Make),
        4 => (any::<usize>(), 0..COLUMNS.len(), proptest::option::of(any::<usize>()))
            .prop_map(|(pick, column, before)| Ask::Move { pick, column, before }),
        1 => (any::<usize>(), 1_u8..24).prop_map(|(pick, times)| Ask::Squeeze { pick, times }),
    ]
}

/// Every task listed, by id.
fn read_all(rig: &mut Rig, conn: localixd_core::ConnId) -> BTreeMap<String, Value> {
    let page = call(rig, conn, "_ai.localix/work/list", json!({ "root": CWD }));
    let Ok(page) = page else {
        return BTreeMap::new();
    };
    (page["work"].as_array().unwrap().iter())
        .map(|work| (work["workId"].as_str().unwrap().to_owned(), work.clone()))
        .collect()
}

/// Each column's task ids by the places the daemon gave.
fn columns(all: &BTreeMap<String, Value>) -> Vec<Vec<String>> {
    COLUMNS
        .iter()
        .map(|column| {
            let mut tasks: Vec<(u64, &String)> = (all.iter())
                .filter(|(_, work)| work["column"] == *column)
                .map(|(id, work)| (work["order"].as_u64().unwrap(), id))
                .collect();
            tasks.sort();
            let places: Vec<u64> = tasks.iter().map(|(order, _)| *order).collect();
            let mut unique = places.clone();
            unique.dedup();
            assert_eq!(unique, places, "places are unique in {column}");
            assert!(places.iter().all(|place| *place <= MAX_SAFE));
            tasks.into_iter().map(|(_, id)| id.clone()).collect()
        })
        .collect()
}

/// Moves `id` in the model to `column`, before `before` or at the end.
fn moved(model: &mut [Vec<String>], id: &str, column: usize, before: Option<&str>) {
    for list in model.iter_mut() {
        list.retain(|held| held != id);
    }
    let list = &mut model[column];
    let at = before
        .and_then(|before| list.iter().position(|held| held == before))
        .unwrap_or(list.len());
    list.insert(at, id.to_owned());
}

fn run(asks: Vec<Ask>) {
    let mut rig = Rig::new();
    let desk = rig.client_with(device("desk", None));
    let mut model: Vec<Vec<String>> = vec![Vec::new(); COLUMNS.len()];
    let mut ops = 0_u32;
    let mut op = || {
        ops += 1;
        format!("op-{ops}")
    };
    for ask in asks {
        let all = read_all(&mut rig, desk);
        let ids: Vec<&String> = all.keys().collect();
        match ask {
            Ask::Make(column) => {
                let made = made_in(&mut rig, desk, &op(), COLUMNS[column]);
                model[column].push(made["workId"].as_str().unwrap().to_owned());
            }
            Ask::Move { .. } | Ask::Squeeze { .. } if ids.is_empty() => {}
            Ask::Move {
                pick,
                column,
                before,
            } => {
                let id = ids[pick % ids.len()].clone();
                let others: Vec<&String> =
                    (model[column].iter()).filter(|held| **held != id).collect();
                let before = before
                    .filter(|_| !others.is_empty())
                    .map(|at| others[at % others.len()].clone());
                let mut fields = json!({ "column": COLUMNS[column] });
                if let Some(before) = &before {
                    fields["before"] = json!(before);
                }
                update(&mut rig, desk, &op(), &all[&id], fields).unwrap();
                moved(&mut model, &id, column, before.as_deref());
            }
            Ask::Squeeze { pick, times } => {
                let id = ids[pick % ids.len()].clone();
                let column = COLUMNS
                    .iter()
                    .position(|c| all[&id]["column"] == *c)
                    .unwrap();
                let others: Vec<String> = (model[column].iter())
                    .filter(|held| **held != id)
                    .cloned()
                    .collect();
                let [first, partner, ..] = others.as_slice() else {
                    continue;
                };
                // The two in turn before the first: each lands in the middle of the gap the
                // other left, so the gap halves each time until the column is numbered again.
                for _ in 0..times {
                    for mover in [&id, partner] {
                        let all = read_all(&mut rig, desk);
                        let fields = json!({ "before": first });
                        update(&mut rig, desk, &op(), &all[mover], fields).unwrap();
                        moved(&mut model, mover, column, Some(first));
                    }
                }
            }
        }
        assert_eq!(columns(&read_all(&mut rig, desk)), model);
    }
}

proptest! {
    #![proptest_config(Config { cases: 32, rng_seed: RngSeed::Fixed(20_261_213), failure_persistence: None, ..Config::default() })]

    #[test]
    fn every_column_reads_in_the_models_order(asks in proptest::collection::vec(ask(), 1..40)) {
        run(asks);
    }
}
