//! What a connection writes, when whoever asked did not wait for it to be written.
#![allow(
    clippy::unwrap_used,
    clippy::indexing_slicing,
    reason = "messages made for a test: a broken one fails it"
)]

use std::pin::pin;
use std::task::{Context, Poll, Waker};

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader};

use super::Connection;
use crate::protocol::agent;
use crate::protocol::types::{
    ClientCapabilities, ContentBlock, Implementation, PromptRequest, TextContent,
};

fn prompt(text: &str) -> PromptRequest {
    let says = ContentBlock::Text(TextContent::new(text.to_owned()));
    PromptRequest::new("a".to_owned(), vec![says])
}

#[tokio::test]
async fn a_request_let_go_half_written_is_written_whole_before_the_next() {
    let (ours, theirs) = tokio::io::duplex(1024);
    let (reader, writer) = tokio::io::split(ours);
    let (theirs, mut answers) = tokio::io::split(theirs);
    let mut lines = BufReader::new(theirs).lines();
    let mut next = async || {
        let line = lines.next_line().await.unwrap().unwrap();
        serde_json::from_str::<Value>(&line).unwrap()
    };
    let us = Implementation::new("t".to_owned(), "0".to_owned());
    let greeting = Connection::over(reader, writer, us, ClientCapabilities::new());
    let greeted = async {
        let hello = next().await;
        let result = json!({"protocolVersion": 2, "info": {"name": "d", "version": "0"},
            "capabilities": {}});
        let answer = json!({"jsonrpc": "2.0", "id": hello["id"], "result": result});
        let answer = format!("{answer}\n");
        answers.write_all(answer.as_bytes()).await.unwrap();
    };
    let (connection, ()) = tokio::join!(greeting, greeted);
    let mut connection = connection.unwrap();

    let long = "x".repeat(4000);
    {
        let long = prompt(&long);
        let asked = pin!(connection.request::<agent::SessionPrompt>(&long));
        let mut cx = Context::from_waker(Waker::noop());
        assert!(matches!(asked.poll(&mut cx), Poll::Pending));
    }
    let short = prompt("short");
    let asked = connection.request::<agent::SessionPrompt>(&short);
    let read = async { (next().await, next().await) };
    let (first, second) = tokio::select! {
        read = read => read,
        _ = asked => unreachable!("nobody answers it"),
    };
    assert_eq!(first["params"]["prompt"][0]["text"], long.as_str());
    assert_eq!(second["params"]["prompt"][0]["text"], "short");
}
