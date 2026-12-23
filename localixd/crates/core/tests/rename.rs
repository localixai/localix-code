//! `_ai.localix/session/rename` (D5: the titles people gave are among the little the daemon
//! keeps): the store keeps the title, the list tells it, every watcher of a live session hears it
//! as a `session_info_update`, a title the harness gives later reaches the watchers as the
//! person's, a daemon started again still shows it, and a session the daemon does not know is
//! `-32002`. The core in process, the harness answered by the test.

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

use localixd_contracts::access::{Capability, Decision, DeviceGrant};
use rig::{Got, Rig};
use serde_json::{Value, json};

fn info(title: &str) -> Value {
    json!({ "sessionUpdate": "session_info_update", "title": title })
}

/// The titles of the `session_info_update`s a client was sent, in order.
fn titles(got: &[Got]) -> Vec<String> {
    Rig::updates(got)
        .iter()
        .filter(|note| note["update"]["sessionUpdate"] == "session_info_update")
        .map(|note| note["update"]["title"].as_str().unwrap().to_owned())
        .collect()
}

/// The titles the list told a client, in order.
fn listed(got: &[Got]) -> Vec<Value> {
    got.iter()
        .filter_map(|got| {
            if let Got::Note("_ai.localix/sessions/changed", changed) = got {
                return Some(changed["session"]["title"].clone());
            }
            None
        })
        .collect()
}

#[test]
fn a_rename_is_kept_listed_and_told_to_every_watcher_over_the_harnesss_title() {
    let mut rig = Rig::new();
    let (one, two) = (rig.client(), rig.client());
    let id = rig.new_session(one, "h-1");
    // Its first turn lists it (a session made enters the list at its first turn).
    rig.update(
        "h-1",
        &json!({ "sessionUpdate": "state_update", "state": "running" }),
    );
    rig.request(
        two,
        "session/resume",
        json!({ "sessionId": id, "cwd": rig::CWD, "mcpServers": [] }),
    );
    rig.drain(one);
    rig.drain(two);
    let before = rig.request(one, "session/list", json!({}));
    let before_at =
        Rig::answer_to(&rig.drain(one), before).unwrap()["sessions"][0]["updatedAt"].clone();
    rig.now += 60_000;
    let req = rig.request(
        one,
        "_ai.localix/session/rename",
        json!({ "sessionId": id, "title": "Fix the checkout page" }),
    );
    let (mine, theirs) = (rig.drain(one), rig.drain(two));
    assert_eq!(Rig::answer_to(&mine, req), Ok(json!({})));
    assert_eq!(
        rig.records[&id].title.as_deref(),
        Some("Fix the checkout page")
    );
    for got in [&mine, &theirs] {
        assert_eq!(titles(got), ["Fix the checkout page"]);
        assert_eq!(listed(got), [json!("Fix the checkout page")]);
    }
    let after = rig.request(one, "session/list", json!({}));
    let after_at =
        Rig::answer_to(&rig.drain(one), after).unwrap()["sessions"][0]["updatedAt"].clone();
    assert_eq!(after_at, before_at, "renaming does not move updatedAt");
    // The harness names the session its own way: the watchers still read the person's title.
    rig.update("h-1", &info("ls output"));
    assert_eq!(titles(&rig.drain(two)), ["Fix the checkout page"]);
    // A daemon started again opens it with the title its record keeps.
    let mut rig = rig.restarted();
    let three = rig.client();
    rig.request(
        three,
        "session/resume",
        json!({ "sessionId": id, "cwd": rig::CWD, "mcpServers": [] }),
    );
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({}));
    rig.update("h-1", &info("another of the harness's"));
    assert_eq!(titles(&rig.drain(three)), ["Fix the checkout page"]);
}

/// What the list says a session is called now.
fn called(rig: &mut Rig, me: localixd_core::ConnId) -> Value {
    let req = rig.request(me, "session/list", json!({}));
    Rig::answer_to(&rig.drain(me), req).unwrap()["sessions"][0]["title"].clone()
}

#[test]
fn a_session_is_called_by_its_first_prompt_until_its_harness_names_it() {
    let mut rig = Rig::new();
    let me = rig.client();
    let id = rig.new_session(me, "h-1");
    let prompt = |rig: &mut Rig, text: &str, message: &str| {
        let blocks = json!([{ "type": "text", "text": text }]);
        rig.request(
            me,
            "session/prompt",
            json!({ "sessionId": id, "prompt": blocks }),
        );
        let asked = rig.take("session/prompt");
        rig.answer(&asked, json!({ "messageId": message }));
        let idle = json!({ "sessionUpdate": "state_update", "state": "idle" });
        rig.update("h-1", &idle);
        rig.drain(me)
    };
    let got = prompt(&mut rig, "Fix the login\nIt fails on Safari", "m-1");
    assert_eq!(listed(&got)[0], "Fix the login", "listed so from the start");
    prompt(&mut rig, "and the tests", "m-2");
    assert_eq!(called(&mut rig, me), "Fix the login");
    rig.update("h-1", &info("Login on Safari"));
    rig.drain(me);
    assert_eq!(called(&mut rig, me), "Login on Safari");
}

#[test]
fn a_session_the_daemon_does_not_know_is_not_found() {
    let mut rig = Rig::new();
    let me = rig.client();
    let req = rig.request(
        me,
        "_ai.localix/session/rename",
        json!({ "sessionId": "s-404", "title": "Nothing" }),
    );
    assert_eq!(Rig::answer_to(&rig.drain(me), req), Err(-32002));
}

#[test]
fn a_device_that_may_not_prompt_may_not_rename() {
    let mut rig = Rig::new();
    let owner = rig.client();
    let id = rig.new_session(owner, "h-1");
    let mut viewer = DeviceGrant::owner();
    viewer.decisions = viewer
        .decisions
        .with(Capability::SessionsPrompt, Decision::Deny);
    let them = rig.client_with(viewer);
    let req = rig.request(
        them,
        "_ai.localix/session/rename",
        json!({ "sessionId": id, "title": "Mine now" }),
    );
    assert_eq!(Rig::answer_to(&rig.drain(them), req), Err(-32003));
    assert_eq!(rig.records[&id].title, None);
}
