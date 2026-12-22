//! The MCP bridge's calls (`bridge.rs` has its state): a request a harness posted to a client's
//! server becomes an ACP `mcp/message` request to the connection that serves it, and the client's
//! answer the harness's response; a notification or a response is taken and not passed on. Only
//! that connection is asked, never every watcher. A call waits for it at most [`MCP_CALL_WITHIN_MS`]
//! (S6), through the core's one timer (E5), and is then withdrawn and answered with an error; a
//! server no connection serves is answered by the bridge itself (`bridge_rpc::closed`). A connection
//! serves a chat only while its device's grant reaches it ([`may_serve`], S1). A call to
//! the machine's browser (`browser.rs`) is relayed, bounded and timed by the same machinery; the
//! [`Relay`] says whose call it is.

use std::time::Duration;

use localixd_contracts::access::AskTarget;
use localixd_contracts::acp::{MessageMcpRequest, MessageMcpResponse};
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::{DeviceId, HarnessId};
use serde_json::{Value, json};

use super::bridge::{Chat, has_acp};
use super::bridge_rpc::{self, Kind, Message};
use super::narrowed::{may_serve, place};
use super::{Due, Sessions, Wait, Waiting};
use crate::io::{McpCall, McpCallId, McpReply};
use crate::machine::{self, Caller, Reply};
use crate::{ConnId, Level, Log, World};

/// How long a call waits for the client that serves its server.
pub const MCP_CALL_WITHIN_MS: u64 = 120_000;
/// The most calls waiting for clients at once; one more is answered with an error.
pub const MOST_MCP_CALLS: usize = 256;

/// Whose call a question relayed to a client is: what its answer and its deadline go back to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Relay {
    /// A harness's request posted to the bridge, by the shell's number for it.
    Harness(McpCallId),
    /// A client's `_ai.localix/browser/call`.
    Browser(Caller),
}

/// A harness's call relayed to a client, waiting for its answer.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct InFlight {
    /// The harness's JSON-RPC id, for its response.
    id: Value,
    kind: Kind,
    chat: Chat,
    name: String,
    conn: ConnId,
    ask: AskId,
}

impl Sessions {
    /// The servers a `session/new` (`from`) names, as its harness is given them: when one is
    /// `acp`, the chat is drawn and `from`'s connection serves them from now.
    pub(super) fn bridged_new(
        &mut self,
        world: &mut World,
        from: Caller,
        (cwd, harness): (&str, &HarnessId),
        mcp: &Value,
    ) -> Value {
        if !has_acp(mcp) {
            return mcp.clone();
        }
        let made_at = place(world, cwd, harness);
        let chat = self.bridge.new_chat(from, world.random(), made_at);
        let place = place_of(world, from.conn);
        self.bridge.declare(&chat, from.conn, place, mcp);
        self.bridge.servers(world.mcp_bridge(), &chat, mcp)
    }

    /// Where a chat is now: its session, or the one being made.
    fn chat_place(&self, world: &World, chat: &Chat) -> Option<AskTarget> {
        match chat {
            Chat::Session(id) => {
                let live = self.live.get(id)?;
                Some(place(world, &live.cwd, &live.harness))
            }
            Chat::New(drawn) => self.bridge.made_at(*drawn).cloned(),
        }
    }

    /// `conn`'s grant was replaced: each call it was asked for a chat it may serve no more is taken
    /// back from it, and answered as for a server no client serves.
    pub(super) fn mcp_regranted(&mut self, world: &mut World, conn: ConnId) {
        let unserved: Vec<McpCallId> = (self.bridge.calls.iter())
            .filter(|(_, flight)| {
                let at = (flight.conn == conn).then(|| self.chat_place(world, &flight.chat));
                at.is_some_and(|at| !at.is_some_and(|at| may_serve(world, conn, &at)))
            })
            .map(|(call, _)| *call)
            .collect();
        for call in unserved {
            let Some(flight) = self.bridge.calls.remove(&call) else {
                continue;
            };
            world.withdraw(conn, flight.ask);
            world.disarm(&machine::Due::Sessions(Due::Mcp(Relay::Harness(call))));
            let last = self
                .bridge
                .remembered(&flight.chat, &flight.name, flight.kind);
            let response = bridge_rpc::closed(&flight.id, &flight.name, flight.kind, last);
            world.mcp_reply(call, McpReply::Answer(response));
        }
    }

    /// A message a harness posted to the bridge.
    pub(crate) fn mcp(&mut self, world: &mut World, call: McpCall) {
        let McpCall {
            id,
            chat,
            server,
            message,
        } = call;
        let Some(chat) = self.bridge.route(&chat, &server) else {
            return world.mcp_reply(id, McpReply::Unknown);
        };
        let (rpc, method, kind, params) = match Message::read(message) {
            Message::Request {
                id: rpc,
                method,
                kind,
                params,
            } => (rpc, method, kind, params),
            Message::Taken => return world.mcp_reply(id, McpReply::Accepted),
            Message::Refused(response) => return world.mcp_reply(id, McpReply::Answer(response)),
            Message::Invalid(response) => return world.mcp_reply(id, McpReply::Invalid(response)),
        };
        let holder = self.chat_place(world, &chat).and_then(|at| {
            let serves = |conn| may_serve(world, conn, &at);
            self.bridge.holder(&chat, &server, serves)
        });
        let Some(holder) = holder else {
            let last = self.bridge.remembered(&chat, &server, kind);
            let response = bridge_rpc::closed(&rpc, &server, kind, last);
            return world.mcp_reply(id, McpReply::Answer(response));
        };
        if self.bridge.waiting() >= MOST_MCP_CALLS {
            let response = bridge_rpc::failed(&rpc, "too many MCP calls wait for their clients");
            return world.mcp_reply(id, McpReply::Answer(response));
        }
        // The server's id names the chat to the client (ids are not reused on one connection);
        // no `sessionId`, which the clients' SDK's shape of this request does not have.
        let request =
            MessageMcpRequest::new(holder.server, format!("localixd-{}", id.get()), method)
                .params(params);
        let Ok(asked) = world.serialized(&request) else {
            let response = bridge_rpc::failed(&rpc, "the call could not be relayed");
            return world.mcp_reply(id, McpReply::Answer(response));
        };
        let ask = relay(world, holder.conn, asked, Relay::Harness(id));
        let flight = InFlight {
            id: rpc,
            kind,
            chat,
            name: server,
            conn: holder.conn,
            ask,
        };
        self.bridge.calls.insert(id, flight);
    }

    /// The client's answer to a call relayed to it, to whoever made the call.
    pub(super) fn mcp_answered(&mut self, world: &mut World, relay: Relay, reply: Reply) {
        match relay {
            Relay::Harness(call) => self.harness_answered(world, call, reply),
            Relay::Browser(from) => self.browser_answered(world, from, reply),
        }
    }

    /// A call's client did not answer in time: the call is withdrawn from it and fails.
    pub(super) fn mcp_due(&mut self, world: &mut World, relay: Relay) {
        match relay {
            Relay::Harness(call) => self.harness_due(world, call),
            Relay::Browser(from) => self.browser_due(world, from),
        }
    }

    /// The client's answer to a harness's call relayed to it: the harness's response.
    fn harness_answered(&mut self, world: &mut World, call: McpCallId, reply: Reply) {
        let Some(flight) = self.bridge.calls.remove(&call) else {
            return;
        };
        world.disarm(&machine::Due::Sessions(Due::Mcp(Relay::Harness(call))));
        let response = match reply {
            Reply::Rpc(Ok(answer)) => match serde_json::from_value::<MessageMcpResponse>(answer) {
                Ok(MessageMcpResponse::Result { result, .. }) => {
                    let server = (&flight.chat, flight.name.as_str());
                    self.bridge.remember(server, flight.kind, &result);
                    bridge_rpc::result(&flight.id, result)
                }
                Ok(MessageMcpResponse::Error { error, .. }) => {
                    json!({ "jsonrpc": "2.0", "id": flight.id, "error": error })
                }
                Ok(_) | Err(_) => {
                    bridge_rpc::failed(&flight.id, "the client's answer is no MCP response")
                }
            },
            // The client went while it was asked: answered as for a server no client serves.
            Reply::Rpc(Err(_)) if world.peers().get(flight.conn).is_none() => {
                let last = self
                    .bridge
                    .remembered(&flight.chat, &flight.name, flight.kind);
                bridge_rpc::closed(&flight.id, &flight.name, flight.kind, last)
            }
            Reply::Rpc(Err(error)) => {
                bridge_rpc::error(&flight.id, i64::from(i32::from(error.code)), &error.message)
            }
            Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                bridge_rpc::failed(&flight.id, "the client's answer is no MCP response")
            }
        };
        world.mcp_reply(call, McpReply::Answer(response));
    }

    /// A harness's call whose client did not answer in time: withdrawn from it and answered with
    /// an error.
    fn harness_due(&mut self, world: &mut World, call: McpCallId) {
        let Some(flight) = self.bridge.calls.remove(&call) else {
            return;
        };
        world.withdraw(flight.conn, flight.ask);
        world.log(Log::new(Level::Warn, "mcp.call_unanswered").with("server", &flight.name));
        let message = format!(
            "the client did not answer within {} s",
            MCP_CALL_WITHIN_MS / 1000
        );
        let response = bridge_rpc::failed(&flight.id, &message);
        world.mcp_reply(call, McpReply::Answer(response));
    }
}

/// Where a connection that serves a server is, by its device.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Place {
    /// The machine's own client (`DeviceId::local`), whose window may serve every chat's.
    Desktop,
    /// Another device on this machine, the browser's: narrower than the desktop, so it serves
    /// what its own chats declare and no other chat's window (S1).
    Here,
    /// A device elsewhere.
    Away,
}

impl Place {
    /// Whether it is on this machine: a chat is served by such a client before one elsewhere.
    pub(super) const fn on_machine(self) -> bool {
        matches!(self, Self::Desktop | Self::Here)
    }
}

/// Where `conn`'s device is.
pub(super) fn place_of(world: &World, conn: ConnId) -> Place {
    match world.peers().get(conn).map(|peer| &peer.grant().device) {
        Some(device) if *device == DeviceId::local() => Place::Desktop,
        Some(device) if device.is_here() => Place::Here,
        Some(_) | None => Place::Away,
    }
}

/// Asks `conn` the `mcp/message` `asked` for `relay`, with the call's one deadline (E5, S6).
pub(super) fn relay(world: &mut World, conn: ConnId, asked: Value, relay: Relay) -> AskId {
    let waiting = machine::Waiting::Sessions(Waiting(Wait::Mcp { call: relay }));
    let ask = world.ask_client(conn, "mcp/message", asked, waiting);
    let due = world.now().after(Duration::from_millis(MCP_CALL_WITHIN_MS));
    world.arm(due, machine::Due::Sessions(Due::Mcp(relay)));
    ask
}
