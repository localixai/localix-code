//! Where each listed session came from (`ai.localix/origin`): one a client made through the
//! daemon is `made`, one the daemon found in its harness's own list is `found`, and neither
//! changes when the session is listed again or resumed here; one the store kept before it said
//! is `unknown`. The core in process, the harness answered by the test.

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

/// The harness's first read answered with `sessions`.
fn harness_lists(rig: &mut Rig, me: ConnId, sessions: &Value) {
    rig.request(me, "session/list", json!({}));
    let asked = rig.take("session/list");
    rig.answer(&asked, json!({ "sessions": sessions }));
    rig.drain(me);
}

#[test]
fn a_session_made_here_is_made_and_one_the_harness_listed_is_found() {
    let mut rig = Rig::new();
    let me = rig.client();
    let theirs = json!([{ "sessionId": "o-1", "cwd": CWD, "updatedAt": "2026-12-12T00:00:00Z" }]);
    harness_lists(&mut rig, me, &theirs);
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
    assert_eq!(listed.len(), 2, "{listed:?}");
    for (id, origin) in listed {
        let want = if id == made { "made" } else { "found" };
        assert_eq!(origin, want, "{id}");
    }
}

#[test]
fn a_found_session_resumed_here_stays_found() {
    let mut rig = Rig::new();
    let me = rig.client();
    let theirs = json!([{ "sessionId": "o-1", "cwd": CWD, "updatedAt": "2026-12-12T00:00:00Z" }]);
    harness_lists(&mut rig, me, &theirs);
    let found = origins(&mut rig, me);
    assert_eq!(found.len(), 1);
    assert_eq!(found[0].1, "found");
    let resume = json!({ "sessionId": found[0].0, "cwd": CWD, "mcpServers": [] });
    rig.request(me, "session/resume", resume);
    let asked = rig.take("session/resume");
    rig.answer(&asked, json!({}));
    rig.update("o-1", &state("running"));
    rig.update("o-1", &state("idle"));
    rig.drain(me);
    assert_eq!(origins(&mut rig, me), found, "resumed, it is not rewritten");
}
