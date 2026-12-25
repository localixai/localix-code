//! A session's queue on a running daemon (docs/protocol.md "`_ai.localix/queue/*`", LXD-060; D5,
//! D6, S1): `serve` as a person runs it, `local` on its socket and the device `ci` on the TCP port.
//! Prompts put while a turn runs go one after another with every client gone; two clients see one
//! queue; a client cut off before its answer puts the same key again and nothing goes twice; a stop
//! holds them, with an agent of ACP v1 too; and a daemon killed with prompts waiting has them all
//! when it is back, standing. The agent is the test kit's, which says back what it was given, so
//! what went is read from its history. Waits are for a message, each bounded.

#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::panic,
    reason = "test code: a broken fixture is the test's failure"
)]

#[path = "work_sync/rig.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod rig;
#[path = "work_sync/wire.rs"]
#[allow(
    dead_code,
    reason = "shared by two test targets, each using part of it"
)]
mod wire;

use std::time::Duration;

use rig::Rig;
use serde_json::{Value, json};
use wire::Client;

/// Far longer than any answer takes: a failure is a missing answer, never a slow machine.
const WITHIN: Duration = Duration::from_secs(30);

async fn made(client: &mut Client, cwd: &str) -> Value {
    let params = json!({ "cwd": cwd, "mcpServers": [] });
    client.result("session/new", &params).await["sessionId"].clone()
}

/// Opens the session and gives its queue: `null` when nothing waits.
async fn open(client: &mut Client, id: &Value, cwd: &str) -> Value {
    let opened = opened(client, id, cwd, &Value::Null).await;
    opened["_meta"]["ai.localix/queue"].clone()
}

/// The answer that opens the session, its history from `from`.
async fn opened(client: &mut Client, id: &Value, cwd: &str, from: &Value) -> Value {
    let params = json!({ "sessionId": id, "cwd": cwd, "mcpServers": [], "replayFrom": from });
    client.result("session/resume", &params).await
}

fn prompt(id: &Value, key: &str, words: &str) -> Value {
    json!({ "sessionId": id, "key": key, "prompt": [{ "type": "text", "text": words }] })
}

async fn put(client: &mut Client, id: &Value, key: &str, words: &str) -> Value {
    let params = prompt(id, key, words);
    client.result("_ai.localix/queue/put", &params).await["state"].clone()
}

/// The keys of a queue's prompts.
fn keys(queue: &Value) -> Vec<&str> {
    let prompts = queue["prompts"].as_array().into_iter().flatten();
    prompts
        .map(|prompt| prompt["key"].as_str().unwrap())
        .collect()
}

/// Waits until the queue as `client` is told it holds `wanted`.
async fn until(client: &mut Client, wanted: &[&str]) -> Value {
    loop {
        let changed = client.told("_ai.localix/queue/changed").await;
        if keys(&changed["queue"]) == wanted {
            return changed["queue"].clone();
        }
    }
}

/// What the person said in the session, in order, as the daemon's history has it once the queue
/// is empty and no turn runs.
async fn said(client: &mut Client, id: &Value, cwd: &str) -> Vec<String> {
    let page = json!({ "type": "_ai.localix/page", "turns": 100 });
    let opened = opened(client, id, cwd, &page).await;
    let updates = opened["_meta"]["ai.localix/page"]["updates"].clone();
    let mut said = Vec::new();
    for note in updates.as_array().unwrap() {
        let update = &note["update"];
        let content = match update["sessionUpdate"].as_str().unwrap() {
            "user_message" => &update["content"][0],
            "user_message_chunk" => &update["content"],
            _ => continue,
        };
        said.push(content["text"].as_str().unwrap().to_owned());
    }
    said
}

/// The list says the session's turn ended with nothing left to go.
async fn at_rest(client: &mut Client, id: &Value) {
    tokio::time::timeout(WITHIN, async {
        loop {
            let listed = client.result("session/list", &json!({})).await;
            let row = listed["sessions"].as_array().unwrap().iter();
            let mut row = row.filter(|row| row["sessionId"] == *id);
            let turn = row
                .next()
                .map(|row| row["_meta"]["ai.localix/turn"].clone());
            if turn.is_some_and(|turn| turn["state"] == "idle") {
                return;
            }
            // Its next change is told; the list is read again on it, never on a period.
            client.told("_ai.localix/sessions/changed").await;
        }
    })
    .await
    .unwrap();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn prompts_go_one_after_another_with_every_client_gone() {
    let rig = Rig::start().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    assert_eq!(put(&mut me, &id, "k-1", "slow 20 10").await, "sending");
    assert_eq!(put(&mut me, &id, "k-2", "say two").await, "waiting");
    assert_eq!(put(&mut me, &id, "k-3", "say three").await, "waiting");
    drop(me);
    // Another client only reads the list, watching no chat, until the turns are over; then it
    // opens the chat, and finds them sent or the last of them on its way.
    let mut later = rig.local().await;
    at_rest(&mut later, &id).await;
    let queue = open(&mut later, &id, &rig.a).await;
    if !queue.is_null() {
        until(&mut later, &[]).await;
    }
    at_rest(&mut later, &id).await;
    let words = said(&mut later, &id, &rig.a).await;
    assert_eq!(words, ["slow 20 10", "say two", "say three"]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn two_clients_see_one_queue_and_change_it() {
    let rig = Rig::start().await;
    let (mut local, mut ci) = (rig.local().await, rig.ci().await);
    let id = made(&mut local, &rig.a).await;
    put(&mut local, &id, "hold", "permit").await;
    put(&mut local, &id, "l-1", "say local").await;
    let queue = open(&mut ci, &id, &rig.a).await;
    assert_eq!(keys(&queue).last(), Some(&"l-1"), "{queue}");
    put(&mut ci, &id, "c-1", "say ci").await;
    until(&mut local, &["l-1", "c-1"]).await;
    until(&mut ci, &["l-1", "c-1"]).await;
    // Both edit the first at once: one takes its place, the other is told no.
    let instead = |key: &str| {
        let mut params = prompt(&id, key, "say edited");
        params["instead"] = json!(["l-1"]);
        params
    };
    let mine = local.ask("_ai.localix/queue/put", &instead("l-2")).await;
    let theirs = ci.ask("_ai.localix/queue/put", &instead("c-2")).await;
    let (mine, theirs) = (local.answer(mine).await, ci.answer(theirs).await);
    let won = match (mine.get("result"), theirs.get("result")) {
        (Some(_), None) => "l-2",
        (None, Some(_)) => "c-2",
        _ => panic!("one edit wins: {mine} {theirs}"),
    };
    until(&mut local, &[won, "c-1"]).await;
    until(&mut ci, &[won, "c-1"]).await;
    let taken = json!({ "sessionId": id, "key": "c-1" });
    let answer = local.result("_ai.localix/queue/remove", &taken).await;
    assert_eq!(answer["removed"], true);
    until(&mut ci, &[won]).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_client_cut_off_before_its_answer_puts_again_and_nothing_goes_twice() {
    let rig = Rig::start().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    // Sent, and the connection lost before the answer was read: whether it arrived is not known.
    me.ask("_ai.localix/queue/put", &prompt(&id, "k-1", "say once"))
        .await;
    drop(me);
    let mut again = rig.local().await;
    open(&mut again, &id, &rig.a).await;
    for _ in 0..3 {
        put(&mut again, &id, "k-1", "say once").await;
    }
    put(&mut again, &id, "k-2", "say last").await;
    at_rest(&mut again, &id).await;
    let mut words = said(&mut again, &id, &rig.a).await;
    if words.len() < 2 {
        until(&mut again, &[]).await;
        at_rest(&mut again, &id).await;
        words = said(&mut again, &id, &rig.a).await;
    }
    assert_eq!(words, ["say once", "say last"]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_daemon_killed_with_prompts_waiting_has_them_all_and_waits_for_a_word() {
    let mut rig = Rig::start().await.keeping_sessions().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    put(&mut me, &id, "hold", "permit").await;
    put(&mut me, &id, "k-1", "say one").await;
    put(&mut me, &id, "k-2", "say two").await;
    until(&mut me, &["k-1", "k-2"]).await;
    drop(me);
    rig.crash().await;
    let mut me = rig.local().await;
    let queue = open(&mut me, &id, &rig.a).await;
    assert_eq!(keys(&queue), ["k-1", "k-2"]);
    assert_eq!(queue["held"], json!({ "reason": "restarted" }));
    let session = json!({ "sessionId": id });
    me.result("_ai.localix/queue/resume", &session).await;
    until(&mut me, &[]).await;
    at_rest(&mut me, &id).await;
    let words = said(&mut me, &id, &rig.a).await;
    let after: Vec<&String> = words
        .iter()
        .filter(|said| said.starts_with("say"))
        .collect();
    assert_eq!(after, ["say one", "say two"], "{words:?}");
}

/// Most agents people run speak ACP v1, whose turns the translator says (`docs/versions.md`).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_agent_of_acp_v1_is_given_them_in_order_and_a_stop_holds_them() {
    let rig = Rig::start().await.speaking_v1().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    let session = json!({ "sessionId": id });
    // Far longer than the test: only the stop ends it.
    put(&mut me, &id, "k-1", "slow 3000 20").await;
    put(&mut me, &id, "k-2", "say two").await;
    put(&mut me, &id, "k-3", "say three").await;
    until(&mut me, &["k-2", "k-3"]).await;
    me.note("session/cancel", &session).await;
    let held = loop {
        let queue = until(&mut me, &["k-2", "k-3"]).await;
        if queue.get("held").is_some() {
            break queue["held"].clone();
        }
    };
    assert_eq!(held, json!({ "reason": "cancelled" }));
    me.result("_ai.localix/queue/resume", &session).await;
    until(&mut me, &[]).await;
    at_rest(&mut me, &id).await;
    let words = said(&mut me, &id, &rig.a).await;
    assert_eq!(words, ["slow 3000 20", "say two", "say three"]);
}

/// Such an agent gives a history back only to a session closed and loaded anew, which ends the
/// turn that runs in it (D6): opened from another device meanwhile, the chat goes on.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn an_agent_of_acp_v1_goes_on_while_another_device_opens_the_chat() {
    let rig = Rig::start().await.speaking_v1().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    let session = json!({ "sessionId": id });
    // Its process ends with the turn, so the next runs in one nobody asked for the history.
    put(&mut me, &id, "k-1", "crash").await;
    until(&mut me, &[]).await;
    at_rest(&mut me, &id).await;
    put(&mut me, &id, "k-2", "slow 3000 20").await;
    put(&mut me, &id, "k-3", "say three").await;
    until(&mut me, &["k-3"]).await;
    let mut phone = rig.ci().await;
    let page = json!({ "type": "_ai.localix/page", "turns": 6 });
    let given = opened(&mut phone, &id, &rig.a, &page).await;
    assert_eq!(keys(&given["_meta"]["ai.localix/queue"]), ["k-3"]);
    let page = &given["_meta"]["ai.localix/page"];
    assert_eq!(page["complete"], false, "{page}");
    let last = page["updates"].as_array().unwrap().last().unwrap();
    assert_eq!(last["update"]["state"], "running", "{page}");
    // Its turn ends as the person stops it, and what waits then goes after all.
    me.note("session/cancel", &session).await;
    while until(&mut me, &["k-3"]).await.get("held").is_none() {}
    me.result("_ai.localix/queue/resume", &session).await;
    until(&mut me, &[]).await;
    at_rest(&mut me, &id).await;
    let words = said(&mut me, &id, &rig.a).await;
    assert_eq!(words.last().map(String::as_str), Some("say three"));
}

/// A chat outlives its agent's process, which ends as the agent is upgraded. An agent of ACP v1
/// gives its messages no ids of their own, and those the daemon gives them are given once: a
/// message with the id of an earlier one would take its place on every screen.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_message_after_an_agent_of_acp_v1_started_again_has_an_id_of_its_own() {
    let rig = Rig::start().await.speaking_v1().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    let mut from = json!({ "type": "_ai.localix/page", "turns": 9 });
    let begun = opened(&mut me, &id, &rig.a, &from).await;
    from["after"] = begun["_meta"]["ai.localix/page"]["cursor"].clone();
    for (key, words) in [("k-1", "say one"), ("k-2", "crash"), ("k-3", "say three")] {
        put(&mut me, &id, key, words).await;
        until(&mut me, &[]).await;
        at_rest(&mut me, &id).await;
    }
    // Every message told since, as a client that follows the chat has it.
    let since = opened(&mut me, &id, &rig.a, &from).await;
    let mut told = Vec::new();
    for note in (since["_meta"]["ai.localix/page"]["updates"].as_array()).unwrap() {
        if let Some(message) = note["update"]["messageId"].as_str() {
            let prompt = &note["update"]["_meta"]["ai.localix/prompt"]["idempotencyKey"];
            told.push((
                message.to_owned(),
                prompt.as_str().unwrap_or("-").to_owned(),
            ));
        }
    }
    // The words of one answer come in chunks of its id.
    told.dedup();
    let prompts: Vec<&str> = told.iter().map(|(_, prompt)| prompt.as_str()).collect();
    assert_eq!(prompts, ["k-1", "-", "k-2", "k-3", "-"], "{told:?}");
    let ids: std::collections::BTreeSet<&String> = told.iter().map(|(id, _)| id).collect();
    assert_eq!(ids.len(), told.len(), "{told:?}");
}

/// The queue is of the `serve` that holds the folder (S4): a daemon that serves on its own beside
/// it neither shows nor sends what waits there, and leaves nothing there that `serve` would.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_daemon_on_its_own_beside_serve_has_no_part_in_its_queue() {
    let mut rig = Rig::start().await.keeping_sessions().await;
    let mut me = rig.local().await;
    let id = made(&mut me, &rig.a).await;
    put(&mut me, &id, "hold", "permit").await;
    put(&mut me, &id, "k-1", "say one").await;
    until(&mut me, &["k-1"]).await;
    let (mut alone, mut other) = rig.embedded().await;
    let queue = open(&mut other, &id, &rig.a).await;
    assert!(queue.is_null(), "{queue}");
    assert_eq!(put(&mut other, &id, "e-1", "permit").await, "sending");
    assert_eq!(put(&mut other, &id, "e-2", "say late").await, "waiting");
    until(&mut other, &["e-2"]).await;
    drop(other);
    tokio::time::timeout(WITHIN, alone.wait())
        .await
        .unwrap()
        .unwrap();
    drop(me);
    rig.crash().await;
    let mut me = rig.local().await;
    let queue = open(&mut me, &id, &rig.a).await;
    assert_eq!(keys(&queue), ["k-1"]);
}
