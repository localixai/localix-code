//! Held sessions and the agent's files, compared at use (LXD-051): no folder is followed. Once
//! the daemon's own work in a session has been quiet for `OWN_WRITES_MS`, its file is looked up by
//! the harness's id and printed. An idle session used again while its file prints the same is
//! served from the book with nothing asked of the harness; a file changed outside drops the book,
//! closes the session in its harness and replays it, before a client joins or a prompt is put.

#![allow(
    clippy::unwrap_used,
    clippy::panic,
    reason = "test code: a broken expectation is the test's failure"
)]

#[path = "sessions/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod rig;
#[path = "sessions/seen.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod seen;
#[path = "sessions/updates.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod updates;

use localixd_core::sessions::OWN_WRITES_MS;
use localixd_core::{ConnId, Print};
use rig::Rig;
use serde_json::json;
use updates::{person, said, state, text};

const DIR: &str = "/sessions";
const NAME: &str = "work/h-1.jsonl";
/// The session's file, `DIR` and `NAME` joined as this system joins a path.
fn file() -> String {
    std::path::Path::new(DIR)
        .join(NAME)
        .to_string_lossy()
        .into_owned()
}

fn print(size: u64) -> Print {
    Print {
        dev: 1,
        ino: 7,
        size,
        tail: [u8::try_from(size % 256).unwrap(); 32],
    }
}

/// A session made and given one turn, its file written by the harness meanwhile; the clock past
/// `OWN_WRITES_MS`, so its file is looked up and printed. `one` still watches it.
fn quiet() -> (Rig, ConnId, String) {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &state("running"));
    rig.update("h-1", &said("a1", "hi there"));
    rig.prints.insert(file(), print(100));
    rig.update("h-1", &state("idle"));
    assert!(
        rig.found.is_empty(),
        "nothing is looked up while the work speaks"
    );
    rig.tick(OWN_WRITES_MS + 1_000);
    assert_eq!(rig.found, [DIR], "looked up once its own work went quiet");
    assert!(
        rig.printed.is_empty(),
        "the look-up prints the file it finds"
    );
    (rig, one, id)
}

/// [`quiet`], then left by its client and held open in its harness.
fn held() -> (Rig, String) {
    let (mut rig, one, id) = quiet();
    let close = rig.request(one, "session/close", json!({ "sessionId": id }));
    assert!(Rig::answer_to(&rig.drain(one), close).is_ok());
    assert!(
        !rig.was_asked("session/close"),
        "a session whose file is compared is held open"
    );
    (rig, id)
}

/// A second client opens the session with its whole history: the texts it is sent.
fn reopen(rig: &mut Rig, id: &str) -> (ConnId, Vec<String>) {
    let two = rig.client();
    let params = json!({ "sessionId": id, "cwd": rig::CWD, "mcpServers": [], "replayFrom": { "type": "start" } });
    rig.request(two, "session/resume", params);
    let texts = Rig::updates(&rig.drain(two)).iter().map(text).collect();
    (two, texts)
}

#[test]
fn an_idle_reopen_of_an_unchanged_file_is_served_from_the_book_with_nothing_asked_of_the_harness() {
    let (mut rig, id) = held();
    let (_, texts) = reopen(&mut rig, &id);
    assert!(
        rig.asked.is_empty(),
        "the harness was asked {:?}",
        rig.asked
    );
    assert_eq!(rig.printed, [file()], "the file is printed again at use");
    assert!(texts.iter().any(|text| text == "hi there"), "{texts:?}");
}

#[test]
fn a_file_written_outside_is_noticed_only_at_use() {
    let (mut rig, id) = held();
    rig.prints.insert(file(), print(180));
    rig.tick(60_000);
    assert!(
        rig.asked.is_empty() && rig.printed.is_empty(),
        "nothing is read or asked until the session is used"
    );
    reopen(&mut rig, &id);
    let closed = rig.take("session/close");
    assert_eq!(closed.params, json!({ "sessionId": "h-1" }));
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
}

#[test]
fn a_file_found_changed_at_use_drops_the_book_closes_the_session_and_replays_it() {
    let (mut rig, id) = held();
    rig.prints.insert(file(), print(240));
    let (two, texts) = reopen(&mut rig, &id);
    assert!(
        texts.is_empty(),
        "nothing is served from the book: {texts:?}"
    );
    let methods: Vec<&str> = rig.asked.iter().map(|asked| asked.method).collect();
    assert_eq!(methods, ["session/close", "session/resume"]);
    let resumed = rig.take("session/resume");
    assert_eq!(resumed.params["replayFrom"], json!({ "type": "start" }));
    rig.update("h-1", &person("u1", "hello"));
    rig.update("h-1", &said("a1", "hi from the file"));
    rig.update("h-1", &json!({ "sessionUpdate": "replay_complete" }));
    rig.answer(&resumed, json!({ "configOptions": [] }));
    let replayed: Vec<String> = Rig::updates(&rig.drain(two)).iter().map(text).collect();
    assert_eq!(replayed, ["hello", "hi from the file", ""]);
}

#[test]
fn a_prompt_to_a_session_continued_outside_reopens_it_from_its_file_first() {
    let (mut rig, one, id) = quiet();
    rig.prints.insert(file(), print(300));
    let params = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "go on" }] });
    rig.request(one, "session/prompt", params);
    let methods: Vec<&str> = rig.asked.iter().map(|asked| asked.method).collect();
    assert_eq!(
        methods,
        ["session/close", "session/resume"],
        "the harness is not prompted from what it had in memory"
    );
    let resumed = rig.take("session/resume");
    rig.answer(&resumed, json!({ "configOptions": [] }));
    let prompted = rig.take("session/prompt");
    assert_eq!(prompted.params["sessionId"], "h-1");
}

#[test]
fn a_prompt_to_an_unchanged_session_goes_straight_to_its_harness() {
    let (mut rig, one, id) = quiet();
    let params = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "go on" }] });
    rig.request(one, "session/prompt", params);
    let methods: Vec<&str> = rig.asked.iter().map(|asked| asked.method).collect();
    assert_eq!(methods, ["session/prompt"]);
    assert_eq!(rig.printed, [file()]);
}

#[test]
fn a_session_used_while_its_own_work_is_fresh_is_not_printed() {
    let mut rig = Rig::following(Some(DIR));
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    rig.update("h-1", &state("running"));
    rig.update("h-1", &said("a1", "hi there"));
    rig.prints.insert(file(), print(100));
    rig.update("h-1", &state("idle"));
    let params = json!({ "sessionId": id, "prompt": [{ "type": "text", "text": "again" }] });
    rig.request(one, "session/prompt", params);
    assert!(rig.printed.is_empty() && rig.found.is_empty());
    assert!(rig.was_asked("session/prompt"));
}

#[test]
fn a_harness_whose_folder_is_not_known_replays_every_idle_reopen() {
    let mut rig = Rig::new();
    let one = rig.client();
    let id = rig.new_session(one, "h-1");
    let close = rig.request(one, "session/close", json!({ "sessionId": id }));
    let closing = rig.take("session/close");
    rig.answer(&closing, json!({}));
    assert!(Rig::answer_to(&rig.drain(one), close).is_ok());
    rig.tick(OWN_WRITES_MS + 1_000);
    reopen(&mut rig, &id);
    assert!(rig.was_asked("session/resume"));
    assert_eq!(rig.printed, Vec::<String>::new());
    assert_eq!(rig.found, Vec::<String>::new());
}
