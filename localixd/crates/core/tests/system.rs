//! System sessions (`ai.localix/kind` `system`, LXD-062): an application's own question is listed
//! and told to nobody, known to its maker's connection alone, takes nothing of the person's chats,
//! and ends with its maker, deleted in its harness then or as that is next ready. And a chat of a
//! harness that cannot delete is still the person's to be rid of. The core in process, the harness
//! answered by the test.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "learned/kit.rs"]
#[allow(
    dead_code,
    reason = "shared by several test targets, each using part of it"
)]
mod kit;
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

use kit::{HOME, boot, ended, learning, offered, started};
use localixd_contracts::access::DeviceGrant;
use localixd_contracts::frame::Inbound;
use localixd_contracts::store::{Listed, SessionRecord};
use localixd_core::{ConnId, Core, Input};
use rig::{CWD, Got, Rig};
use serde_json::{Value, json};
use updates::{said, state};

/// `session/new` of a system session, asked of the daemon.
fn asked(rig: &mut Rig, conn: ConnId) -> localixd_contracts::frame::ReqId {
    let params = json!({ "cwd": CWD, "mcpServers": [], "_meta": { "ai.localix/kind": "system" } });
    rig.request(conn, "session/new", params)
}

/// A system session of `conn`, which its harness knows as `theirs`: the answer.
fn made(rig: &mut Rig, conn: ConnId, theirs: &str) -> Value {
    let req = asked(rig, conn);
    let new = rig.take("session/new");
    rig.answer(&new, json!({ "sessionId": theirs, "configOptions": [] }));
    Rig::answer_to(&rig.drain(conn), req).unwrap()
}

fn id_of(answer: &Value) -> String {
    answer["sessionId"].as_str().unwrap().to_owned()
}

/// The harness refuses what it was asked, having no such method.
fn unknown(rig: &mut Rig, asked: &rig::Asked) {
    rig.refuse(asked, -32601, "Method not found");
}

/// What a client was told of the list.
fn listed(got: &[Got]) -> usize {
    let note = |got: &&Got| matches!(got, Got::Note("_ai.localix/sessions/changed", _));
    got.iter().filter(note).count()
}

#[test]
fn a_system_session_says_what_it_is_and_is_in_nobodys_list() {
    let mut rig = Rig::new();
    let (app, other) = (
        rig.client_with(DeviceGrant::local()),
        rig.client_with(DeviceGrant::local()),
    );
    let answer = made(&mut rig, app, "h-1");
    assert_eq!(answer["_meta"]["ai.localix/kind"], "system");
    rig.update("h-1", &state("running"));
    rig.update("h-1", &said("a1", "put right"));
    rig.update(
        "h-1",
        &json!({ "sessionUpdate": "session_info_update", "title": "Fix it" }),
    );
    rig.update("h-1", &state("idle"));
    let mine = rig.drain(app);
    assert!(
        Rig::updates(&mine)
            .iter()
            .any(|it| updates::text(it) == "put right"),
        "its maker hears it"
    );
    assert_eq!((listed(&mine), listed(&rig.drain(other))), (0, 0));
    for conn in [app, other] {
        let req = rig.request(conn, "session/list", json!({}));
        let list = Rig::answer_to(&rig.drain(conn), req).unwrap();
        assert_eq!(list["sessions"], json!([]));
    }
}

#[test]
fn a_chat_is_a_chat_whether_it_says_so_or_not_and_another_kind_is_refused() {
    let mut rig = Rig::new();
    let me = rig.client_with(DeviceGrant::local());
    let new =
        |kind: &str| json!({ "cwd": CWD, "mcpServers": [], "_meta": { "ai.localix/kind": kind } });
    let req = rig.request(me, "session/new", new("chat"));
    let harness = rig.take("session/new");
    rig.answer(&harness, json!({ "sessionId": "h-1", "configOptions": [] }));
    let answer = Rig::answer_to(&rig.drain(me), req).unwrap();
    assert!(answer["_meta"].get("ai.localix/kind").is_none());
    rig.update("h-1", &state("running"));
    assert_eq!(listed(&rig.drain(me)), 1);
    let req = rig.request(me, "session/new", new("secret"));
    assert_eq!(Rig::answer_to(&rig.drain(me), req), Err(-32602));
}

#[test]
fn only_this_machines_own_programs_make_one() {
    let mut rig = Rig::new();
    let phone = DeviceGrant {
        device: String::from("web-1").try_into().unwrap(),
        ..DeviceGrant::owner()
    };
    let phone = rig.client_with(phone);
    let req = asked(&mut rig, phone);
    assert_eq!(Rig::answer_to(&rig.drain(phone), req), Err(-32003));
    assert!(!rig.was_asked("session/new"));
}

#[test]
fn another_connection_knows_no_such_session() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = id_of(&made(&mut rig, app, "h-1"));
    let other = rig.client_with(DeviceGrant::local());
    let calls = [
        (
            "session/resume",
            json!({ "sessionId": id, "cwd": CWD, "mcpServers": [] }),
        ),
        ("session/prompt", json!({ "sessionId": id, "prompt": [] })),
        ("session/delete", json!({ "sessionId": id })),
        (
            "_ai.localix/session/rename",
            json!({ "sessionId": id, "title": "Mine" }),
        ),
    ];
    for (method, params) in calls {
        let req = rig.request(other, method, params);
        assert_eq!(
            Rig::answer_to(&rig.drain(other), req),
            Err(-32002),
            "{method}"
        );
    }
    let cancel = Inbound::Notification {
        method: "session/cancel".to_owned(),
        params: json!({ "sessionId": id }),
    };
    rig.feed(Input::from_client(other, cancel));
    assert!(
        !rig.notified
            .iter()
            .any(|(method, _)| *method == "session/cancel")
    );
    assert!(!rig.was_asked("session/delete"));
}

#[test]
fn its_maker_gone_its_turn_is_cancelled_and_it_is_deleted() {
    let mut rig = Rig::new();
    let who = json!({ "name": "notes", "title": "Notes", "version": "0" });
    let app = rig.client_called(DeviceGrant::local(), &who);
    made(&mut rig, app, "h-1");
    let line = rig.logs.iter().find(|line| line.event == "session.system");
    let named = ("client", "Notes".to_owned());
    assert!(line.unwrap().fields.contains(&named), "{line:?}");
    rig.update("h-1", &state("running"));
    rig.close(app);
    let cancel = ("session/cancel", json!({ "sessionId": "h-1" }));
    assert!(rig.notified.contains(&cancel), "{:?}", rig.notified);
    let delete = rig.take("session/delete");
    assert_eq!(delete.params, json!({ "sessionId": "h-1" }));
    assert!(rig.core.sessions().is_empty());
    rig.answer(&delete, json!({}));
    assert!(rig.records.is_empty(), "and nothing of it is kept");
}

#[test]
fn closed_by_its_maker_it_is_deleted_or_closed_where_there_is_no_deleting() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = id_of(&made(&mut rig, app, "h-1"));
    let req = rig.request(app, "session/close", json!({ "sessionId": id }));
    assert!(Rig::answer_to(&rig.drain(app), req).is_ok());
    let delete = rig.take("session/delete");
    unknown(&mut rig, &delete);
    assert_eq!(
        rig.take("session/close").params,
        json!({ "sessionId": "h-1" })
    );
    assert!(rig.records.is_empty());
}

#[test]
fn one_whose_maker_left_before_it_was_made_is_deleted() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    asked(&mut rig, app);
    let new = rig.take("session/new");
    rig.close(app);
    rig.answer(&new, json!({ "sessionId": "h-1", "configOptions": [] }));
    assert_eq!(
        rig.take("session/delete").params,
        json!({ "sessionId": "h-1" })
    );
    assert!(rig.core.sessions().is_empty());
}

#[test]
fn what_an_ended_daemon_left_is_deleted_as_its_harness_is_ready() {
    let mut rig = Rig::new();
    let left = SessionRecord {
        id: localixd_contracts::ids::SessionId::new("s-left".to_owned()),
        harness: rig.harnesses[0].summary.id.clone(),
        harness_session: "h-left".to_owned(),
        cwd: CWD.to_owned(),
        title: None,
        kept: true,
        origin: localixd_contracts::meta::SessionOrigin::Made,
        listed: Listed::default(),
    };
    rig.records.insert("s-left".to_owned(), left.clone());
    let mut start = boot(&rig, None);
    start.learn_in = None;
    start.leftover = vec![left];
    rig.core = Core::new(start);
    let me = rig.client_with(DeviceGrant::local());
    assert!(!rig.was_asked("session/delete"), "no harness runs for it");
    let _new = rig.request(me, "session/new", json!({ "cwd": CWD, "mcpServers": [] }));
    let delete = rig.take("session/delete");
    assert_eq!(delete.params, json!({ "sessionId": "h-left" }));
    rig.answer(&delete, json!({}));
    assert!(rig.records.is_empty());
}

#[test]
fn it_leaves_the_persons_spare_chat_alone() {
    let mut rig = learning(&["fake"], true);
    rig.harness_caps = json!({ "session": { "options": {}, "close": {} } });
    rig.core = Core::new(boot(&rig, Some(HOME)));
    started(&mut rig);
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    ended(&mut rig, "fake");
    // A new chat is shown, and its spare made.
    let me = rig.client_with(DeviceGrant::local());
    let _shown = rig.request(me, "session/options", json!({ "cwd": CWD }));
    let options = rig.take("session/options");
    rig.answer(&options, offered(&["m1"]));
    let spare = rig.take("session/new");
    let mut answer = offered(&["m1"]);
    answer["sessionId"] = json!("spare-1");
    rig.answer(&spare, answer);
    // An application asks in another folder: one session is made, and the spare is not closed.
    let params =
        json!({ "cwd": "/aside", "mcpServers": [], "_meta": { "ai.localix/kind": "system" } });
    let _asked = rig.request(me, "session/new", params);
    assert_eq!(rig.take("session/new").params["cwd"], "/aside");
    assert!(!rig.was_asked("session/new"), "no spare is made there");
    assert!(!rig.was_asked("session/close"), "and the chat's is kept");
}

#[test]
fn a_chat_of_a_harness_that_cannot_delete_is_deleted_here() {
    let mut rig = Rig::new();
    let me = rig.client_with(DeviceGrant::local());
    let id = rig.new_session(me, "h-1");
    let req = rig.request(me, "session/delete", json!({ "sessionId": id }));
    let delete = rig.take("session/delete");
    unknown(&mut rig, &delete);
    assert!(Rig::answer_to(&rig.drain(me), req).is_ok());
    assert!(rig.records.is_empty());
}
