//! The MCP bridge's listener: one loopback HTTP port per run, where a harness reaches the MCP
//! servers a client serves itself (`acp`). The core decides everything about a message
//! (`localixd_core::sessions`' bridge); this edge only reads one bounded POST, checks it is meant
//! for this daemon, hands it to the core as `Input::Mcp` and writes back the reply that comes as
//! `Effect::Mcp`. Its address carries a secret drawn from the system at start, so no other program
//! on the machine can post to a chat it was not given; a request naming a browser's page (an
//! `Origin`) or a host that is not this machine's loopback is refused (DNS rebinding).
//!
//! HTTP as MCP's streamable transport needs it, and no more: POST of one JSON-RPC message, a
//! request answered `200` with JSON, a notification or a response `202`; no streams (GET) and no
//! sessions (DELETE), both `405`.

mod keeper;
mod request;

use std::fmt::Write as _;
use std::sync::Arc;
use std::time::Duration;

use localixd_core::{Input, Level, Log, McpCall, McpCallId, McpReply};
use localixd_transport::{Body, Response, Tcp, read_request};
use tokio::net::TcpStream;
use tokio::sync::{Semaphore, mpsc, oneshot};
use tokio::task::JoinSet;

use crate::adapters::Mailbox;
use crate::log::Logger;
use crate::shell::Mail;
use keeper::Keep;
pub(crate) use keeper::McpLink;
use request::{Refusal, Target};

/// The most one posted message may hold (S6): far past a tool's call or a page's snapshot, and
/// far below a client's 32 MiB.
const MOST_BODY_BYTES: usize = 4 << 20;
/// The most connections served at once: the next one waits to be accepted (S6).
const MOST_CONNECTIONS: usize = 64;
/// How long a connection may take to send its head and body, or receive its response.
const READ_WITHIN: Duration = Duration::from_secs(10);
/// Short pause after an accept error (for example `EMFILE`) to avoid a tight CPU spin (S6).
const ACCEPT_PAUSE: Duration = Duration::from_millis(50);
/// How long a connection waits for the core's reply: past the core's own deadline for the
/// client's answer, so the core's error is what a harness reads; this one only stands in when
/// the daemon is ending.
const REPLY_WITHIN: Duration =
    Duration::from_millis(localixd_core::sessions::MCP_CALL_WITHIN_MS + 5_000);

/// Starts the bridge on a free loopback port, its tasks in `tasks`: its link for the core's
/// replies and the base of its addresses (`http://127.0.0.1:<port>/mcp/<secret>`). None when no
/// port or no randomness could be had, said in the log: the daemon then offers no `acp` servers.
pub(crate) async fn start(
    tasks: &mut JoinSet<()>,
    mailbox: Mailbox,
    log: Logger,
) -> Option<(McpLink, String)> {
    let mut drawn = [0_u8; 32];
    if let Err(error) = localixd_e2e::random(&mut drawn) {
        log.write(&Log::new(Level::Warn, "mcp.bridge_unbound").with("error", error));
        return None;
    }
    let secret = drawn
        .iter()
        .fold(String::with_capacity(64), |mut secret, byte| {
            let _written = write!(secret, "{byte:02x}");
            secret
        });
    let bound = Tcp::bind("127.0.0.1", 0).await;
    let (tcp, port) = match bound.map(|tcp| (tcp.port(), tcp)) {
        Ok((Ok(port), tcp)) => (tcp, port),
        Ok((Err(error), _)) => {
            log.write(&Log::new(Level::Warn, "mcp.bridge_unbound").with("error", error));
            return None;
        }
        Err(error) => {
            log.write(&Log::new(Level::Warn, "mcp.bridge_unbound").with("error", error));
            return None;
        }
    };
    log.write(&Log::new(Level::Info, "mcp.bridge_listening").with("port", port));
    let (link, keeping) = keeper::start(tasks);
    let target = Arc::new(Target::new(secret.clone()));
    tasks.spawn(accept(
        tcp,
        Serving {
            mailbox,
            keeping,
            target,
            log,
        },
    ));
    Some((link, format!("http://127.0.0.1:{port}/mcp/{secret}")))
}

/// What every connection is served with.
#[derive(Clone)]
struct Serving {
    mailbox: Mailbox,
    keeping: mpsc::Sender<Keep>,
    target: Arc<Target>,
    log: Logger,
}

/// Accepts connections for as long as the daemon runs, each numbered as the call it carries.
async fn accept(tcp: Tcp, serving: Serving) {
    let room = Arc::new(Semaphore::new(MOST_CONNECTIONS));
    let mut next = 0_u64;
    loop {
        let Ok(permit) = Arc::clone(&room).acquire_owned().await else {
            return;
        };
        match tcp.accept().await {
            Ok((stream, _)) => {
                next = next.wrapping_add(1);
                let (call, serving) = (McpCallId::new(next), serving.clone());
                tokio::spawn(async move {
                    serve_one(stream, call, serving).await;
                    drop(permit);
                });
            }
            Err(error) => {
                drop(permit);
                let said = Log::new(Level::Warn, "mcp.accept_failed").with("error", error);
                serving.log.write(&said);
                tokio::time::sleep(ACCEPT_PAUSE).await;
            }
        }
    }
}

/// One connection: its message read, checked and carried to the core, and the reply written.
async fn serve_one(stream: TcpStream, id: McpCallId, serving: Serving) {
    let read = tokio::time::timeout(READ_WITHIN, async {
        let mut request = read_request(stream).await.ok()?;
        let message = match serving.target.check(request.head()) {
            Err(refusal) => Err(refusal),
            Ok(address) => match request.body(MOST_BODY_BYTES).await.ok()? {
                Body::Read(bytes) => serde_json::from_slice(&bytes)
                    .map(|message| (address, message))
                    .map_err(|_not_json| Refusal::NotJson),
                Body::NoLength => Err(Refusal::NoLength),
                Body::TooLarge => Err(Refusal::TooLarge),
            },
        };
        Some((request, message))
    });
    // A connection that sends no request in time, or closes, is dropped unanswered.
    let Ok(Some((request, message))) = read.await else {
        return;
    };
    let response = match message {
        Ok(((chat, server), message)) => {
            let call = McpCall {
                id,
                chat,
                server,
                message,
            };
            carried(&serving, call).await
        }
        Err(refusal) => refusal.response(),
    };
    drop(tokio::time::timeout(READ_WITHIN, request.respond(&response)).await);
}

/// The core's reply to `call`, as the harness reads it.
async fn carried(serving: &Serving, call: McpCall) -> Response {
    let id = call.id;
    let (told, reply) = oneshot::channel();
    // The wait is kept before the core hears of the call, so its reply always finds it.
    if serving.keeping.send(Keep::Wait(id, told)).await.is_err() {
        return Response::text(503, "localixd is ending");
    }
    if serving
        .mailbox
        .send(Mail::Input(Input::Mcp(call)))
        .await
        .is_err()
    {
        drop(serving.keeping.send(Keep::Drop(id)).await);
        return Response::text(503, "localixd is ending");
    }
    match tokio::time::timeout(REPLY_WITHIN, reply).await {
        Ok(Ok(McpReply::Answer(response))) => Response::json(200, response.to_string()),
        Ok(Ok(McpReply::Accepted)) => Response::empty(202),
        Ok(Ok(McpReply::Unknown)) => Refusal::Unknown.response(),
        Ok(Ok(McpReply::Invalid(response))) => Response::json(400, response.to_string()),
        Ok(Err(_)) => Response::text(503, "localixd is ending"),
        Err(_) => {
            drop(serving.keeping.send(Keep::Drop(id)).await);
            Response::text(504, "no reply in time")
        }
    }
}

#[cfg(test)]
mod tests;
