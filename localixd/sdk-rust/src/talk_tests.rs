//! A dialog against a daemon that answers as each test says, over streams in memory: what is asked of
//! it, in what order.
#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "messages made for a test: a broken one fails it"
)]

use serde_json::{Value, json};
use tokio::io::{
    AsyncBufReadExt as _, AsyncWriteExt as _, BufReader, DuplexStream, ReadHalf, WriteHalf,
};

use super::Talk;
use crate::ask::{NoAnswer, Question, ask};
use crate::connection::Connection;
use crate::protocol::types::{ClientCapabilities, Implementation};

#[path = "talk_level_tests.rs"]
mod level;

type Wire = Connection<ReadHalf<DuplexStream>, WriteHalf<DuplexStream>>;

/// Runs `client` against a daemon that says `answer`'s messages to each it is sent, an answer
/// among them given that one's id: what came of it, and all the client sent after its greeting.
async fn served<T>(
    client: impl AsyncFnOnce(&mut Wire) -> T,
    mut answer: impl FnMut(&str, &Value) -> Vec<Value>,
) -> (T, Vec<Value>) {
    let (ours, theirs) = tokio::io::duplex(1 << 16);
    let (reader, writer) = tokio::io::split(ours);
    let (theirs, mut answers) = tokio::io::split(theirs);
    let asks = async {
        let us = Implementation::new("t".to_owned(), "0".to_owned());
        let on = Connection::over(reader, writer, us, ClientCapabilities::new());
        let mut on = on.await.unwrap();
        client(&mut on).await
    };
    let daemon = async {
        let (mut lines, mut sent) = (BufReader::new(theirs).lines(), Vec::new());
        while let Some(line) = lines.next_line().await.unwrap() {
            let message: Value = serde_json::from_str(&line).unwrap();
            let method = message["method"].as_str().unwrap_or_default();
            let says = if method == "initialize" {
                let info = json!({"name": "d", "version": "0"});
                vec![json!({"result": {"protocolVersion": 2, "info": info, "capabilities": {}}})]
            } else {
                answer(method, &message["params"])
            };
            if method != "initialize" {
                sent.push(message.clone());
            }
            for mut said in says {
                said["jsonrpc"] = json!("2.0");
                if said.get("method").is_none() {
                    said["id"] = message["id"].clone();
                }
                answers
                    .write_all(format!("{said}\n").as_bytes())
                    .await
                    .unwrap();
            }
        }
        sent
    };
    tokio::join!(asks, daemon)
}

fn select(id: &str, now: &str, values: &[&str]) -> Value {
    let values = values.iter().map(|one| json!({"value": one, "name": one}));
    let values: Vec<_> = values.collect();
    json!({"type": "select", "configId": id, "category": id, "name": id, "currentValue": now,
        "options": values})
}

fn mode(now: &str) -> Value {
    json!([select("mode", now, &["auto", "read-only"])])
}

fn update(update: &Value) -> Value {
    json!({"method": "session/update", "params": {"sessionId": "a", "update": update}})
}

/// A turn that says `ok`, once its prompt was taken.
fn turn() -> Vec<Value> {
    let text = json!({"type": "text", "text": "ok"});
    vec![
        json!({"result": {"messageId": "m"}}),
        update(&json!({"sessionUpdate": "user_message", "messageId": "m"})),
        update(&json!({"sessionUpdate": "state_update", "state": "running"})),
        update(&json!({"sessionUpdate": "agent_message_chunk", "messageId": "w", "content": text})),
        update(
            &json!({"sessionUpdate": "state_update", "state": "idle", "stopReason": "end_turn"}),
        ),
    ]
}

/// A daemon whose agent has the modes `auto` and `read-only`, and does as it is told.
fn plain(method: &str, params: &Value) -> Vec<Value> {
    let kind = &params["_meta"]["ai.localix/kind"];
    match method {
        "session/new" => vec![
            json!({"result": {"sessionId": "a", "configOptions": mode("auto"),
            "_meta": {"ai.localix/kind": kind}}}),
        ],
        "session/set_config_option" => {
            let now = params["value"].as_str().unwrap();
            vec![json!({"result": {"configOptions": mode(now)}})]
        }
        "session/prompt" => turn(),
        "" | "session/cancel" => Vec::new(),
        _ => vec![json!({"result": {}})],
    }
}

/// The methods asked for, the client's answers and what it only tells left out.
fn methods(sent: &[Value]) -> Vec<&str> {
    let asked = sent.iter().filter(|one| one.get("id").is_some());
    asked.filter_map(|one| one["method"].as_str()).collect()
}

async fn asks(talk: &mut Talk, on: &mut Wire) -> Result<String, NoAnswer> {
    let never = std::future::pending();
    talk.ask(on, "why".to_owned(), Vec::new(), never, |_| {})
        .await
}

fn stays() -> Question {
    Question {
        folder: "/w".to_owned(),
        stays: true,
        ..Question::default()
    }
}

const SET: &str = "session/set_config_option";

#[tokio::test]
async fn the_calm_mode_is_asked_for_before_every_question() {
    let twice = async |on: &mut Wire| {
        let mut talk = Talk::begin(on, &stays()).await.unwrap();
        (asks(&mut talk, on).await, asks(&mut talk, on).await)
    };
    let (came, sent) = served(twice, plain).await;
    assert_eq!(came, (Ok("ok".to_owned()), Ok("ok".to_owned())));
    let order = [
        "session/new",
        SET,
        SET,
        "session/prompt",
        SET,
        "session/prompt",
    ];
    assert_eq!(methods(&sent), order);
    let sets = sent.iter().filter(|one| one["method"] == SET);
    for set in sets {
        assert_eq!(set["params"]["configId"], "mode");
        assert_eq!(set["params"]["value"], "read-only");
    }
}

/// An agent whose process was started again is in its own mode until it is asked for the calm one:
/// what was told of that before the answer is no mode it is in now.
#[tokio::test]
async fn a_mode_left_before_the_calm_one_was_set_again_is_no_reach() {
    let mut sets = 0;
    let anew = |method: &str, params: &Value| {
        let mut says = plain(method, params);
        sets += usize::from(method == SET);
        if method == SET && sets > 1 {
            let told =
                json!({"sessionUpdate": "config_option_update", "configOptions": mode("auto")});
            says.insert(0, update(&told));
        }
        says
    };
    let once = async |on: &mut Wire| {
        let mut talk = Talk::begin(on, &stays()).await.unwrap();
        asks(&mut talk, on).await
    };
    assert_eq!(served(once, anew).await.0, Ok("ok".to_owned()));
}

#[tokio::test]
async fn an_agent_that_leaves_the_calm_mode_in_its_turn_is_left() {
    let leaves = |method: &str, params: &Value| {
        let mut says = plain(method, params);
        if method == "session/prompt" {
            let told =
                json!({"sessionUpdate": "config_option_update", "configOptions": mode("auto")});
            says.insert(3, update(&told));
        }
        says
    };
    let once = async |on: &mut Wire| {
        let mut talk = Talk::begin(on, &stays()).await.unwrap();
        asks(&mut talk, on).await
    };
    let (came, sent) = served(once, leaves).await;
    assert_eq!(came, Err(NoAnswer::Reached));
    assert_eq!(sent.last().unwrap()["method"], "session/cancel");
}

/// The daemon's own requests, which come after a turn is over: a background task's, for one.
#[tokio::test]
async fn what_waits_for_an_answer_between_two_questions_is_refused() {
    let permission = json!({"id": 7, "method": "session/request_permission", "params": {
        "sessionId": "a", "title": "Run ls",
        "subject": {"type": "tool_call", "toolCall": {"toolCallId": "c", "title": "Run ls"}},
        "options": [{"optionId": "yes", "name": "Yes", "kind": "allow_once"},
            {"optionId": "no", "name": "No", "kind": "reject_once"}]}});
    let form = json!({"id": 8, "method": "elicitation/create", "params": {
        "sessionId": "a", "mode": "form", "message": "Which?",
        "requestedSchema": {"type": "object", "properties": {}}}});
    let mut first = true;
    let asking = |method: &str, params: &Value| {
        let mut says = plain(method, params);
        if method == "session/prompt" && std::mem::take(&mut first) {
            says.extend([permission.clone(), form.clone()]);
        }
        says
    };
    let twice = async |on: &mut Wire| {
        let mut talk = Talk::begin(on, &stays()).await.unwrap();
        asks(&mut talk, on).await.unwrap();
        asks(&mut talk, on).await
    };
    let (came, sent) = served(twice, asking).await;
    assert_eq!(came, Ok("ok".to_owned()));
    let answer = |id: i32| {
        let of = |one: &&Value| one["id"] == id && one.get("method").is_none();
        sent.iter().find(of).unwrap()["result"].clone()
    };
    let no = json!({"outcome": {"outcome": "selected", "optionId": "no"}});
    assert_eq!(answer(7), no);
    assert_eq!(answer(8), json!({"action": "cancel"}));
    let last = sent
        .iter()
        .rposition(|one| one["method"] == "session/prompt");
    let refused = sent.iter().rposition(|one| one.get("method").is_none());
    assert!(refused < last, "before the next question");
}

#[tokio::test]
async fn one_that_stays_and_cannot_be_calmed_is_deleted() {
    let wild = |method: &str, params: &Value| {
        let mut says = plain(method, params);
        if method == "session/new" {
            says[0]["result"]["configOptions"] = json!([select("mode", "auto", &["auto"])]);
        }
        says
    };
    let refuses = |method: &str, params: &Value| match method {
        SET => vec![json!({"error": {"code": -32603, "message": "no"}})],
        _ => plain(method, params),
    };
    let begin = async |on: &mut Wire| Talk::begin(on, &stays()).await.map(|_| ());
    let (came, sent) = served(begin, wild).await;
    assert_eq!(came, Err(NoAnswer::NoCalmMode));
    assert_eq!(methods(&sent), ["session/new", "session/delete"]);
    assert_eq!(sent[1]["params"]["sessionId"], "a");
    let begin = async |on: &mut Wire| Talk::begin(on, &stays()).await.map(|_| ());
    let (came, sent) = served(begin, refuses).await;
    assert!(matches!(came, Err(NoAnswer::Failed(_))), "{came:?}");
    assert_eq!(methods(&sent), ["session/new", SET, "session/delete"]);
}

/// Another model may have other modes: the calmest is chosen of those it has.
#[tokio::test]
async fn gone_on_with_the_model_is_set_and_then_the_calmest_of_its_modes() {
    let other = |method: &str, params: &Value| {
        let options = |model: &str, mode: &str, modes: &[&str]| {
            json!([
                select("model", model, &["x/one", "x/two"]),
                select("mode", mode, modes)
            ])
        };
        let options = match (method, params["value"].as_str()) {
            ("session/resume", _) => options("x/one", "ask", &["ask"]),
            (SET, Some("x/two")) => options("x/two", "auto", &["auto", "read-only"]),
            (SET, Some(mode)) => options("x/two", mode, &["auto", "read-only"]),
            _ => return plain(method, params),
        };
        let meta = json!({"ai.localix/kind": "aside"});
        vec![json!({"result": {"configOptions": options, "_meta": meta}})]
    };
    let about = Question {
        model: Some("x/two".to_owned()),
        ..stays()
    };
    let again = async |on: &mut Wire| Talk::again(on, "a", &about).await.map(|_| ());
    let (came, sent) = served(again, other).await;
    assert_eq!(came, Ok(()));
    let sets = sent.iter().filter(|one| one["method"] == SET);
    let sets: Vec<_> = sets.map(|one| one["params"]["value"].clone()).collect();
    assert_eq!(sets, ["x/two", "read-only"]);
}

/// Nobody would delete it: the caller is not told its id.
#[tokio::test]
async fn one_question_never_stays() {
    let once = async |on: &mut Wire| ask(on, stays(), |_| {}).await;
    let (came, sent) = served(once, plain).await;
    assert_eq!(came, Ok("ok".to_owned()));
    assert_eq!(sent[0]["params"]["_meta"]["ai.localix/kind"], "system");
}
