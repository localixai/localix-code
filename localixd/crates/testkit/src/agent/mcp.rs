//! The fake agent as an MCP client: the `http` servers each session was given, kept by session,
//! and the `mcp <name> <method>` script, which posts one JSON-RPC request to the server named and
//! says the response's status and body, so a test reads what a harness would get from it; and the
//! transports it takes, which it advertises and holds the servers it is given to.

use std::collections::HashMap;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt as _, AsyncWriteExt as _};
use tokio::net::TcpStream;

use super::error::RpcError;
use super::script::{Stop, say};
use super::turn::Turn;
use super::{Agent, Options, Quirk};

/// The most of a response the script reads.
const MOST_RESPONSE_BYTES: u64 = 1 << 20;

/// The MCP transports the fake takes, as `initialize` advertises them: `stdio` and `http`, or
/// `stdio` alone with [`Quirk::StdioMcp`].
pub(super) fn transports(options: &Options) -> &'static [&'static str] {
    if options.has(Quirk::StdioMcp) {
        &["stdio"]
    } else {
        &["stdio", "http"]
    }
}

/// Keeps the `http` servers `servers` names for the session `session`, by name.
pub(super) fn given(agent: &Agent, session: &str, servers: &Value) {
    let http: HashMap<String, String> = servers
        .as_array()
        .into_iter()
        .flatten()
        .filter(|server| server["type"] == "http")
        .filter_map(|server| {
            Some((
                server["name"].as_str()?.to_owned(),
                server["url"].as_str()?.to_owned(),
            ))
        })
        .collect();
    agent.mcp.borrow_mut().insert(session.to_owned(), http);
}

/// `mcp <name> <method>`: the server's answer said as `<status> <body>`.
pub(super) async fn mcp(turn: &Turn, rest: &[&str]) -> Result<Stop, RpcError> {
    let (Some(name), Some(method)) = (rest.first(), rest.get(1)) else {
        return say(turn, "usage: mcp <name> <method>")
            .await
            .map(|()| Stop::EndTurn);
    };
    let url = turn
        .agent
        .mcp
        .borrow()
        .get(&turn.id)
        .and_then(|servers| servers.get(*name))
        .cloned();
    let said = match url {
        None => format!("no MCP server {name}"),
        Some(url) => match post(&url, method).await {
            Ok((status, body)) => format!("{status} {body}"),
            Err(error) => format!("failed {error}"),
        },
    };
    say(turn, &said).await.map(|()| Stop::EndTurn)
}

/// Posts a request of `method` to `url` (`http://host:port/path`): the response's status and body.
async fn post(url: &str, method: &str) -> std::io::Result<(u16, String)> {
    let not_http = || std::io::Error::new(std::io::ErrorKind::InvalidInput, "not an http URL");
    let rest = url.strip_prefix("http://").ok_or_else(not_http)?;
    let (authority, path) = rest.split_once('/').ok_or_else(not_http)?;
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": {} }).to_string();
    let request = format!(
        "POST /{path} HTTP/1.1\r\nhost: {authority}\r\ncontent-type: application/json\r\n\
         accept: application/json, text/event-stream\r\ncontent-length: {}\r\n\r\n{body}",
        body.len()
    );
    let mut stream = TcpStream::connect(authority).await?;
    stream.write_all(request.as_bytes()).await?;
    let mut response = Vec::new();
    stream
        .take(MOST_RESPONSE_BYTES)
        .read_to_end(&mut response)
        .await?;
    let text = String::from_utf8_lossy(&response);
    let (head, body) = text.split_once("\r\n\r\n").unwrap_or((&text, ""));
    let status = head
        .split(' ')
        .nth(1)
        .and_then(|status| status.parse().ok())
        .unwrap_or(0);
    Ok((status, body.to_owned()))
}
