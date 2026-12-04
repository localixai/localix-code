//! What a chat's agent pays to work the window, measured over the tool's own HTTP door: the
//! time of a `list` (the median and the slowest of many), the size of a listing as tabs are
//! opened and of one read again with `since`, the time to open a terminal, and the size of the
//! tool's definition, which every turn of the agent carries. Run with `cargo test --release
//! --lib agents_bench -- --ignored --nocapture`; the figures go to the plan's item, and the bars
//! below are what a change must not break.

use std::time::{Duration, Instant};

use serde_json::{Value, json};

use super::{Access, call, served};
use crate::desk::Agents as _;

/// The slowest median of a `list` with forty tabs open.
const MOST_LIST: Duration = Duration::from_millis(5);
/// The most a listing of forty tabs may weigh, and one read again with nothing changed.
const MOST_LISTING: usize = 6 * 1024;
const MOST_AGAIN: usize = 64;
/// The most the tool's definition may weigh: the agent carries it every turn.
const MOST_DEFINITION: usize = 24 * 1024;

fn median(mut times: Vec<Duration>) -> Duration {
    times.sort_unstable();
    times[times.len() / 2]
}

#[test]
#[ignore = "a measurement: run on demand, in release"]
fn agents_bench_a_list_is_quick_and_small_and_the_tool_is_light() {
    let (scratch, _desk, agents) = served();
    let access = agents.grant("c1", &scratch.path().join("shop")).unwrap();
    let list = json!({"action": "list"});
    let mut opened = vec![];
    for n in 1..=40 {
        let open = json!({"action": "open", "kind": "terminal",
            "command": format!("printf 'up{n}'; exec sleep 60"), "wait_for": format!("up{n}")});
        let started = Instant::now();
        assert_eq!(call(&access, "window", &open).0, 200);
        opened.push(started.elapsed());
        if [1, 10, 40].contains(&n) {
            let (_, said) = call(&access, "window", &list);
            println!("listing of {n} tabs: {} bytes", said.len());
        }
    }
    let mut times = vec![];
    let mut said = String::new();
    for _ in 0..200 {
        let started = Instant::now();
        said = call(&access, "window", &list).1;
        times.push(started.elapsed());
    }
    let slowest = times.iter().max().copied().unwrap_or_default();
    let typical = median(times);
    let version: u64 = (said.rsplit("Version ").next())
        .and_then(|tail| tail.trim_end_matches('.').parse().ok())
        .unwrap();
    let again = call(
        &access,
        "window",
        &json!({"action": "list", "since": version}),
    )
    .1;
    let definition = tools_list(&access);
    println!(
        "list of 40 tabs: median {typical:?}, slowest {slowest:?}; {} bytes; again: {} bytes",
        said.len(),
        again.len()
    );
    println!(
        "open a terminal and wait for its text: median {:?}",
        median(opened)
    );
    println!("the tool's definition: {} bytes", definition.len());
    assert!(typical <= MOST_LIST, "{typical:?}");
    assert!(said.len() <= MOST_LISTING, "{}", said.len());
    assert!(again.len() <= MOST_AGAIN, "{again}");
    assert!(definition.len() <= MOST_DEFINITION, "{}", definition.len());
}

/// The tools as `tools/list` gives them, the bytes an agent reads.
fn tools_list(access: &Access) -> String {
    use std::io::{Read, Write};
    let address = (access.url.trim_start_matches("http://")).trim_end_matches("/mcp");
    let body = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}).to_string();
    let mut stream = std::net::TcpStream::connect(address).unwrap();
    let request = format!(
        "POST /mcp HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {}\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        access.token,
        body.len()
    );
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    let body = answer
        .split_once("\r\n\r\n")
        .map(|(_, body)| body)
        .unwrap_or_default();
    serde_json::from_str::<Value>(body).unwrap()["result"].to_string()
}
