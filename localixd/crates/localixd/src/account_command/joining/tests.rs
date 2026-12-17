//! `localixd login` following the machine's request to join over a `serve` whose notifications
//! and answers come in one order on one socket (V2: the socket's lines scripted, every order a
//! `serve` may write them in). A request that ends while the command still waits for its
//! `trust/state` answer is said all the same: a notification read on the way to an answer is
//! kept for the wait after it, never dropped. Of the whole states told before an answer only the
//! last counts: it is never older than the answer (the keeper tells each state as it takes it,
//! and its answer comes a step behind), and may be newer.

use futures::{SinkExt as _, StreamExt as _};
use localixd_contracts::ext::notifications::{Notify as _, TrustChangedNote};
use localixd_core::{AccountAsk, TrustAsk};
use serde_json::{Value, json};

use super::after_login;
use crate::account_command::way::Way;

const DEVICE: &str = "6d2b8e4f1a3c5d7e9f0a1b2c3d4e5f60";
const RID: &str = "CwsLCwsLCwsLCwsLCwsLCw";

fn state(standing: &str) -> Value {
    let mut state = json!({ "standing": standing, "device": DEVICE, "seq": 1,
                            "devices": [], "enrollKeys": [] });
    if standing == "joining" {
        state["joining"] = json!({ "rid": RID });
    }
    state
}

fn changed(standing: &str) -> String {
    json!({ "jsonrpc": "2.0", "method": "_ai.localix/trust/changed", "params": state(standing) })
        .to_string()
}

fn ended(how: &str) -> String {
    let params = json!({ "rid": RID, "side": "join", "name": "box", "platform": "linux",
                         "ended": how });
    json!({ "jsonrpc": "2.0", "method": "_ai.localix/trust/request", "params": params }).to_string()
}

/// The `trust/state` answer, the command's second call on the socket.
fn answer(standing: &str) -> String {
    json!({ "jsonrpc": "2.0", "id": 2, "result": state(standing) }).to_string()
}

/// A way to a `serve` that writes `lines`, in order, then holds the socket open.
fn serving(lines: Vec<String>) -> Way {
    let said = futures::stream::iter(lines.into_iter().map(Ok));
    let stream = Box::pin(said.chain(futures::stream::pending()));
    let sink = Box::pin(futures::sink::drain().sink_map_err(|never| match never {}));
    Way::Serve {
        sink,
        stream,
        next: 1,
        held: std::collections::VecDeque::new(),
    }
}

/// The request ended `limited` before the command asked where it stands: the notes came first on
/// the socket, the answer (`outside`) after them. The command says why and ends.
#[tokio::test(start_paused = true)]
async fn a_request_that_ended_before_the_state_was_answered_is_said() {
    let lines = vec![
        changed("joining"),
        ended("limited"),
        changed("outside"),
        answer("outside"),
    ];
    let mut way = serving(lines);
    let ended = after_login(&mut way, None).await;
    let said = ended.unwrap_err();
    assert!(said.contains("asked to join too often"), "{said}");
}

/// The same request, its state answered first and its end told after: the order that always
/// passed.
#[tokio::test(start_paused = true)]
async fn a_request_that_ends_after_the_state_was_answered_is_said() {
    let lines = vec![
        answer("unknown"),
        changed("joining"),
        ended("limited"),
        changed("outside"),
    ];
    let mut way = serving(lines);
    let said = after_login(&mut way, None).await.unwrap_err();
    assert!(said.contains("asked to join too often"), "{said}");
}

/// The machine asked to join before the command asked where it stands: of the states before
/// the answer (`outside`, then `joining`) only the last is read after it, so the denial after it
/// is said as a denial, not as a request that went.
#[tokio::test(start_paused = true)]
async fn only_the_last_state_told_before_the_answer_follows_it() {
    let lines = vec![
        changed("outside"),
        changed("joining"),
        answer("joining"),
        ended("denied"),
        changed("outside"),
    ];
    let mut way = serving(lines);
    let said = after_login(&mut way, None).await.unwrap_err();
    assert!(said.contains("denied"), "{said}");
}

/// The answer was taken (`outside`) a step before the keeper asked to join and told `joining`,
/// which reached the socket first: the newer state is read after the answer, not lost to it.
#[tokio::test(start_paused = true)]
async fn a_state_newer_than_the_answer_that_came_before_it_is_read_after_it() {
    let mut way = serving(vec![
        changed("joining"),
        answer("outside"),
        changed("outside"),
    ]);
    let answered = way.call(AccountAsk::Trust(TrustAsk::State)).await.unwrap();
    assert_eq!(answered["standing"], "outside");
    let (_, next) = way.notified(&[TrustChangedNote::NAME]).await.unwrap();
    assert_eq!(next["standing"], "joining");
}
