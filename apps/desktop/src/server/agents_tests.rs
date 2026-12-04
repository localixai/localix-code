//! Tests of `agents`: a chat's agent reaches the window's tools with its chat's grant, over the
//! loopback, on a desk with no window.

use std::io::{Read, Write};
use std::net::TcpStream;

use serde_json::{Value, json};

use super::*;
use crate::desk::Agents as _;
use crate::testing::Scratch;

/// A desk with no window over a project with a repository, and the agents' side of it, with the
/// person's Agent access on.
fn served() -> (Scratch, Arc<Desk>, Arc<Agents>) {
    served_while(Arc::new(|| true))
}

fn served_while(allowed: Allowed) -> (Scratch, Arc<Desk>, Arc<Agents>) {
    let scratch = Scratch::new();
    std::fs::create_dir_all(scratch.path().join("shop/.git")).unwrap();
    let desk = Desk::new(
        None,
        true,
        scratch.path().join("shots"),
        Arc::new(crate::desk::Quiet),
        Arc::new(crate::store::Store::memory().unwrap()),
    );
    let agents = Arc::new(Agents::new(Arc::downgrade(&desk), allowed));
    desk.serve_agents(Arc::clone(&agents) as Arc<dyn crate::desk::Agents>);
    (scratch, desk, agents)
}

/// One tool call over HTTP with `access`: the status, and the result's text when it has one.
fn call(access: &Access, tool: &str, args: &Value) -> (u16, String) {
    let address = access
        .url
        .trim_start_matches("http://")
        .trim_end_matches("/mcp");
    let body = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/call",
        "params": {"name": tool, "arguments": args}})
    .to_string();
    let mut stream = TcpStream::connect(address).unwrap();
    let request = format!(
        "POST /mcp HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {}\r\n\
         Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        access.token,
        body.len()
    );
    stream.write_all(request.as_bytes()).unwrap();
    let mut answer = String::new();
    stream.read_to_string(&mut answer).unwrap();
    let status = answer.get(9..12).unwrap().parse().unwrap();
    let text = (answer.split_once("\r\n\r\n"))
        .and_then(|(_, body)| serde_json::from_str::<Value>(body).ok())
        .map(|said| {
            said["result"]["content"][0]["text"]
                .as_str()
                .unwrap_or_default()
                .to_string()
        })
        .unwrap_or_default();
    (status, text)
}

#[test]
fn a_chats_agent_opens_a_terminal_that_is_its_own_and_sees_it_listed_then_only_changes() {
    let (scratch, _desk, agents) = served();
    let access = agents.grant("c1", &scratch.path().join("shop")).unwrap();
    assert!(
        access.url.starts_with("http://127.0.0.1:"),
        "{}",
        access.url
    );
    assert_eq!(access.token.len(), 64);
    let open = json!({"action": "open", "kind": "terminal",
        "command": "printf 'up'; exec sleep 30", "wait_for": "up"});
    let (status, said) = call(&access, "window", &open);
    assert_eq!(status, 200);
    assert!(said.contains("t1"), "{said}");
    let (_, state) = call(&access, "window", &json!({"action": "list"}));
    // The window as it stands comes first: the project, the session, its Git, what waits.
    assert!(state.starts_with("Window:\nproject: "), "{state}");
    for line in [
        "\nsession: none",
        "\ngit: ",
        "\nwaiting: nothing for the person",
    ] {
        assert!(state.contains(line), "{line} in {state}");
    }
    // No chat tab is open here, so the terminal is the agent's elsewhere.
    assert!(state.contains("Yours elsewhere:\nt1 (terminal)"), "{state}");
    assert!(state.ends_with("Version 1."), "{state}");
    // Looked at again with that version, nothing changed.
    let again = json!({"action": "list", "since": 1});
    assert_eq!(
        call(&access, "window", &again).1,
        "Nothing changed since version 1."
    );
    let close = json!({"action": "close", "tab": "t1"});
    assert_eq!(call(&access, "window", &close).0, 200);
    let (_, closed) = call(&access, "window", &again);
    assert_eq!(
        closed,
        "Since version 1, now 2:\nNo tabs are open for you yet: `open` puts one beside this \
         chat.\nClosed: t1"
    );
}

#[test]
fn another_chats_agent_neither_sees_nor_touches_what_one_opened() {
    let (scratch, _desk, agents) = served();
    let shop = scratch.path().join("shop");
    let first = agents.grant("c1", &shop).unwrap();
    let second = agents.grant("c2", &shop).unwrap();
    let open = json!({"action": "open", "kind": "terminal",
        "command": "printf 'up'; exec sleep 30", "wait_for": "up"});
    assert_eq!(call(&first, "window", &open).0, 200);
    let (_, listed) = call(&second, "window", &json!({"action": "list"}));
    assert!(!listed.contains("t1 (terminal)"), "{listed}");
    let (_, refused) = call(&second, "window", &json!({"action": "close", "tab": "t1"}));
    assert!(refused.contains("among yours"), "{refused}");
    let (_, mine) = call(&first, "window", &json!({"action": "list"}));
    assert!(mine.contains("t1 (terminal)"), "{mine}");
}

#[test]
fn another_chats_tab_reads_as_one_that_is_not_there() {
    // What one chat opened is no more to another than a tab that does not exist: the answer
    // tells nothing of it, whatever is asked of it.
    let (scratch, _desk, agents) = served();
    let shop = scratch.path().join("shop");
    let first = agents.grant("c1", &shop).unwrap();
    let second = agents.grant("c2", &shop).unwrap();
    let open = json!({"action": "open", "kind": "terminal",
        "command": "printf 'up'; exec sleep 30", "wait_for": "up"});
    assert_eq!(call(&first, "window", &open).0, 200);
    for action in ["close", "interact"] {
        let (_, theirs) = call(&second, "window", &json!({"action": action, "tab": "t1"}));
        let (_, none) = call(&second, "window", &json!({"action": action, "tab": "t9"}));
        assert_eq!(theirs.replace("t1", "t9"), none, "{action}");
    }
}

/// What is open, asked.
static LIST: std::sync::LazyLock<Value> = std::sync::LazyLock::new(|| json!({"action": "list"}));

#[test]
fn a_chat_that_closed_is_refused_and_a_new_grant_takes_the_old_ones_place() {
    let (scratch, _desk, agents) = served();
    let shop = scratch.path().join("shop");
    let old = agents.grant("c1", &shop).unwrap();
    let new = agents.grant("c1", &shop).unwrap();
    assert_ne!(old.token, new.token);
    assert_eq!(old.url, new.url, "one server for every chat");
    assert_eq!(call(&old, "window", &LIST).0, 401);
    assert_eq!(call(&new, "window", &LIST).0, 200);
    agents.revoke("c1");
    assert_eq!(call(&new, "window", &LIST).0, 401);
}

#[test]
fn the_one_tool_is_window_described_by_the_desk() {
    let (_scratch, _desk, agents) = served();
    let tools = agents.tools.tools();
    let names: Vec<&str> = tools.iter().map(|tool| tool.name).collect();
    assert_eq!(names, ["window"]);
    assert_eq!(tools[0].input, crate::desk::schema());
    assert!(
        agents
            .tools
            .instructions()
            .contains(r#"{"action": "list"}"#)
    );
}

/// One request on a connection kept open: the time it took, and the status.
fn timed(stream: &mut TcpStream, access: &Access, body: &str) -> (std::time::Duration, u16) {
    let request = format!(
        "POST /mcp HTTP/1.1\r\nAuthorization: Bearer {}\r\nContent-Length: {}\r\n\r\n{body}",
        access.token,
        body.len()
    );
    let began = std::time::Instant::now();
    stream.write_all(request.as_bytes()).unwrap();
    let mut head = Vec::new();
    let mut byte = [0u8; 1];
    while !head.ends_with(b"\r\n\r\n") {
        stream.read_exact(&mut byte).unwrap();
        head.extend_from_slice(&byte);
    }
    let head = String::from_utf8(head).unwrap();
    let length: usize = (head.lines())
        .find_map(|line| line.strip_prefix("Content-Length: "))
        .map_or(0, |n| n.trim().parse().unwrap());
    let mut body = vec![0; length];
    stream.read_exact(&mut body).unwrap();
    (began.elapsed(), head.get(9..12).unwrap().parse().unwrap())
}

/// The budgets of the agent's way in, measured: `list` with ten tabs open (p50 within 5 ms, p95
/// within 20 ms over 200 calls), and a grant to its first `tools/list` within 50 ms. Run alone,
/// with `--ignored`, so other tests do not share the machine with it.
#[test]
#[ignore = "a measurement: run alone with --ignored"]
fn the_agents_way_in_is_within_its_budgets() {
    let (scratch, _desk, agents) = served();
    let shop = scratch.path().join("shop");
    let began = std::time::Instant::now();
    let access = agents.grant("c1", &shop).unwrap();
    let address = access
        .url
        .trim_start_matches("http://")
        .trim_end_matches("/mcp")
        .to_string();
    let mut stream = TcpStream::connect(&address).unwrap();
    let list = r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#;
    let (_, status) = timed(&mut stream, &access, list);
    let first = began.elapsed();
    assert_eq!(status, 200);
    for n in 0..10 {
        let open = json!({"action": "open", "kind": "terminal",
            "command": format!("printf 'up{n}'; exec sleep 60"), "wait_for": format!("up{n}")});
        assert_eq!(call(&access, "window", &open).0, 200);
    }
    let (_, said) = call(&access, "window", &LIST);
    println!("agent: list with 10 tabs is {} bytes", said.len());
    assert!(said.len() <= 1500, "{said}");
    let version: u64 = (said.rsplit_once("Version "))
        .and_then(|(_, n)| n.trim_end_matches('.').parse().ok())
        .unwrap();
    let (_, again) = call(
        &access,
        "window",
        &json!({"action": "list", "since": version}),
    );
    println!(
        "agent: list again with nothing changed is {} bytes",
        again.len()
    );
    assert!(again.len() <= 64, "{again}");
    let list = r#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"window","arguments":{"action":"list"}}}"#;
    let mut took: Vec<std::time::Duration> = (0..200)
        .map(|_| timed(&mut stream, &access, list).0)
        .collect();
    took.sort();
    let (p50, p95) = (took[100], took[190]);
    println!("agent: grant to tools/list {first:?}; list with 10 tabs p50 {p50:?}, p95 {p95:?}");
    assert!(first <= std::time::Duration::from_millis(50), "{first:?}");
    assert!(p50 <= std::time::Duration::from_millis(5), "{p50:?}");
    assert!(p95 <= std::time::Duration::from_millis(20), "{p95:?}");
}

#[test]
fn with_agent_access_off_a_chat_gets_no_tools_and_one_that_has_them_is_refused_until_it_is_on() {
    use std::sync::atomic::{AtomicBool, Ordering};
    let on = Arc::new(AtomicBool::new(true));
    let reads = Arc::clone(&on);
    let (scratch, _desk, agents) = served_while(Arc::new(move || reads.load(Ordering::SeqCst)));
    let project = scratch.path().join("shop");
    let access = agents.grant("c1", &project).unwrap();
    on.store(false, Ordering::SeqCst);
    assert!(
        agents.grant("c2", &project).is_none(),
        "a new chat got the tools"
    );
    let (_, refused) = call(&access, "window", &json!({"action": "list"}));
    assert!(refused.contains("Agent access off"), "{refused}");
    on.store(true, Ordering::SeqCst);
    let (_, listed) = call(&access, "window", &json!({"action": "list"}));
    assert!(!listed.contains("Agent access off"), "{listed}");
}

#[path = "agents_bench_tests.rs"]
mod bench;
