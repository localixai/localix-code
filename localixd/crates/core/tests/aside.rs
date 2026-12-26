//! An application's own dialog (`ai.localix/kind` `aside`, LXD-062): in nobody's list, this
//! machine's alone, and there again once its maker, or the daemon, was gone. The core in process,
//! the harness answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "aside/away.rs"]
mod away;
#[path = "aside/ends.rs"]
mod ends;
#[path = "learned/kit.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod kit;
#[path = "aside/moved.rs"]
mod moved;
#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod rig;
#[path = "computer/kit.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod screen;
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

use kit::boot;
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::ReqId;
use localixd_contracts::ids::SessionId;
use localixd_core::{ConnId, Core};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};
use updates::{said, state};

/// `session/new` of an aside, asked of the daemon.
fn asked(rig: &mut Rig, conn: ConnId) -> ReqId {
    let params = json!({ "cwd": CWD, "mcpServers": [], "_meta": { "ai.localix/kind": "aside" } });
    rig.request(conn, "session/new", params)
}

/// Another device's grant: all the owner's.
fn phone() -> DeviceGrant {
    screen::granted("web-1")
}

/// A daemon started again on the same folder, which the store told of these asides.
fn started_again(rig: &mut Rig, ids: &[&str]) {
    let mut start = boot(rig, None);
    start.learn_in = None;
    let ids = ids.iter().map(|id| SessionId::new((*id).to_owned()));
    start.asides = ids.collect();
    rig.core = Core::new(start);
}

/// An aside of `conn`, which its harness knows as `theirs`, with one turn over: its id.
fn talked(rig: &mut Rig, conn: ConnId, theirs: &str) -> String {
    let req = asked(rig, conn);
    let new = rig.take("session/new");
    rig.answer(&new, json!({ "sessionId": theirs, "configOptions": [] }));
    let answer: Value = Rig::answer_to(&rig.drain(conn), req).unwrap();
    assert_eq!(answer["_meta"]["ai.localix/kind"], "aside");
    rig.update(theirs, &state("running"));
    rig.update(theirs, &said("a1", "sure"));
    rig.update(theirs, &state("idle"));
    answer["sessionId"].as_str().unwrap().to_owned()
}

fn opened(rig: &mut Rig, conn: ConnId, id: &str) -> Result<Value, i32> {
    let params = json!({ "sessionId": id, "cwd": CWD, "mcpServers": [] });
    let req = rig.request(conn, "session/resume", params);
    if rig.was_asked("session/resume") {
        let resume = rig.take("session/resume");
        rig.answer(&resume, json!({ "configOptions": [] }));
    }
    Rig::answer_to(&rig.drain(conn), req)
}

fn listed(got: &[Got]) -> usize {
    let note = |got: &&Got| matches!(got, Got::Note("_ai.localix/sessions/changed", _));
    got.iter().filter(note).count()
}

fn in_the_list(rig: &mut Rig, conn: ConnId) -> Value {
    let req = rig.request(conn, "session/list", json!({}));
    Rig::answer_to(&rig.drain(conn), req).unwrap()["sessions"].clone()
}

#[test]
fn it_is_in_nobodys_list_and_stays_when_its_maker_is_gone() {
    let mut rig = Rig::new();
    let (app, other) = (
        rig.client_with(DeviceGrant::local()),
        rig.client_with(DeviceGrant::local()),
    );
    let id = talked(&mut rig, app, "h-1");
    rig.close(app);
    assert!(!rig.was_asked("session/delete"));
    assert_eq!(listed(&rig.drain(other)), 0);
    assert_eq!(in_the_list(&mut rig, other), json!([]));
    let again = opened(&mut rig, other, &id).unwrap();
    assert_eq!(again["_meta"]["ai.localix/kind"], "aside");
}

#[test]
fn after_a_daemon_ended_it_is_there_and_still_in_no_list() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    started_again(&mut rig, &[&id]);
    let app = rig.client_with(DeviceGrant::local());
    let again = opened(&mut rig, app, &id).unwrap();
    assert_eq!(again["_meta"]["ai.localix/kind"], "aside");
    rig.update("h-1", &state("running"));
    rig.update("h-1", &state("idle"));
    assert_eq!(listed(&rig.drain(app)), 0);
    assert_eq!(in_the_list(&mut rig, app), json!([]));
}

#[test]
fn another_device_makes_none_and_is_told_there_is_none() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    let phone = rig.client_with(phone());
    let req = asked(&mut rig, phone);
    assert_eq!(Rig::answer_to(&rig.drain(phone), req), Err(-32003));
    assert_eq!(opened(&mut rig, phone, &id), Err(-32002));
}

#[test]
fn deleted_by_a_later_daemon_nothing_of_it_is_kept_and_nobody_is_told() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = talked(&mut rig, app, "h-1");
    started_again(&mut rig, &[&id]);
    let app = rig.client_with(DeviceGrant::local());
    opened(&mut rig, app, &id).unwrap();
    let req = rig.request(app, "session/delete", json!({ "sessionId": id }));
    let delete = rig.take("session/delete");
    rig.answer(&delete, json!({}));
    let got = rig.drain(app);
    assert!(Rig::answer_to(&got, req).is_ok());
    assert_eq!(listed(&got), 0);
    assert!(rig.records.is_empty());
}
