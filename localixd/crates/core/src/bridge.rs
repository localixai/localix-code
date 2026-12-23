//! The MCP bridge: a client's own MCP servers (`acp`, ACP's MCP over ACP) reached by a
//! harness that speaks only `http` ones. Each `acp` server a client names is given to the harness
//! as an `http` server of the daemon's loopback bridge, `<base>/<chat>/<name>`, where `base` is
//! `http://127.0.0.1:<port>/mcp/<secret>` (the shell's, `World::mcp_bridge`). The address names
//! the chat and the server's name, never the client's `serverId`: a harness keeps the servers it
//! was first given while it holds a session open (`sessions/replay.rs`), and a client that comes back
//! declares its server under a new id, so the address outlives every connection, for the run.
//!
//! The chat is the daemon's session id. A session `session/new` is making has none yet (the store
//! names it once the harness answered, `sessions/made.rs`), so its address names a number the bridge drew,
//! `new-<16 hex>`, kept with the session's id once the store gives it ([`Bridge::made`]).
//!
//! Who serves a server is the client connection that last declared it, by its name, in a
//! `session/new` or `session/resume` of that chat, with the `serverId` it said: replaced by the
//! next declaration (another connection's, or the same one's again) and forgotten when that
//! connection closes. Declaring is serving: a resume that names no `acp` server is a read (a
//! client taking the chat's transcript) and changes no holder, and when its harness opens the
//! session for it, the harness is given the chat's servers as they were last given
//! ([`Bridge::servers`]), so a read never takes a chat's tools from it or from the client that
//! serves them. Every map is bounded by a count (S6), oldest first, never by a timer (E5).
//!
//! A harness is sent the bridge's `http` servers only when its `initialize` advertised `http` MCP
//! servers (`harnesses/bridged.rs`): ACP gives an agent an `http` server only then, and an agent that
//! takes `stdio` ones alone refuses the whole `session/new` that names another. Its capabilities
//! are known only once it answered, after a request that starts it was made, so the servers are
//! cut as each request goes to it (`harnesses/start.rs`), never when the request is made.
//!
//! A `window` the desktop declares (the device `local`) also serves the chats no client on this
//! machine holds one for; one any other device declares, the browser's on this machine too,
//! serves the chats it was declared in alone (S1).
//!
//! The machine's browser is served the same way with no chat (`browser.rs`): the last connection
//! that said `_ai.localix/browser/serve` serves it under its `serverId`, until it closes.
//!
//! It is below the sessions, which own it and say where a chat is; it knows none of them.

mod browser;
mod calls;
mod closed;
mod rpc;

use std::collections::BTreeMap;
use std::fmt::Write as _;

use localixd_contracts::access::AskTarget;
use localixd_contracts::acp::{McpServer, McpServerAcp, McpServerAcpId, McpServerHttp};
use localixd_contracts::frame::AskId;
use localixd_contracts::ids::SessionId;
use localixd_contracts::meta::MetaKey;
use serde_json::Value;

use crate::ConnId;
use crate::io::McpCallId;
use crate::lru::Lru;
use crate::machine::Caller;
use calls::{InFlight, Place};
use rpc::Kind;

pub use calls::{MCP_CALL_WITHIN_MS, MOST_MCP_CALLS, Relay};

/// The most addresses kept, chats being made and servers' holders: past it the oldest go, and a
/// harness that still calls one is answered `404`.
const MOST_ADDRESSES: usize = 4096;
/// The most `initialize` and `tools/list` answers kept for a closed client to stand in for.
const MOST_REMEMBERED: usize = 64;
/// The largest answer kept so (its JSON's bytes): a larger one is relayed, not kept.
const REMEMBERED_BYTES: usize = 1 << 20;

/// A chat as a bridge address names it.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Chat {
    /// A session with the daemon's id.
    Session(SessionId),
    /// A session `session/new` is making, by the number the bridge drew for it.
    New(u64),
}

/// The one server served to every chat with no `ai.localix/everyChat` on it: what clients older
/// than the key (0.16.0 and before) declare. It goes with them.
const EVERY_CHATS_BEFORE_THE_KEY: &str = "window";

/// What an address of a session being made starts with; a session id (a UUID) never does.
const NEW: &str = "new-";

impl Chat {
    /// The chat an address's segment names: `new-` and 16 hex digits, else a session id.
    fn parse(segment: &str) -> Option<Self> {
        if let Some(hex) = segment.strip_prefix(NEW) {
            let drawn = u64::from_str_radix(hex, 16).ok();
            return drawn.filter(|_| hex.len() == 16).map(Self::New);
        }
        (!segment.is_empty()).then(|| Self::Session(SessionId::new(segment.to_owned())))
    }

    /// Its segment in an address.
    fn segment(&self) -> String {
        match self {
            Self::Session(id) => id.as_str().to_owned(),
            Self::New(drawn) => format!("{NEW}{drawn:016x}"),
        }
    }
}

/// A session `session/new` is making: where, and its id once the store named it.
#[derive(Debug)]
struct Making {
    place: AskTarget,
    id: Option<SessionId>,
}

/// A client connection that serves a server, its id for it there, and whether it is local.
#[derive(Debug, Clone, PartialEq, Eq)]
struct Holder {
    conn: ConnId,
    server: McpServerAcpId,
    /// Whether the declaring connection is a local peer on this machine (`device.is_here()`).
    local: bool,
}

/// A chat's server: the key of every map below.
type Server = (Chat, String);

/// The bridge's state, kept by the sessions.
#[derive(Debug, Default)]
pub(crate) struct Bridge {
    /// Every address given to a harness.
    given: Lru<Server, ()>,
    /// The chats `session/new` is making, by their number.
    making: Lru<u64, Making>,
    /// The `session/new` requests whose session is not made yet, with their chat's number.
    asked: Lru<Caller, u64>,
    /// Who serves each server now, oldest first, one entry a connection: local holders take
    /// precedence over remote ones, and closing a holder falls back to the previous live one.
    holders: Lru<Server, Vec<Holder>>,
    /// What the client that last declared each server calls itself (`Peer::called`), kept once it
    /// closed: whom the agent is told to open.
    served_by: Lru<Server, String>,
    /// The servers the machine's own clients serve to every chat (`ai.localix/everyChat`), by
    /// connection and name, oldest first; never the browser's narrower device (S1). Each serves a
    /// chat started from another device under the id `<name>/<chat>`.
    everywhere: Vec<(ConnId, String)>,
    /// The `acp` servers each chat was last given, for a read that names none.
    tools: Lru<Chat, Vec<Value>>,
    /// The last `initialize` and `tools/list` results relayed for each server.
    remembered: Lru<(Server, Kind), Value>,
    /// The calls relayed to clients, waiting for their answers (`calls.rs`).
    calls: BTreeMap<McpCallId, InFlight>,
    /// Who said they serve the machine's browser, oldest first, one entry a connection: the last
    /// serves now, and the one before it once it leaves (`browser.rs`).
    browser: Vec<Holder>,
    /// The browser calls relayed to it, by their callers: the connection asked and its question.
    browser_calls: BTreeMap<Caller, (ConnId, AskId)>,
    /// The browser calls relayed so far: each one's request id is fresh.
    browser_relayed: u64,
}

impl Bridge {
    /// The servers a harness is given for `chat`: each `acp` one as the bridge's `http` server
    /// under `base`, every other as it came; with no bridge, the `acp` ones are left out (no
    /// client was offered them); a harness that takes no `http` ones is sent none of them
    /// (`harnesses/bridged.rs`). Each address given is kept, so its messages are taken. A list that
    /// names no `acp` server (a read) is given the chat's own as they were last given.
    pub(crate) fn servers(&mut self, base: Option<&str>, chat: &Chat, mcp: &Value) -> Value {
        let Some(asked) = mcp.as_array() else {
            return mcp.clone();
        };
        let entries = self.with_chat_tools(chat, asked);
        let mut given = Vec::with_capacity(entries.len());
        for entry in &entries {
            let Some(acp) = acp_of(entry) else {
                given.push(entry.clone());
                continue;
            };
            let Some(base) = base else { continue };
            let url = format!("{base}/{}/{}", encoded(&chat.segment()), encoded(&acp.name));
            let http = McpServer::Http(McpServerHttp::new(acp.name.clone(), url));
            if let Ok(mut http) = serde_json::to_value(http) {
                // Said even when empty, as every harness's schema asks of an `http` server.
                if let Some(fields) = http.as_object_mut() {
                    fields
                        .entry("headers")
                        .or_insert_with(|| Value::Array(Vec::new()));
                }
                given.push(http);
            }
            self.given.put((chat.clone(), acp.name), ());
        }
        self.given.bound(MOST_ADDRESSES);
        Value::Array(given)
    }

    /// `asked` when it names an `acp` server, kept as the chat's own from now; else `asked` and
    /// the chat's own as they were last given.
    fn with_chat_tools(&mut self, chat: &Chat, asked: &[Value]) -> Vec<Value> {
        let own: Vec<Value> = asked
            .iter()
            .filter(|entry| acp_of(entry).is_some())
            .cloned()
            .collect();
        if own.is_empty() {
            let kept = self.tools.get(chat).cloned().unwrap_or_default();
            return asked.iter().cloned().chain(kept).collect();
        }
        self.tools.put(chat.clone(), own);
        self.tools.bound(MOST_ADDRESSES);
        asked.to_vec()
    }

    /// A `session/new` (`from`) names `acp` servers: its chat, by the number `drawn`, until the
    /// store names its session ([`Bridge::made`]), made at `place`.
    fn new_chat(&mut self, from: Caller, drawn: u64, place: AskTarget) -> Chat {
        self.making.put(drawn, Making { place, id: None });
        self.making.bound(MOST_ADDRESSES);
        self.asked.put(from, drawn);
        self.asked.bound(MOST_ADDRESSES);
        Chat::New(drawn)
    }

    /// The store named the session `from` made: its chat is that session from now, and what was
    /// declared and kept for it while it was being made moves with it.
    pub(crate) fn made(&mut self, from: Caller, id: &SessionId) {
        let Some(drawn) = self.asked.remove(&from) else {
            return;
        };
        if let Some(made) = self.making.get_mut(&drawn) {
            made.id = Some(id.clone());
        }
        let (was, now) = (Chat::New(drawn), Chat::Session(id.clone()));
        moved(&mut self.holders, &was, &now);
        moved(&mut self.served_by, &was, &now);
        if let Some(own) = self.tools.remove(&was) {
            self.tools.put(now.clone(), own);
        }
        let kept: Vec<(Server, Kind)> = self
            .remembered
            .keys()
            .filter(|((chat, _), _)| *chat == was)
            .cloned()
            .collect();
        for ((chat, name), kind) in kept {
            if let Some(result) = self.remembered.remove(&((chat, name.clone()), kind)) {
                self.remembered.put(((now.clone(), name), kind), result);
            }
        }
    }

    /// `conn` serves each `acp` server of `mcp` in `chat` from now, from where it is.
    fn declare(&mut self, chat: &Chat, conn: ConnId, place: Place, mcp: &Value) {
        for acp in mcp.as_array().into_iter().flatten().filter_map(acp_of) {
            if place == Place::Desktop && every_chats(&acp) {
                let host = (conn, acp.name.clone());
                self.everywhere.retain(|each| *each != host);
                self.everywhere.push(host);
            }
            let key = (chat.clone(), acp.name);
            let holder = Holder {
                conn,
                server: acp.server_id,
                local: place.on_machine(),
            };
            if let Some(stack) = self.holders.get_mut(&key) {
                stack.retain(|entry| entry.conn != conn);
                stack.push(holder);
                self.holders.touch(&key);
            } else {
                self.holders.put(key, vec![holder]);
            }
        }
        self.holders.bound(MOST_ADDRESSES);
    }

    /// How many calls wait for clients, a harness's and a browser call alike (S6).
    fn waiting(&self) -> usize {
        self.calls.len().saturating_add(self.browser_calls.len())
    }

    /// `conn` closed: it serves nothing, and a `session/new` of its own makes no chat any more.
    pub(crate) fn closed(&mut self, conn: ConnId) {
        self.browser.retain(|holder| holder.conn != conn);
        self.everywhere.retain(|(host, _)| *host != conn);
        let keys: Vec<Server> = self.holders.keys().cloned().collect();
        for server in keys {
            let empty = if let Some(stack) = self.holders.get_mut(&server) {
                stack.retain(|holder| holder.conn != conn);
                stack.is_empty()
            } else {
                false
            };
            if empty {
                self.holders.remove(&server);
            }
        }
        let asked: Vec<Caller> = self
            .asked
            .keys()
            .filter(|from| from.conn == conn)
            .copied()
            .collect();
        for from in asked {
            self.asked.remove(&from);
        }
    }

    /// The chat a message to the address `<segment>/<name>` is for, when that address was given:
    /// a session being made is that session once the store named it.
    fn route(&self, segment: &str, name: &str) -> Option<Chat> {
        let chat = Chat::parse(segment)?;
        if !self.given.contains(&(chat.clone(), name.to_owned())) {
            return None;
        }
        match chat {
            Chat::New(drawn) => match &self.making.get(&drawn)?.id {
                Some(id) => Some(Chat::Session(id.clone())),
                None => Some(chat),
            },
            Chat::Session(_) => Some(chat),
        }
    }

    /// Where the session `session/new` is making by the number `drawn` is to be.
    fn made_at(&self, drawn: u64) -> Option<&AskTarget> {
        self.making.get(&drawn).map(|making| &making.place)
    }

    /// Who serves `name` in `chat` now among connections where `live` holds: prefers the latest
    /// live local holder in the stack, then the machine's own client that serves it to every
    /// chat (under `<name>/<chat>`), and finally falls back to the latest live remote holder in the stack.
    fn holder(&self, chat: &Chat, name: &str, live: impl Fn(ConnId) -> bool) -> Option<Holder> {
        let stack = self.holders.get(&(chat.clone(), name.to_owned()));
        if let Some(local) = stack.and_then(|holders| {
            holders
                .iter()
                .rev()
                .find(|holder| holder.local && live(holder.conn))
        }) {
            return Some(local.clone());
        }
        let mut everywhere = self.everywhere.iter().rev();
        if let Some(&(conn, _)) = everywhere.find(|(conn, each)| each == name && live(*conn)) {
            return Some(Holder {
                conn,
                server: McpServerAcpId::new(format!("{name}/{}", chat.segment())),
                local: true,
            });
        }
        stack
            .and_then(|holders| holders.iter().rev().find(|holder| live(holder.conn)))
            .cloned()
    }

    /// Keeps a result relayed for `name` in `chat`, when it is one a closed client stands in for
    /// and small enough.
    fn remember(&mut self, server: (&Chat, &str), kind: Kind, result: &Value) {
        if !kind.remembered() {
            return;
        }
        let small = serde_json::to_vec(result).is_ok_and(|bytes| bytes.len() <= REMEMBERED_BYTES);
        let key = ((server.0.clone(), server.1.to_owned()), kind);
        if small {
            self.remembered.put(key, result.clone());
            self.remembered.bound(MOST_REMEMBERED);
        } else {
            self.remembered.remove(&key);
        }
    }

    /// The last result of `kind` relayed for `name` in `chat`.
    fn remembered(&self, chat: &Chat, name: &str, kind: Kind) -> Option<&Value> {
        self.remembered
            .get(&((chat.clone(), name.to_owned()), kind))
    }
}

/// What `servers` keeps for the chat `was` is the chat `now`'s from here on.
fn moved<V>(servers: &mut Lru<Server, V>, was: &Chat, now: &Chat) {
    let names: Vec<Server> = servers
        .keys()
        .filter(|(chat, _)| chat == was)
        .cloned()
        .collect();
    for server in names {
        if let Some(value) = servers.remove(&server) {
            servers.put((now.clone(), server.1), value);
        }
    }
}

/// Whether `mcp` names an `acp` server.
pub(crate) fn has_acp(mcp: &Value) -> bool {
    mcp.as_array()
        .into_iter()
        .flatten()
        .any(|entry| acp_of(entry).is_some())
}

/// The `acp` server an entry of `mcpServers` is, read as the schema's type (never by its text).
fn acp_of(entry: &Value) -> Option<McpServerAcp> {
    if let McpServer::Acp(acp) = serde_json::from_value::<McpServer>(entry.clone()).ok()? {
        return Some(acp);
    }
    None
}

/// Whether an `acp` server is one its client serves to every chat of the machine.
fn every_chats(acp: &McpServerAcp) -> bool {
    let said = acp.meta.as_ref();
    said.and_then(|meta| meta.get(MetaKey::EveryChat.as_str())) == Some(&Value::Bool(true))
        || acp.name == EVERY_CHATS_BEFORE_THE_KEY
}

/// A path segment with every byte but the unreserved ones (RFC 3986) percent-encoded.
fn encoded(segment: &str) -> String {
    let mut out = String::with_capacity(segment.len());
    for byte in segment.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'.' | b'_' | b'~') {
            out.push(char::from(byte));
        } else {
            let _written = write!(out, "%{byte:02X}");
        }
    }
    out
}

#[cfg(test)]
mod tests;
