//! An application's own dialog that changes its harness's session: moved to another harness, or
//! made anew in its own, it is the same dialog, still in nobody's list.

use localixd_contracts::access::DeviceGrant;
use serde_json::{Value, json};

use crate::kit::{ended, offered};
use crate::rig::Rig;
use crate::{asked, in_the_list, listed, opened};

/// A new aside with no turn yet, `theirs` in `fake`: its id.
fn made(rig: &mut Rig, conn: localixd_core::ConnId, theirs: &str) -> String {
    let req = asked(rig, conn);
    let new = rig.take("session/new");
    let mut answer = offered(&["m1"]);
    answer["sessionId"] = json!(theirs);
    rig.answer(&new, answer);
    let answer: Value = Rig::answer_to(&rig.drain(conn), req).unwrap();
    answer["sessionId"].as_str().unwrap().to_owned()
}

#[test]
fn moved_to_another_harness_it_is_one_still() {
    let mut rig = Rig::with_harnesses(&["fake", "beta"]);
    let app = rig.client_with(DeviceGrant::local());
    let named = json!({ "cwd": crate::rig::CWD, "mcpServers": [], "_meta": { "ai.localix/kind": "system", "ai.localix/harness": { "id": "beta" } } });
    // What beta offers is learned from a question asked of it.
    rig.request(app, "session/new", named);
    let new = rig.take("session/new");
    let mut answer = offered(&["b1"]);
    answer["sessionId"] = json!("b-0");
    rig.answer(&new, answer.clone());
    let id = made(&mut rig, app, "h-1");
    let params = json!({ "sessionId": id, "configId": "model", "type": "id", "value": "beta/b1" });
    let req = rig.request(app, "session/set_config_option", params);
    let new = rig.take("session/new");
    answer["sessionId"] = json!("b-1");
    rig.answer(&new, answer);
    let got = rig.drain(app);
    assert!(Rig::answer_to(&got, req).is_ok());
    assert_eq!(rig.records[&id].harness_session, "b-1");
    rig.update("b-1", &crate::state("running"));
    rig.update("b-1", &crate::state("idle"));
    assert_eq!(listed(&got) + listed(&rig.drain(app)), 0);
    assert_eq!(in_the_list(&mut rig, app), json!([]));
    let again = opened(&mut rig, app, &id).unwrap();
    assert_eq!(again["_meta"]["ai.localix/kind"], "aside");
}

#[test]
fn made_anew_where_its_harness_kept_nothing_it_is_one_still() {
    let mut rig = Rig::new();
    let app = rig.client_with(DeviceGrant::local());
    let id = made(&mut rig, app, "h-1");
    ended(&mut rig, "fake");
    let prompt = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "hi" }] });
    rig.request(app, "session/prompt", prompt);
    let resume = rig.take("session/resume");
    rig.refuse(&resume, -32002, "Resource not found");
    let new = rig.take("session/new");
    let mut answer = offered(&["m1"]);
    answer["sessionId"] = json!("h-2");
    rig.answer(&new, answer);
    assert_eq!(rig.take("session/prompt").params["sessionId"], "h-2");
    rig.update("h-2", &crate::state("idle"));
    assert_eq!(listed(&rig.drain(app)), 0);
    assert_eq!(in_the_list(&mut rig, app), json!([]));
    assert!(!rig.was_asked("session/delete"));
}
