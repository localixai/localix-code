//! The models a person starred (`_ai.localix/models/favorites`, `favorite`, `favorites_changed`;
//! D5): starring and unstarring in order, a call that changes nothing is answered and told to
//! no one, the list is bounded, a change is kept by the store before it is answered and told to
//! every client that speaks the extension, the one that made it included, a store that refuses
//! changes nothing, any device may read and change the list, and a daemon started again lists
//! what the store kept. The core in process, the store answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "models/rig.rs"]
mod rig;

use localixd_contracts::access::{Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::models::FAVORITES_MAX;
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};
use rig::{Rig, STAR, answer_to, code, listed, told, values};
use serde_json::json;

#[test]
fn nothing_is_starred_at_first() {
    let mut rig = Rig::new();
    let me = rig.client();
    assert_eq!(rig.read(me), Vec::<String>::new());
}

#[test]
fn stars_go_last_and_are_listed_in_the_order_they_were_given() {
    let mut rig = Rig::new();
    let me = rig.client();
    for value in ["sonnet", "gpt-5", "haiku"] {
        let answer = rig.star(me, value, true).unwrap();
        assert!(listed(&answer).contains(&value.to_owned()));
    }
    assert_eq!(rig.read(me), ["sonnet", "gpt-5", "haiku"]);
    let answer = rig.star(me, "gpt-5", false).unwrap();
    assert_eq!(listed(&answer), ["sonnet", "haiku"]);
    rig.star(me, "gpt-5", true).unwrap();
    assert_eq!(rig.read(me), ["sonnet", "haiku", "gpt-5"]);
}

#[test]
fn a_value_is_kept_as_given_never_read() {
    let mut rig = Rig::new();
    let me = rig.client();
    for value in ["  spaced  ", "anthropic/claude:beta@2", "Ünï/ç"] {
        rig.star(me, value, true).unwrap();
    }
    assert_eq!(
        rig.read(me),
        ["  spaced  ", "anthropic/claude:beta@2", "Ünï/ç"]
    );
}

#[test]
fn starring_a_starred_model_or_unstarring_an_absent_one_changes_nothing() {
    let mut rig = Rig::new();
    let (me, other) = (rig.client(), rig.client());
    rig.star(me, "a", true).unwrap();
    rig.star(me, "b", true).unwrap();
    rig.drain(me);
    rig.drain(other);
    let writes = rig.writes;
    let again = rig.star(me, "a", true).unwrap();
    assert_eq!(listed(&again), ["a", "b"], "its place stays");
    let absent = rig.star(me, "zzz", false).unwrap();
    assert_eq!(listed(&absent), ["a", "b"]);
    assert_eq!(rig.writes, writes, "nothing was written");
    assert_eq!(told(&rig.drain(other)), Vec::<Vec<String>>::new());
    assert_eq!(told(&rig.drain(me)), Vec::<Vec<String>>::new());
}

#[test]
fn a_change_is_told_to_every_client_that_speaks_the_extension_the_asker_too() {
    let mut rig = Rig::new();
    let (one, two) = (rig.client(), rig.client());
    let plain = rig.client_of(DeviceGrant::owner(), false);
    let req = rig.request(one, STAR, json!({ "value": "m1", "on": true }));
    let (mine, theirs, plains) = (rig.drain(one), rig.drain(two), rig.drain(plain));
    assert_eq!(
        listed(&answer_to(&mine, req).unwrap().unwrap()),
        ["m1"],
        "the asker is answered"
    );
    assert_eq!(told(&mine), [vec!["m1".to_owned()]], "and told");
    assert_eq!(told(&theirs), [vec!["m1".to_owned()]]);
    assert_eq!(plains, [], "a plain ACP client is told nothing of ours");
    rig.star(two, "m2", true).unwrap();
    assert_eq!(
        told(&rig.drain(one)),
        [vec!["m1".to_owned(), "m2".to_owned()]]
    );
    rig.star(one, "m1", false).unwrap();
    assert_eq!(told(&rig.drain(two)).last().unwrap(), &["m2".to_owned()]);
}

#[test]
fn a_change_is_kept_whole_and_in_order_by_the_store_before_it_is_answered() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.star(me, "a", true).unwrap();
    rig.star(me, "b", true).unwrap();
    rig.star(me, "a", false).unwrap();
    assert_eq!(rig.kept, values(&["b"]));
    assert_eq!(rig.writes, 3);
}

#[test]
fn a_daemon_started_again_lists_what_the_store_kept_and_goes_on_from_it() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.star(me, "a", true).unwrap();
    rig.star(me, "b", true).unwrap();
    let mut rig = rig.restarted();
    let me = rig.client();
    assert_eq!(rig.read(me), ["a", "b"]);
    let answer = rig.star(me, "c", true).unwrap();
    assert_eq!(listed(&answer), ["a", "b", "c"]);
    assert_eq!(rig.kept, values(&["a", "b", "c"]));
}

#[test]
fn a_store_that_refuses_changes_nothing_and_tells_no_one() {
    let mut rig = Rig::new();
    let (me, other) = (rig.client(), rig.client());
    rig.star(me, "a", true).unwrap();
    rig.drain(other);
    rig.refuse = true;
    let error = rig.star(me, "b", true).unwrap_err();
    assert_eq!(code(&error), -32603);
    assert_eq!(rig.read(me), ["a"], "the star is not there");
    assert_eq!(told(&rig.drain(other)), Vec::<Vec<String>>::new());
    rig.refuse = false;
    assert_eq!(listed(&rig.star(me, "b", true).unwrap()), ["a", "b"]);
}

#[test]
fn the_list_holds_at_most_the_bound_and_a_star_past_it_is_refused_not_dropped() {
    let mut rig = Rig::new();
    let me = rig.client();
    for number in 0..FAVORITES_MAX {
        rig.star(me, &format!("m{number}"), true).unwrap();
    }
    let writes = rig.writes;
    let error = rig.star(me, "one-too-many", true).unwrap_err();
    assert_eq!(code(&error), -32602);
    assert!(
        error.data.as_ref().unwrap().to_string().contains("200"),
        "the reason names the bound: {error:?}"
    );
    assert_eq!(rig.writes, writes);
    let all = rig.read(me);
    assert_eq!(all.len(), FAVORITES_MAX);
    assert_eq!(all.first().unwrap(), "m0", "the oldest star is still there");
    // A star already there is no new one, and an unstar makes room.
    rig.star(me, "m7", true).unwrap();
    rig.star(me, "m7", false).unwrap();
    assert_eq!(
        listed(&rig.star(me, "one-more", true).unwrap())
            .last()
            .unwrap(),
        "one-more"
    );
}

#[test]
fn a_value_that_is_not_a_model_value_is_invalid_params() {
    let mut rig = Rig::new();
    let me = rig.client();
    for params in [
        json!({ "value": "", "on": true }),
        json!({ "value": "x".repeat(257), "on": true }),
        json!({ "value": "a" }),
        json!({ "on": true }),
        json!({ "value": 3, "on": true }),
        json!({ "value": "a", "on": "yes" }),
    ] {
        let req = rig.request(me, STAR, params);
        let error = answer_to(&rig.drain(me), req).unwrap().unwrap_err();
        assert_eq!(code(&error), -32602);
    }
    assert_eq!(rig.writes, 0);
}

#[test]
fn any_device_the_daemon_accepts_may_read_and_change_the_list() {
    let mut rig = Rig::new();
    let nobody = DeviceGrant {
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::owner()
    };
    let guest = rig.client_of(nobody, true);
    assert_eq!(listed(&rig.star(guest, "a", true).unwrap()), ["a"]);
    assert_eq!(rig.read(guest), ["a"]);
    let owner = rig.client();
    assert_eq!(rig.read(owner), ["a"]);
}

const NAMES: [&str; 6] = ["a", "b", "c", "d/e", "f:g", "h"];

fn config() -> Config {
    Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(20_261_207),
        failure_persistence: None,
        ..Config::default()
    }
}

proptest! {
    #![proptest_config(config())]

    /// V1: against a plain list that keeps each name once, in the order starred, two clients
    /// calling in any order are each answered the list after their call, the store holds it,
    /// and each is told exactly the lists that changed, in order.
    #[test]
    fn the_list_is_the_models_and_each_client_hears_every_change_once(
        ops in proptest::collection::vec((0..NAMES.len(), any::<bool>(), 0..2_usize), 1..80)
    ) {
        let mut rig = Rig::new();
        let clients = [rig.client(), rig.client()];
        let mut model: Vec<&str> = Vec::new();
        for (name, on, by) in ops {
            let before = model.clone();
            if on && !model.contains(&NAMES[name]) {
                model.push(NAMES[name]);
            } else if !on {
                model.retain(|kept| *kept != NAMES[name]);
            }
            let answer = rig.star(clients[by], NAMES[name], on).unwrap();
            prop_assert_eq!(listed(&answer), model.clone());
            prop_assert_eq!(rig.kept.clone(), values(&model));
            let heard: Vec<Vec<Vec<String>>> =
                clients.iter().map(|conn| told(&rig.drain(*conn))).collect();
            // The asker's own answer was taken above, so its notifications were taken with it.
            let changed = model != before;
            prop_assert_eq!(heard[1 - by].len(), usize::from(changed));
            if changed {
                prop_assert_eq!(&heard[1 - by][0], &model);
            }
        }
    }
}
