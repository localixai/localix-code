//! The hands' calls as the shell makes them, and the probe's replies read back within bounds.

#![allow(clippy::unwrap_used)]

use serde_json::{Value, json};

use super::{
    Called, MOST_REPLY, MOST_SOURCE, Outcome, call_script, called_of, install_script, reply_of,
    takes_probe,
};

/// A post of the shim's carrying `message`, sealed with a token as the probe seals it.
fn posted(message: &Value) -> String {
    json!({ "kind": "hands", "body": format!("t0ken\n{message}") }).to_string()
}

#[test]
fn a_call_is_one_of_the_probes_named_calls_under_its_ask_and_load() {
    let call = call_script(7, "5f1c-2", "act", &json!({ "op": "click", "ref": "e3" })).unwrap();
    assert!(
        call.ends_with(
            r#"("__dloop_call", "__CALL_KEY__", "7", "5f1c-2", "act", {"op":"click","ref":"e3"})"#
        ),
        "{call}"
    );
    assert!(call.contains("'missing'"));
}

#[test]
fn the_persons_selection_is_read_by_a_call_of_its_own() {
    let call = call_script(9, "e-4", "selection", &Value::Null).unwrap();
    assert!(
        call.ends_with(r#"("__dloop_call", "__CALL_KEY__", "9", "e-4", "selection", null)"#),
        "{call}"
    );
}

#[test]
fn no_script_of_the_agents_is_ever_a_call() {
    for name in ["settled", "comment", "answer", "find", "eval", ""] {
        assert!(call_script(1, "", name, &Value::Null).is_err(), "{name}");
    }
}

#[test]
fn a_word_with_quotes_stays_a_string() {
    let call = call_script(2, r#"a"); alert(1); ("#, "ready", &Value::Null).unwrap();
    assert!(call.contains(r#""a\"); alert(1); (""#), "{call}");
}

#[test]
fn the_shim_goes_in_before_the_probe() {
    let script = install_script("PROBE()");
    let shim = script.find("localixPages").unwrap();
    let probe = script.find("PROBE()").unwrap();
    assert!(shim < probe);
    assert!(script.ends_with(";'installed'"));
}

#[test]
fn the_call_scripts_answer_is_read() {
    assert_eq!(called_of("called"), Some(Called::Taken));
    assert_eq!(called_of("missing"), Some(Called::Missing));
    assert_eq!(called_of("refused"), Some(Called::Refused));
    assert_eq!(called_of("other"), None);
}

#[test]
fn a_reply_is_read_with_its_ask_and_word() {
    let reply = reply_of(&posted(
        &json!({ "ok": { "title": "Cart" }, "id": "12", "word": "e-3" }),
    ));
    let reply = reply.unwrap();
    assert_eq!(reply.ask, 12);
    assert_eq!(reply.word, "e-3");
    assert_eq!(
        reply.outcome,
        Outcome::Reply(json!({ "ok": { "title": "Cart" } }))
    );
}

#[test]
fn an_error_reply_keeps_what_the_page_told() {
    let message = json!({ "err": "stale", "id": "3", "word": "", "told": [{ "kind": "toast" }] });
    let reply = reply_of(&posted(&message)).unwrap();
    assert_eq!(
        reply.outcome,
        Outcome::Reply(json!({ "err": "stale", "told": [{ "kind": "toast" }] }))
    );
}

#[test]
fn a_message_that_answers_no_call_is_no_reply() {
    assert_eq!(
        reply_of(&posted(&json!({ "close": "https://a.test/" }))),
        None
    );
    assert_eq!(
        reply_of(&posted(&json!({ "ok": 1, "id": "x", "word": "" }))),
        None
    );
    assert_eq!(reply_of(r#"{"kind":"picked","ask":1,"picked":null}"#), None);
    assert_eq!(reply_of("not json"), None);
    assert_eq!(reply_of(r#"{"kind":"hands","body":"no line"}"#), None);
}

#[test]
fn a_post_past_its_bound_is_never_read() {
    let big = "x".repeat(MOST_REPLY);
    assert_eq!(
        reply_of(&posted(&json!({ "ok": big, "id": "4", "word": "w" }))),
        None
    );
    // Past the bound before anything is parsed: not even JSON is looked at.
    assert_eq!(reply_of(&"{".repeat(MOST_REPLY + 1)), None);
    let within = "x".repeat(1000);
    assert!(reply_of(&posted(&json!({ "ok": within, "id": "4", "word": "w" }))).is_some());
}

#[test]
fn the_probe_is_taken_once_a_run() {
    assert_eq!(takes_probe(None, "PROBE"), Ok(true));
    assert_eq!(takes_probe(Some("PROBE"), "PROBE"), Ok(false));
    assert!(takes_probe(Some("PROBE"), "OTHER").is_err());
    assert!(takes_probe(None, &"x".repeat(MOST_SOURCE + 1)).is_err());
}

#[test]
fn an_outcome_is_told_by_its_kind() {
    let told = |outcome: &Outcome| serde_json::to_value(outcome).unwrap();
    assert_eq!(told(&Outcome::Lost(true)), json!({ "lost": true }));
    assert_eq!(told(&Outcome::Error("no".into())), json!({ "error": "no" }));
    assert_eq!(
        told(&Outcome::Reply(json!({ "ok": 1 }))),
        json!({ "reply": { "ok": 1 } })
    );
}
