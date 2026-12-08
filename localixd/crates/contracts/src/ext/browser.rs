//! The machine's browser: the MCP server Localix Code for Chrome serves (its tabs, pages and
//! clicks), offered to the person's other programs on this machine. The extension's connection
//! says it serves it (`_ai.localix/browser/serve`); a program of the person's calls it
//! (`_ai.localix/browser/call`), and the daemon relays each call to that connection as the ACP
//! `mcp/message` the per-chat bridge sends, so the extension answers both the same way.
//!
//! A call is one MCP request: its method and its params go as they came, and its result comes
//! back as the browser gave it; the daemon reads neither. With no browser served, a call is
//! refused with [`NO_BROWSER`].

use serde::{Deserialize, Serialize};

use crate::wire::{Meta, Open, Variant, present};

/// The code a browser call is refused with when no connection serves the browser; its `data` is
/// a [`BrowserRefusal`]. One of the daemon's own codes, beside `-32010` and `-32011`.
pub const NO_BROWSER: i32 = -32012;

/// What a call is told when no connection serves the browser.
pub const NO_BROWSER_MESSAGE: &str = "Localix Code for Chrome is not connected: Chrome is closed, \
                                      or the extension is not installed";

/// `_ai.localix/browser/serve`'s params: the connection serves the machine's browser.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct BrowserServeParams {
    /// The connection's own id of its MCP server, which every `mcp/message` relayed to it names.
    #[serde(rename = "serverId")]
    pub server_id: String,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/browser/call`'s params: one MCP request to the browser.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct BrowserCallParams {
    /// The MCP method (`tools/list`, `tools/call`, …), passed on as it came.
    pub method: String,
    /// Its params, an object passed on as it came; none when the method takes none.
    #[serde(default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub params: Option<Meta>,
    /// ACP's extension space.
    #[serde(rename = "_meta", default, deserialize_with = "present")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub meta: Option<Meta>,
}

/// `_ai.localix/browser/call`'s result: the MCP result the browser answered, as it came.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(transparent)]
pub struct BrowserCallResult(pub Meta);

/// Why a browser call was refused.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BrowserRefusalReason {
    /// No connection serves the browser: Chrome is closed, or the extension is not installed.
    NoBrowser,
}

impl Variant for BrowserRefusalReason {}

/// The `data` of a [`NO_BROWSER`] error.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(remote = "Self")]
pub struct BrowserRefusal {
    /// Why it was refused.
    pub reason: Open<BrowserRefusalReason>,
}

crate::wire::objects!(BrowserServeParams, BrowserCallParams, BrowserRefusal,);
