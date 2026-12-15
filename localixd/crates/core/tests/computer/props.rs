//! Property (V1): whatever clients ask and the component says, in any order and at any moment,
//! at most one permit is open on the machine (asked to begin and not yet asked to end); nothing
//! begins while a person's touch is not followed by a hand unlock, or while no component is let
//! in; and no permit's id is ever asked to begin twice. Seeded, so a failure repeats.

use std::collections::BTreeSet;

use localixd_core::Input;
use localixd_core::computer::{ComputerCall, ComputerEvent};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};
use serde_json::json;

use crate::kit::{begin, end_turn, granted, hello, machine, pass, turning};

/// One step of a run.
#[derive(Debug, Clone)]
enum Step {
    Begin(u8, bool),
    Began,
    Refused,
    Ended(bool),
    Stop,
    Touched,
    Unlocked,
    Gone,
    Hello,
    Pass(u64),
    TurnEnds,
}

fn step() -> impl Strategy<Value = Step> {
    prop_oneof![
        4 => (0_u8..4, any::<bool>()).prop_map(|(tool, locked)| Step::Begin(tool, locked)),
        3 => Just(Step::Began),
        1 => Just(Step::Refused),
        2 => any::<bool>().prop_map(Step::Ended),
        1 => Just(Step::Stop),
        1 => Just(Step::Touched),
        1 => Just(Step::Unlocked),
        1 => Just(Step::Gone),
        1 => Just(Step::Hello),
        1 => (0_u64..70_000).prop_map(Step::Pass),
        1 => Just(Step::TurnEnds),
    ]
}

proptest! {
    #![proptest_config(Config { cases: 128, rng_seed: RngSeed::Fixed(20_261_213), failure_persistence: None, ..Config::default() })]

    #[test]
    fn one_permit_at_most_nothing_while_paused_or_without_a_component_and_none_twice(
        steps in proptest::collection::vec(step(), 1..40),
    ) {
        let mut rig = machine(hello());
        let phone = rig.client_with(granted("phone"));
        let (session, _) = turning(&mut rig, phone);
        let (mut paused, mut component) = (false, true);
        for step in steps {
            let before = rig.computer.len();
            let last_begun = rig.computer.iter().rev().find_map(|call| match call {
                ComputerCall::Begin { permit, .. } => Some(permit.clone()),
                ComputerCall::End { .. } => None,
            });
            match step {
                Step::Begin(tool, locked) => {
                    rig.request(phone, "_ai.localix/computer/begin", begin(&session, &format!("t-{tool}"), locked));
                }
                Step::Stop => {
                    if let Some(permit) = last_begun {
                        let stop = json!({ "version": 1, "permitId": permit });
                        rig.request(phone, "_ai.localix/computer/end", stop);
                    }
                }
                Step::Began => {
                    if let Some(permit) = last_begun {
                        rig.feed(Input::Computer(ComputerEvent::Began(permit)));
                    }
                }
                Step::Refused => {
                    if let Some(permit) = last_begun {
                        rig.feed(Input::Computer(ComputerEvent::Refused(permit)));
                    }
                }
                Step::Ended(relocked) => {
                    if let Some(permit) = last_begun {
                        rig.feed(Input::Computer(ComputerEvent::Ended { permit, relocked }));
                    }
                }
                Step::Touched => { rig.feed(Input::Computer(ComputerEvent::Touched)); paused = true; }
                Step::Unlocked => { rig.feed(Input::Computer(ComputerEvent::Unlocked)); paused = false; }
                Step::Gone => { rig.feed(Input::Computer(ComputerEvent::Gone)); component = false; }
                Step::Hello => { rig.feed(Input::Computer(ComputerEvent::Hello(Box::new(hello())))); component = true; }
                Step::Pass(ms) => pass(&mut rig, ms),
                Step::TurnEnds => end_turn(&mut rig),
            }
            let new_begins = rig.computer[before..].iter().filter(|call| matches!(call, ComputerCall::Begin { .. })).count();
            prop_assert!(new_begins == 0 || (!paused && component), "a begin while paused or without a component");
            let mut open = BTreeSet::new();
            let mut ids = BTreeSet::new();
            for call in &rig.computer {
                match call {
                    ComputerCall::Begin { permit, .. } => {
                        prop_assert!(ids.insert(permit.clone()), "a permit asked to begin twice");
                        open.insert(permit.clone());
                    }
                    ComputerCall::End { permit } => { open.remove(permit); }
                }
            }
            prop_assert!(open.len() <= 1, "two permits open: {open:?}");
        }
    }
}
