//! The person's settings (`_ai.localix/prefs/get`, `set`, `changed`; D5): a key set, set again
//! and removed with `null`, any JSON value kept as given, a call that changes nothing answered
//! and told to no one, a change kept by the store before it is answered and told to every client
//! that speaks the extension, the one that made it included, a store that refuses changes
//! nothing, the limits refused with `-32602` and nothing kept, any device may read and change
//! the map but for the remembered mode, and a daemon started again reads what the store kept. The core in process, the
//! store answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "prefs/rig.rs"]
mod rig;

use std::collections::BTreeMap;

use localixd_contracts::access::{Capability, Decision, Decisions, DeviceGrant};
use localixd_contracts::ext::prefs::{PREF_VALUE_MAX, PREFS_MAX};
use proptest::prelude::*;
use proptest::test_runner::{Config, RngSeed};
use rig::{Rig, SET, answer_to, as_json, code, told};
use serde_json::{Value, json};

#[test]
fn nothing_is_kept_at_first() {
    let mut rig = Rig::new();
    let me = rig.client();
    assert_eq!(rig.read(me), json!({}));
}

#[test]
fn a_key_is_set_set_again_and_removed_with_null() {
    let mut rig = Rig::new();
    let me = rig.client();
    let answer = rig.set(me, "desktop.theme", json!("dark")).unwrap();
    assert_eq!(answer["prefs"], json!({ "desktop.theme": "dark" }));
    rig.set(me, "chat.enter-sends", json!(true)).unwrap();
    let answer = rig.set(me, "desktop.theme", json!("light")).unwrap();
    assert_eq!(
        answer["prefs"],
        json!({ "chat.enter-sends": true, "desktop.theme": "light" })
    );
    let answer = rig.set(me, "desktop.theme", Value::Null).unwrap();
    assert_eq!(answer["prefs"], json!({ "chat.enter-sends": true }));
    assert_eq!(rig.read(me), json!({ "chat.enter-sends": true }));
}

#[test]
fn a_value_is_kept_as_given_never_read() {
    let mut rig = Rig::new();
    let me = rig.client();
    let location = json!({ "side": "right", "width": 320, "pinned": ["chat", null, 1.5] });
    rig.set(me, "vscode.location", location.clone()).unwrap();
    rig.set(me, "a.text", json!("  Ünï \"x\"\n")).unwrap();
    rig.set(me, "a.false", json!(false)).unwrap();
    assert_eq!(
        rig.read(me),
        json!({ "a.false": false, "a.text": "  Ünï \"x\"\n", "vscode.location": location })
    );
    assert_eq!(as_json(&rig.kept), rig.read(me), "the store holds the same");
}

#[test]
fn setting_the_same_value_or_removing_an_absent_key_changes_nothing() {
    let mut rig = Rig::new();
    let (me, other) = (rig.client(), rig.client());
    rig.set(me, "a", json!({ "x": 1 })).unwrap();
    rig.drain(me);
    rig.drain(other);
    let writes = rig.writes;
    let again = rig.set(me, "a", json!({ "x": 1 })).unwrap();
    assert_eq!(again["prefs"], json!({ "a": { "x": 1 } }));
    let absent = rig.set(me, "zzz", Value::Null).unwrap();
    assert_eq!(absent["prefs"], json!({ "a": { "x": 1 } }));
    assert_eq!(rig.writes, writes, "nothing was written");
    assert_eq!(told(&rig.drain(other)), Vec::<Value>::new());
    assert_eq!(told(&rig.drain(me)), Vec::<Value>::new());
}

#[test]
fn a_change_is_told_to_every_client_that_speaks_the_extension_the_asker_too() {
    let mut rig = Rig::new();
    let (one, two) = (rig.client(), rig.client());
    let plain = rig.client_of(DeviceGrant::owner(), false);
    let req = rig.request(
        one,
        SET,
        json!({ "key": "chat.enter-sends", "value": true }),
    );
    let (mine, theirs, plains) = (rig.drain(one), rig.drain(two), rig.drain(plain));
    let answer = answer_to(&mine, req).unwrap().unwrap();
    assert_eq!(answer["prefs"], json!({ "chat.enter-sends": true }));
    assert_eq!(
        told(&mine),
        [json!({ "chat.enter-sends": true })],
        "and told"
    );
    assert_eq!(told(&theirs), [json!({ "chat.enter-sends": true })]);
    assert_eq!(plains, [], "a plain ACP client is told nothing of ours");
    rig.set(two, "desktop.theme", json!("dark")).unwrap();
    assert_eq!(
        told(&rig.drain(one)),
        [json!({ "chat.enter-sends": true, "desktop.theme": "dark" })]
    );
    rig.set(one, "chat.enter-sends", Value::Null).unwrap();
    assert_eq!(
        told(&rig.drain(two)).last().unwrap(),
        &json!({ "desktop.theme": "dark" })
    );
}

#[test]
fn a_daemon_started_again_reads_what_the_store_kept_and_goes_on_from_it() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.set(me, "a", json!(1)).unwrap();
    rig.set(me, "b", json!([2])).unwrap();
    rig.set(me, "a", Value::Null).unwrap();
    assert_eq!(rig.writes, 3, "one write per change");
    let mut rig = rig.restarted();
    let me = rig.client();
    assert_eq!(rig.read(me), json!({ "b": [2] }));
    let answer = rig.set(me, "c", json!("three")).unwrap();
    assert_eq!(answer["prefs"], json!({ "b": [2], "c": "three" }));
    assert_eq!(as_json(&rig.kept), json!({ "b": [2], "c": "three" }));
}

#[test]
fn a_store_that_refuses_changes_nothing_and_tells_no_one() {
    let mut rig = Rig::new();
    let (me, other) = (rig.client(), rig.client());
    rig.set(me, "a", json!(1)).unwrap();
    rig.drain(other);
    rig.refuse = true;
    let error = rig.set(me, "a", json!(2)).unwrap_err();
    assert_eq!(code(&error), -32603);
    let error = rig.set(me, "b", json!(true)).unwrap_err();
    assert_eq!(code(&error), -32603);
    let error = rig.set(me, "a", Value::Null).unwrap_err();
    assert_eq!(code(&error), -32603);
    assert_eq!(rig.read(me), json!({ "a": 1 }), "every key is as it was");
    assert_eq!(told(&rig.drain(other)), Vec::<Value>::new());
    rig.refuse = false;
    assert_eq!(
        rig.set(me, "b", json!(true)).unwrap()["prefs"],
        json!({ "a": 1, "b": true })
    );
}

/// A string whose JSON text is exactly `bytes` long (its two quotes included).
fn text_of(bytes: usize) -> Value {
    json!("x".repeat(bytes - 2))
}

#[test]
fn a_value_over_16_kib_of_json_is_refused_and_nothing_kept() {
    let mut rig = Rig::new();
    let me = rig.client();
    rig.set(me, "big", text_of(PREF_VALUE_MAX)).unwrap();
    let writes = rig.writes;
    let error = rig.set(me, "big", text_of(PREF_VALUE_MAX + 1)).unwrap_err();
    assert_eq!(code(&error), -32602);
    let reason = error.data.as_ref().unwrap().to_string();
    assert!(
        reason.contains("16384") && reason.contains("big"),
        "{reason}"
    );
    let nested = json!({ "list": vec!["y".repeat(100); 200] });
    assert_eq!(code(&rig.set(me, "other", nested).unwrap_err()), -32602);
    assert_eq!(rig.writes, writes, "nothing was written");
    assert_eq!(rig.read(me), json!({ "big": text_of(PREF_VALUE_MAX) }));
}

#[test]
fn the_map_holds_at_most_the_bound_and_a_new_key_past_it_is_refused_not_dropped() {
    let mut rig = Rig::new();
    let me = rig.client();
    for number in 0..PREFS_MAX {
        rig.set(me, &format!("k{number}"), json!(number)).unwrap();
    }
    let writes = rig.writes;
    let error = rig.set(me, "one-too-many", json!(1)).unwrap_err();
    assert_eq!(code(&error), -32602);
    let reason = error.data.as_ref().unwrap().to_string();
    assert!(
        reason.contains("256"),
        "the reason names the bound: {reason}"
    );
    assert_eq!(rig.writes, writes);
    assert_eq!(rig.read(me).as_object().unwrap().len(), PREFS_MAX);
    // A key already there is no new one, and a removal makes room.
    rig.set(me, "k7", json!("changed")).unwrap();
    rig.set(me, "k8", Value::Null).unwrap();
    let answer = rig.set(me, "one-more", json!(true)).unwrap();
    assert_eq!(answer["prefs"]["one-more"], json!(true));
    assert_eq!(answer["prefs"]["k7"], json!("changed"));
}

#[test]
fn a_key_that_is_not_a_key_or_params_without_a_value_are_invalid_params() {
    let mut rig = Rig::new();
    let me = rig.client();
    for params in [
        json!({ "key": "Desktop.theme", "value": 1 }),
        json!({ "key": "desktop..theme", "value": 1 }),
        json!({ "key": "desktop.", "value": 1 }),
        json!({ "key": "1desktop", "value": 1 }),
        json!({ "key": "desk_top", "value": 1 }),
        json!({ "key": "", "value": 1 }),
        json!({ "key": "a".repeat(65), "value": 1 }),
        json!({ "key": "a" }),
        json!({ "value": 1 }),
        json!({ "key": 3, "value": 1 }),
    ] {
        let req = rig.request(me, SET, params.clone());
        let error = answer_to(&rig.drain(me), req).unwrap().unwrap_err();
        assert_eq!(code(&error), -32602, "{params}");
    }
    assert_eq!(rig.writes, 0);
    let longest = "a".repeat(64);
    let answer = rig.set(me, &longest, json!(1)).unwrap();
    assert_eq!(answer["prefs"][&longest], json!(1), "64 bytes is a key");
}

#[test]
fn any_device_the_daemon_accepts_may_read_and_change_the_map() {
    let mut rig = Rig::new();
    let nobody = DeviceGrant {
        decisions: Decisions::all(Decision::Deny),
        ..DeviceGrant::owner()
    };
    let guest = rig.client_of(nobody, true);
    rig.set(guest, "phone.font-size", json!(17)).unwrap();
    assert_eq!(rig.read(guest), json!({ "phone.font-size": 17 }));
    let owner = rig.client();
    assert_eq!(rig.read(owner), json!({ "phone.font-size": 17 }));
}

#[test]
fn a_new_chat_s_remembered_mode_is_set_only_by_a_device_that_may_configure_sessions() {
    let mut rig = Rig::new();
    let owner = rig.client();
    let deciding = |decision| DeviceGrant {
        decisions: Decisions::all(Decision::Deny)
            .with(Capability::SessionsRead, Decision::Allow)
            .with(Capability::SessionsConfigure, decision),
        ..DeviceGrant::owner()
    };
    let no_role = DeviceGrant::no_role(DeviceGrant::owner().device, "guest".to_owned());
    for (grant, reason) in [
        (deciding(Decision::Deny), "not-granted"),
        (deciding(Decision::Ask), "not-granted"),
        (no_role, "no-role"),
    ] {
        let them = rig.client_of(grant, true);
        for value in [json!({ "claude-acp": "bypassPermissions" }), Value::Null] {
            let error = rig.set(them, MODES, value).unwrap_err();
            assert_eq!(code(&error), -32003);
            let said = json!({ "reason": reason, "capability": "sessions.configure" });
            assert_eq!(error.data, Some(said));
        }
        rig.set(them, "phone.font-size", json!(reason)).unwrap();
    }
    assert_eq!(rig.read(owner), json!({ "phone.font-size": "no-role" }));
    // One that may configure sessions somewhere, as the browser's and a work device, remembers it.
    let narrowed = rig.client_of(
        DeviceGrant {
            folders: Some(vec!["/w".to_owned()]),
            ..deciding(Decision::Allow)
        },
        true,
    );
    for conn in [owner, narrowed] {
        let modes = json!({ "claude-acp": format!("mode-{conn:?}") });
        let answer = rig.set(conn, MODES, modes.clone()).unwrap();
        assert_eq!(answer["prefs"][MODES], modes);
    }
}

/// The key every client keeps the mode a new chat starts in under, by its harness.
const MODES: &str = "chat.modes";

const KEYS: [&str; 4] = ["a", "b.c", "desktop.theme", "chat.enter-sends"];

fn config() -> Config {
    Config {
        cases: 256,
        rng_seed: RngSeed::Fixed(20_261_208),
        failure_persistence: None,
        ..Config::default()
    }
}

proptest! {
    #![proptest_config(config())]

    /// V1: against a plain map, two clients setting and removing keys in any order are each
    /// answered the map after their call, the store holds it, and each is told exactly the maps
    /// that changed, in order.
    #[test]
    fn the_map_is_the_model_and_each_client_hears_every_change_once(
        ops in proptest::collection::vec((0..KEYS.len(), proptest::option::of(0..3_i64), 0..2_usize), 1..80)
    ) {
        let mut rig = Rig::new();
        let clients = [rig.client(), rig.client()];
        let mut model: BTreeMap<&str, i64> = BTreeMap::new();
        for (key, value, by) in ops {
            let before = model.clone();
            match value {
                Some(value) => model.insert(KEYS[key], value),
                None => model.remove(KEYS[key]),
            };
            let given = value.map_or(Value::Null, |value| json!(value));
            let answer = rig.set(clients[by], KEYS[key], given).unwrap();
            prop_assert_eq!(&answer["prefs"], &json!(model));
            prop_assert_eq!(as_json(&rig.kept), json!(model));
            let heard: Vec<Vec<Value>> =
                clients.iter().map(|conn| told(&rig.drain(*conn))).collect();
            // The asker's own answer was taken above, so its notifications were taken with it.
            let changed = model != before;
            prop_assert_eq!(heard[1 - by].len(), usize::from(changed));
            if changed {
                prop_assert_eq!(&heard[1 - by][0], &json!(model));
            }
        }
    }
}
