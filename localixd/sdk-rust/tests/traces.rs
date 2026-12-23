//! Every request and notification of the daemon's recorded conversations, both ways, read into the
//! SDK's types (AGENTS.md D3). What the record hides (`<noise>`: a time, a size) is of no type, and a
//! message that has any is left out; the deliberately wrong ones are answered with an error by the
//! daemon in the record too.
#![cfg(feature = "all")]
#![allow(
    clippy::unwrap_used,
    clippy::panic,
    clippy::indexing_slicing,
    reason = "test code: a record that is not as it should be is the test's failure"
)]

use std::collections::BTreeSet;

use localixd_sdk::protocol::{Agent, Client, Event, Peer};
use serde_json::Value;

#[test]
fn what_the_daemon_and_its_clients_said_is_read() {
    let folder = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../crates/localixd/tests/conformance/traces"
    );
    let (mut read, mut wrong) = (0, Vec::new());
    for file in std::fs::read_dir(folder).unwrap() {
        let file = file.unwrap().path();
        let text = std::fs::read_to_string(&file).unwrap();
        let lines: Vec<Value> = text
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        // ACP v1 is another protocol, which the daemon speaks to a client that asks for it.
        let v1 = |line: &Value| line["msg"]["params"]["protocolVersion"] == 1;
        if lines.iter().any(v1) {
            continue;
        }
        let refused = |line: &&Value| !line["msg"]["error"].is_null();
        let refused = lines.iter().filter(refused);
        let refused: BTreeSet<_> = refused.map(|line| line["msg"]["id"].to_string()).collect();
        for line in &lines {
            let message = &line["msg"];
            let text = message.to_string();
            let asked_wrong = refused.contains(&message["id"].to_string());
            // Whether something was cancelled is the peer's own affair, and it asked nothing.
            let cancel = message["method"] == "$/cancel_request";
            if message["method"].is_null() || asked_wrong || cancel || text.contains("<noise>") {
                continue;
            }
            let taken = if line["dir"] == "to-daemon" {
                taken(&mut Peer::<Agent, Client, ()>::new(), &text)
            } else {
                taken(&mut Peer::<Client, Agent, ()>::new(), &text)
            };
            match taken {
                Ok(()) => read += 1,
                Err(why) => wrong.push(format!("{}: {text}: {why}", file.display())),
            }
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
    assert!(read > 300, "only {read} messages were read");
}

fn taken<As, To>(peer: &mut Peer<As, To, ()>, text: &str) -> Result<(), String>
where
    As: localixd_sdk::protocol::rpc::Side,
{
    peer.receive(text).try_for_each(|event| match event {
        Event::Request(_) | Event::Notification(_) => Ok(()),
        Event::Send(answer) => Err(answer),
        Event::Issue(issue) => Err(format!("{issue:?}")),
        Event::Answer(()) | Event::Cancelled(_) => Err("no request".to_owned()),
    })
}
