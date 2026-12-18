//! Pool start deadlines and waiting-phase refusal tests (D3, S6).

use localixd_contracts::acp::Error;
use localixd_contracts::ext::harnesses::HarnessStateKind;
use serde_json::json;

use super::{ask, at, id, initialize, started, world};
use crate::effect::Effect;
use crate::harnesses::{Due, Event, INITIALIZE_MS};
use crate::machine;

#[test]
fn a_waiting_harness_whose_launch_disappeared_fails_its_queued_asks() {
    let mut world = world();
    ask(&mut world, "a").unwrap();
    let effects: Vec<Effect> = std::mem::take(&mut world.out);
    let (old, init) = started(&effects)[0];
    initialize(&mut world, old, init, Ok(json!({ "protocolVersion": 2 })));
    world.stop(&id("a"));
    world.out.clear();
    let queued = ask(&mut world, "a").unwrap();
    world.failing.clear();
    let entry_a = world.pool.entry_mut(&id("a")).unwrap();
    entry_a.summary.state = HarnessStateKind::Missing.into();
    entry_a.launch = None;
    world.harness_ended(old);
    assert_eq!(world.pool.running(&id("a")), None);
    assert!(!world.asks.contains_key(&queued));
    assert!(
        world
            .events
            .contains(&machine::Event::Pool(Event::NotStarted(id("a"))))
    );
    let failed: Vec<(machine::Waiting, Error)> = std::mem::take(&mut world.failing);
    assert_eq!(
        failed.len(),
        1,
        "queued ask failed cleanly instead of hanging"
    );
}

#[test]
fn initialize_past_deadline_stops_harness_and_fails_queued_asks() {
    let mut world = world();
    let queued = ask(&mut world, "a").unwrap();
    let effects: Vec<Effect> = std::mem::take(&mut world.out);
    let (conn, _) = started(&effects)[0];
    at(&mut world, INITIALIZE_MS);
    while let Some(due) = world.deadlines.take_due(world.now) {
        if let machine::Due::Pool(Due::Initialize(who)) = due {
            world.initialize_due(who);
        }
    }
    assert!(world.out.iter().any(|effect| *effect == Effect::Stop(conn)));
    assert_eq!(world.pool.running(&id("a")), None);
    assert!(!world.asks.contains_key(&queued));
    assert_eq!(world.pool.recent(&id("a"), world.now).len(), 1);
    let failed: Vec<(machine::Waiting, Error)> = std::mem::take(&mut world.failing);
    assert_eq!(failed.len(), 2, "initialize and queued request both fail");
}
