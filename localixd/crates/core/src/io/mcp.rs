//! The MCP bridge's I/O: one HTTP message a harness posted to the loopback MCP server the daemon
//! gave it in place of a client's `acp` server ([`McpCall`], `Input::Mcp`), and what the shell
//! answers it with ([`McpReply`], `Effect::Mcp`). The shell owns the listener and its sockets; it
//! checks the run's secret and the request's shape and hands the core the rest of the path, read
//! but not trusted: the core decides whether it names a chat and a server it gave a harness.

use serde_json::Value;

/// The shell's number for one posted message, unique within a run.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct McpCallId(u64);

impl McpCallId {
    /// The shell's own number for a posted message.
    #[must_use]
    pub const fn new(id: u64) -> Self {
        Self(id)
    }

    /// The number.
    #[must_use]
    pub const fn get(self) -> u64 {
        self.0
    }
}

/// One JSON-RPC message a harness posted to `/mcp/<secret>/<chat>/<server>`.
#[derive(Debug, Clone, PartialEq)]
pub struct McpCall {
    /// The shell's number for it, which its answer carries.
    pub id: McpCallId,
    /// The chat its address names, percent-decoded.
    pub chat: String,
    /// The MCP server's name its address names, percent-decoded.
    pub server: String,
    /// The message, parsed as JSON.
    pub message: Value,
}

/// How the shell answers a posted message.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum McpReply {
    /// `200`, `application/json`: the JSON-RPC response to the harness's request.
    Answer(Value),
    /// `202`, no body: a notification or a response, taken.
    Accepted,
    /// `404`: the address names no chat and server the daemon gave a harness.
    Unknown,
    /// `400`, `application/json`: not one JSON-RPC message (a batch, a scalar), with the
    /// JSON-RPC error that says so.
    Invalid(Value),
}
