//! A chat as the tests of its opening find it: made in a harness whose sessions folder is known,
//! given one turn, its file printed once the daemon's own work in it went quiet; and the ways it
//! is opened, prompted and read.

use localixd_contracts::frame::ReqId;
use localixd_core::sessions::OWN_WRITES_MS;
use localixd_core::{ConnId, Ended, HarnessEvent, Input, Print};
use serde_json::{Value, json};

use crate::rig::{self, Rig};
use crate::updates::{self, person, said, state};

/// The folder the rig's harness keeps its sessions in.
pub(crate) const DIR: &str = "/sessions";

/// The file of the harness's session `theirs`, as this system joins a path.
pub(crate) fn file(theirs: &str) -> String {
    let path = std::path::Path::new(DIR).join(format!("work/{theirs}.jsonl"));
    path.to_string_lossy().into_owned()
}

/// A file of `size` bytes, its end said by them too.
pub(crate) fn print(size: u64) -> Print {
    Print {
        dev: 1,
        ino: 7,
        size,
        tail: [u8::try_from(size % 256).unwrap(); 32],
    }
}

/// The harness's options: two models, `current` chosen.
pub(crate) fn models(current: &str) -> Value {
    json!([{ "configId": "model", "name": "Model", "category": "model", "type": "select",
        "currentValue": current, "options": [{ "value": "a", "name": "A" }, { "value": "b", "name": "B" }] }])
}

/// A session of the harness's `theirs` given one turn, then quiet until its file was printed.
pub(crate) fn a_turn(rig: &mut Rig, one: ConnId, theirs: &str) -> String {
    let req = rig.request(
        one,
        "session/new",
        json!({ "cwd": rig::CWD, "mcpServers": [] }),
    );
    let asked = rig.take("session/new");
    rig.answer(
        &asked,
        json!({ "sessionId": theirs, "configOptions": models("a") }),
    );
    let id = Rig::answer_to(&rig.drain(one), req).unwrap()["sessionId"]
        .as_str()
        .unwrap()
        .to_owned();
    rig.prints.insert(file(theirs), print(100));
    rig.update(theirs, &person("u1", "hello"));
    rig.update(theirs, &state("running"));
    rig.update(theirs, &said("a1", "hi there"));
    rig.update(theirs, &state("idle"));
    rig.tick(OWN_WRITES_MS + 1_000);
    rig.drain(one);
    id
}

/// The harness's process ends: `stopped` by the daemon, or by itself.
pub(crate) fn ends(rig: &mut Rig, stopped: bool) {
    let ended = Ended {
        code: Some(i32::from(!stopped)),
        signal: None,
        stopped,
    };
    let conn = rig.harness.unwrap();
    rig.feed(Input::Harness(conn, HarnessEvent::Ended(ended)));
}

/// A client opens the chat, its history from `from`.
pub(crate) fn open(rig: &mut Rig, conn: ConnId, id: &str, from: &Value) -> ReqId {
    let params = json!({ "sessionId": id, "cwd": rig::CWD, "mcpServers": [], "replayFrom": from });
    rig.request(conn, "session/resume", params)
}

/// From where a client takes the newest turns in the answer.
pub(crate) fn page() -> Value {
    json!({ "type": "_ai.localix/page", "turns": 6 })
}

/// The texts a page's or a session's updates say.
pub(crate) fn texts(updates: &Value) -> Vec<String> {
    let updates = updates.as_array().unwrap();
    (updates.iter().map(updates::text))
        .filter(|text| !text.is_empty())
        .collect()
}

/// A client prompts the chat.
pub(crate) fn prompt(rig: &mut Rig, conn: ConnId, id: &str) -> ReqId {
    let params = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "go on" }] });
    rig.request(conn, "session/prompt", params)
}

/// The kinds of a page's or a session's updates.
pub(crate) fn kinds(updates: &Value) -> Vec<&str> {
    (updates.as_array().unwrap().iter())
        .filter_map(|note| note["update"]["sessionUpdate"].as_str())
        .collect()
}
