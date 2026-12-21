//! The list holds only the sessions the daemon made (LXD-051): one a client made through the
//! daemon is listed `made` from its first turn; the harness's own list is never asked, so a
//! session it has of its own is never listed, resumed here or not. The core in process, the
//! harness answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod seen;
#[path = "sessions/updates.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod updates;

use localixd_core::ConnId;
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};
use updates::state;

/// Each listed session's origin, by its id, as `session/list` gives it now.
fn origins(rig: &mut Rig, me: ConnId) -> Vec<(String, Value)> {
    let req = rig.request(me, "session/list", json!({}));
    let got = rig.drain(me);
    let listed = Rig::answer_to(&got, req).unwrap();
    (listed["sessions"].as_array().unwrap().iter())
        .map(|entry| {
            let id = entry["sessionId"].as_str().unwrap().to_owned();
            (id, entry["_meta"]["ai.localix/origin"].clone())
        })
        .collect()
}

/// Whether the harness was asked for its own list.
fn harness_listed(rig: &Rig) -> bool {
    rig.was_asked("session/list")
}

#[test]
fn a_session_made_here_is_listed_made_and_no_harness_list_is_asked() {
    let mut rig = Rig::new();
    let me = rig.client();
    assert!(
        origins(&mut rig, me).is_empty(),
        "nothing made, nothing listed"
    );
    let made = rig.new_session(me, "h-1");
    rig.update("h-1", &state("running"));
    let got = rig.drain(me);
    let told = got.iter().find_map(|got| {
        let Got::Note("_ai.localix/sessions/changed", note) = got else {
            return None;
        };
        Some(note.clone())
    });
    let told = told.expect("the made session's first turn lists it");
    assert_eq!(told["session"]["_meta"]["ai.localix/origin"], "made");
    let listed = origins(&mut rig, me);
    assert_eq!(listed, vec![(made, json!("made"))]);
    assert!(
        !harness_listed(&rig),
        "the harness's own list is never asked"
    );
}

#[test]
fn a_session_the_harness_has_of_its_own_is_never_listed_even_resumed_here() {
    let mut rig = Rig::new();
    let me = rig.client();
    let resume = json!({ "sessionId": "o-1", "cwd": CWD, "mcpServers": [] });
    rig.request(me, "session/resume", resume);
    if rig.was_asked("session/resume") {
        let asked = rig.take("session/resume");
        rig.answer(&asked, json!({}));
        rig.update("o-1", &state("running"));
        rig.update("o-1", &state("idle"));
    }
    rig.drain(me);
    assert!(
        origins(&mut rig, me).is_empty(),
        "not made here, not listed"
    );
    assert!(!harness_listed(&rig));
}
