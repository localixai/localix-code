//! The JSON-RPC 2.0 envelope as a peer meets it (V3): each good line handed over once, each bad
//! one answered by the code JSON-RPC gives it, under the request's own id where that could be
//! read, and an answer that cannot be read failing what waits for it.

#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

mod rig;

use localixd_acp::{Inbound, ToClient, ToHarness};
use localixd_contracts::acp::Error;
use localixd_contracts::frame::{AskId, ReqId};
use rig::{Takes, client, harness};
use serde_json::{Value, json};

#[tokio::test]
async fn a_request_is_numbered_in_order_and_answered_under_its_own_id() {
    let mut peer = client(Takes::All, 16, Vec::new());
    let ids = [json!(7), json!("a-7"), Value::Null, json!(-1), json!(7)];
    for (at, id) in ids.iter().enumerate() {
        let line = json!({ "jsonrpc": "2.0", "id": id, "method": "m", "params": { "at": at } });
        peer.say(line.to_string()).await;
    }
    for at in 0..ids.len() {
        let (req, method, params) = peer.request().await;
        assert_eq!(req, ReqId::new(at as u64 + 1));
        assert_eq!((method.as_str(), params), ("m", json!({ "at": at })));
    }
    // Answered in another order than asked, each under the id its own request had.
    for (at, id) in ids.iter().enumerate().rev() {
        let answer = ToClient::answer(ReqId::new(at as u64 + 1), Ok(json!({ "at": at })));
        peer.outbox.send(answer).await.unwrap();
        let line = peer.read().await;
        assert_eq!(
            line,
            json!({ "jsonrpc": "2.0", "id": id, "result": { "at": at } })
        );
    }
}

#[tokio::test]
async fn params_left_out_are_null_and_members_nobody_named_are_ignored() {
    let mut peer = client(Takes::All, 16, Vec::new());
    for line in [
        r#"{"jsonrpc":"2.0","method":"n"}"#,
        r#"{"jsonrpc":"2.0","method":"n","params":null}"#,
        r#"  {"extra":[1,{"id":2}],"method":"n","jsonrpc":"2.0"} "#,
    ] {
        peer.say(line).await;
        let note = Inbound::Notification {
            method: "n".into(),
            params: Value::Null,
        };
        assert_eq!(peer.heard().await, note, "{line}");
    }
}

#[tokio::test]
async fn a_line_that_is_no_message_is_answered_by_its_code() {
    let mut peer = client(Takes::All, 16, Vec::new());
    let bad = [
        ("not json", -32700, Value::Null),
        ("[", -32700, Value::Null),
        (
            r#"{"jsonrpc":"2.0","id":1,"method":"m""#,
            -32700,
            Value::Null,
        ),
        ("17", -32600, Value::Null),
        ("[]", -32600, Value::Null),
        (
            r#"[{"jsonrpc":"2.0","id":1,"method":"m"}]"#,
            -32600,
            Value::Null,
        ),
        // The request can be told which of its requests this is.
        (r#"{"id":1,"method":"m"}"#, -32600, json!(1)),
        (
            r#"{"jsonrpc":"1.0","id":"b","method":"m"}"#,
            -32600,
            json!("b"),
        ),
        (r#"{"jsonrpc":"2.0","id":2,"method":3}"#, -32600, json!(2)),
        (
            r#"{"jsonrpc":"2.0","id":4,"method":"m","params":"p"}"#,
            -32600,
            json!(4),
        ),
        (r#"{"jsonrpc":"2.0","id":5}"#, -32600, json!(5)),
        // An id that is none is not said back.
        (
            r#"{"jsonrpc":"2.0","id":1.5,"method":"m"}"#,
            -32600,
            Value::Null,
        ),
        (
            r#"{"jsonrpc":"2.0","id":{},"method":"m"}"#,
            -32600,
            Value::Null,
        ),
    ];
    for (line, code, id) in bad {
        peer.say(line).await;
        let answer = peer.read().await;
        assert_eq!(answer["error"]["code"], code, "{line}: {answer}");
        assert_eq!(answer["id"], id, "{line}: {answer}");
        assert!(answer.get("result").is_none(), "{line}: {answer}");
    }
    // The connection goes on.
    peer.say(r#"{"jsonrpc":"2.0","method":"n"}"#).await;
    assert!(matches!(peer.heard().await, Inbound::Notification { .. }));
}

#[tokio::test]
async fn a_long_line_that_is_not_json_is_not_sent_back_whole() {
    let mut peer = client(Takes::All, 16, Vec::new());
    peer.say(format!("é{}", "x".repeat(1 << 20))).await;
    let answer = peer.read().await;
    assert_eq!(answer["error"]["code"], -32700);
    let said = answer["error"]["data"]["line"].as_str().unwrap();
    assert!(said.starts_with("éx"), "{said}");
    assert!(said.len() < 1024, "{} bytes sent back", said.len());
}

/// Asks the harness under `ask`; the id its line carries.
async fn asked(peer: &mut rig::Peer<ToHarness>, ask: u64) -> Value {
    let frame = ToHarness::Request {
        ask: AskId::new(ask),
        method: "session/new",
        params: json!({ "cwd": "/" }),
    };
    peer.outbox.send(frame).await.unwrap();
    let line = peer.read().await;
    assert_eq!(line["method"], "session/new");
    assert_eq!(line["params"], json!({ "cwd": "/" }));
    line["id"].clone()
}

#[tokio::test]
async fn an_answer_reaches_the_core_under_its_own_number() {
    let mut peer = harness(Takes::All, 16);
    let (one, two) = (asked(&mut peer, 41).await, asked(&mut peer, 42).await);
    assert_ne!(one, two);
    let refusal = json!({ "code": -32000, "message": "sign in", "data": { "why": 1 } });
    peer.say(json!({ "jsonrpc": "2.0", "id": two, "error": refusal }).to_string())
        .await;
    peer.say(json!({ "jsonrpc": "2.0", "id": one, "result": null }).to_string())
        .await;
    let Inbound::Answer { ask, result } = peer.heard().await else {
        panic!("not an answer");
    };
    let error = result.unwrap_err();
    assert_eq!(ask, AskId::new(42));
    assert_eq!(
        (i32::from(error.code), error.message.as_str(), error.data),
        (-32000, "sign in", Some(json!({ "why": 1 })))
    );
    let answer = Inbound::Answer {
        ask: AskId::new(41),
        result: Ok(Value::Null),
    };
    assert_eq!(peer.heard().await, answer);
}

#[tokio::test]
async fn an_answer_nothing_waits_for_is_ignored() {
    let mut peer = harness(Takes::All, 16);
    let id = asked(&mut peer, 5).await;
    let answer = json!({ "jsonrpc": "2.0", "id": id, "result": 1 }).to_string();
    for line in [
        r#"{"jsonrpc":"2.0","id":999,"result":1}"#,
        r#"{"jsonrpc":"2.0","id":"no","error":{"code":1,"message":""}}"#,
        &answer,
        // Said twice: the second is nobody's.
        &answer,
        r#"{"jsonrpc":"2.0","method":"n"}"#,
    ] {
        peer.say(line).await;
    }
    assert!(matches!(peer.heard().await, Inbound::Answer { ask, .. } if ask == AskId::new(5)));
    assert!(matches!(peer.heard().await, Inbound::Notification { .. }));
}

/// A request whose answer came but cannot be read would wait until its deadline, and a prompt,
/// which has none, forever.
#[tokio::test]
async fn an_answer_that_cannot_be_read_fails_the_request_it_names() {
    let mut peer = harness(Takes::All, 16);
    for broken in [
        json!({ "jsonrpc": "2.0", "error": { "code": "no number", "message": "x" } }),
        json!({ "jsonrpc": "2.0", "error": "a text" }),
        json!({ "jsonrpc": "2.0", "result": 1, "error": { "code": 1, "message": "both" } }),
        json!({ "result": 1 }),
    ] {
        let id = asked(&mut peer, 9).await;
        let mut line = broken;
        line["id"] = id;
        peer.say(line.to_string()).await;
        let Inbound::Answer { ask, result } = peer.heard().await else {
            panic!("not an answer");
        };
        assert_eq!(ask, AskId::new(9));
        assert!(result.is_err(), "{line}");
    }
    // Nothing is said back for an answer: it is not a request.
    assert!(peer.reads_nothing().await);
}

/// A peer whose library writes both members, one of them null, says one thing alone.
#[tokio::test]
async fn a_null_beside_a_result_or_an_error_is_no_second_answer() {
    let mut peer = harness(Takes::All, 16);
    let id = asked(&mut peer, 1).await;
    peer.say(json!({ "jsonrpc": "2.0", "id": id, "result": 3, "error": null }).to_string())
        .await;
    let answer = Inbound::Answer {
        ask: AskId::new(1),
        result: Ok(json!(3)),
    };
    assert_eq!(peer.heard().await, answer);
    let id = asked(&mut peer, 2).await;
    let error = json!({ "code": -32603, "message": "Internal error" });
    peer.say(json!({ "jsonrpc": "2.0", "id": id, "result": null, "error": error }).to_string())
        .await;
    let answer = Inbound::Answer {
        ask: AskId::new(2),
        result: Err(Error::internal_error()),
    };
    assert_eq!(peer.heard().await, answer);
}

/// A client keeps a question by its id: were one connection's id another's too, a client that came
/// back would take a new question for the old one.
#[tokio::test]
async fn no_id_of_one_connection_is_one_of_another() {
    let (mut one, mut other) = (harness(Takes::All, 16), harness(Takes::All, 16));
    let before = asked(&mut one, 1).await;
    assert_ne!(before, asked(&mut other, 1).await);
    // Answered on the other connection, the question of the first is nobody's there.
    other
        .say(json!({ "jsonrpc": "2.0", "id": before, "result": 1 }).to_string())
        .await;
    other.say(r#"{"jsonrpc":"2.0","method":"n"}"#).await;
    assert!(matches!(other.heard().await, Inbound::Notification { .. }));
}

/// The v1 translator sends a second request under one number of the core's (a session closed, then
/// loaded again): on the wire they are two requests.
#[tokio::test]
async fn a_number_of_the_cores_used_again_is_a_new_request_on_the_wire() {
    let mut peer = harness(Takes::All, 16);
    let first = asked(&mut peer, 3).await;
    peer.say(json!({ "jsonrpc": "2.0", "id": first, "result": 1 }).to_string())
        .await;
    assert!(matches!(peer.heard().await, Inbound::Answer { .. }));
    let second = asked(&mut peer, 3).await;
    assert_ne!(first, second);
    peer.say(json!({ "jsonrpc": "2.0", "id": second, "result": 2 }).to_string())
        .await;
    let answer = Inbound::Answer {
        ask: AskId::new(3),
        result: Ok(json!(2)),
    };
    assert_eq!(peer.heard().await, answer);
}

#[tokio::test]
async fn a_withdrawn_request_is_cancelled_once_and_its_late_answer_still_arrives() {
    let mut peer = harness(Takes::All, 16);
    let id = asked(&mut peer, 8).await;
    for _ in 0..2 {
        let withdraw = ToHarness::Withdraw(AskId::new(8));
        peer.outbox.send(withdraw).await.unwrap();
    }
    let cancel =
        json!({ "jsonrpc": "2.0", "method": "$/cancel_request", "params": { "requestId": id } });
    assert_eq!(peer.read().await, cancel);
    assert!(peer.reads_nothing().await, "cancelled twice");
    let error = json!({ "code": -32800, "message": "Request cancelled" });
    peer.say(json!({ "jsonrpc": "2.0", "id": id, "error": error }).to_string())
        .await;
    assert!(matches!(peer.heard().await, Inbound::Answer { ask, .. } if ask == AskId::new(8)));
}
