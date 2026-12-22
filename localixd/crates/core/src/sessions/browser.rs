//! The machine's browser: the MCP server Localix Code for Chrome serves, offered to the person's
//! other programs (`_ai.localix/browser/serve`, `_ai.localix/browser/call`). It is the bridge's
//! own state with no chat (`bridge.rs`): the last connection that said it serves the browser
//! does, under its `serverId`, until it closes; then the one that said so before it, if it is
//! still here (two Chrome profiles with the extension, one of them closed). A call goes to it as the very `mcp/message` a
//! harness's call does, through the same relay, bound and deadline (`bridge_calls.rs`), so the
//! extension answers both alike; its answer, an MCP result or error, is the caller's. Each call
//! names its caller's connection (`ai.localix/caller`), so the browser keeps each caller's tabs
//! apart.
//!
//! Which device may serve and which may call is the gate's (`Only` rows, S1): the core here
//! only relays. With nobody serving, a call is refused with `-32012`, never held (E5): a browser
//! that comes later serves the next call.

use localixd_contracts::acp::{Error, McpServerAcpId, MessageMcpRequest, MessageMcpResponse};
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::browser::{
    BrowserCallParams, BrowserRefusal, BrowserRefusalReason, BrowserServeParams, NO_BROWSER,
    NO_BROWSER_MESSAGE,
};
use localixd_contracts::meta::MetaKey;
use localixd_contracts::wire::Meta;
use serde_json::{Value, json};

use super::bridge::Holder;
use super::bridge_calls::{MCP_CALL_WITHIN_MS, MOST_MCP_CALLS, Relay, relay};
use super::{Due, Sessions};
use crate::machine::{self, Caller, Reply};
use crate::{ConnId, Level, Log, World};

impl Sessions {
    /// `from`'s connection serves the machine's browser from now, before any that said so earlier.
    pub(super) fn browser_serve(
        &mut self,
        world: &mut World,
        from: Caller,
        serve: BrowserServeParams,
    ) {
        let holder = Holder {
            conn: from.conn,
            server: McpServerAcpId::new(serve.server_id),
            local: super::bridge_calls::place_of(world, from.conn).on_machine(),
        };
        self.bridge
            .browser
            .retain(|before| before.conn != from.conn);
        let replaced = !self.bridge.browser.is_empty();
        self.bridge.browser.push(holder);
        world.log(Log::new(Level::Info, "browser.served").with("replaced", replaced));
        world.answer_with(from.conn, from.req, &Bare::default());
    }

    /// One MCP request to the browser, relayed to the connection that serves it.
    pub(super) fn browser_call(
        &mut self,
        world: &mut World,
        from: Caller,
        call: BrowserCallParams,
    ) {
        let holder = self
            .bridge
            .browser
            .iter()
            .rev()
            .find(|holder| world.peers().get(holder.conn).is_some())
            .cloned();
        let Some(holder) = holder else {
            return world.answer(from.conn, from.req, Err(no_browser()));
        };
        if self.bridge.waiting() >= MOST_MCP_CALLS {
            let error = failed("too many MCP calls wait for their clients");
            return world.answer(from.conn, from.req, Err(error));
        }
        self.bridge.browser_relayed = self.bridge.browser_relayed.saturating_add(1);
        let request_id = format!("localixd-browser-{}", self.bridge.browser_relayed);
        // The caller's connection, so the browser keeps each caller's tabs apart (D4: our key,
        // added by the daemon alone).
        let caller =
            Meta::from_iter([(MetaKey::Caller.as_str().to_owned(), from.conn.get().into())]);
        let request = MessageMcpRequest::new(holder.server, request_id, call.method)
            .params(call.params)
            .meta(caller);
        let Ok(asked) = world.serialized(&request) else {
            let error = failed("the call could not be relayed");
            return world.answer(from.conn, from.req, Err(error));
        };
        let ask = relay(world, holder.conn, asked, Relay::Browser(from));
        self.bridge.browser_calls.insert(from, (holder.conn, ask));
    }

    /// The browser's answer to a call relayed to it: the caller's result or error.
    pub(super) fn browser_answered(&mut self, world: &mut World, from: Caller, reply: Reply) {
        let Some((conn, _)) = self.bridge.browser_calls.remove(&from) else {
            return;
        };
        world.disarm(&machine::Due::Sessions(Due::Mcp(Relay::Browser(from))));
        let answer = match reply {
            Reply::Rpc(Ok(answer)) => match serde_json::from_value::<MessageMcpResponse>(answer) {
                Ok(MessageMcpResponse::Result {
                    result: result @ Value::Object(_),
                    ..
                }) => Ok(result),
                Ok(MessageMcpResponse::Error { error, .. }) => {
                    Err(Error::new(error.code, error.message))
                }
                Ok(_) | Err(_) => Err(failed("the browser's answer is no MCP response")),
            },
            // The browser went while it was asked: as for no browser at all.
            Reply::Rpc(Err(_)) if world.peers().get(conn).is_none() => Err(no_browser()),
            Reply::Rpc(Err(error)) => Err(Error::new(i32::from(error.code), error.message)),
            Reply::Store(_) | Reply::Read(_) | Reply::Git(_) => {
                Err(failed("the browser's answer is no MCP response"))
            }
        };
        world.answer(from.conn, from.req, answer);
    }

    /// The browser did not answer a call in time: withdrawn from it, the call fails.
    pub(super) fn browser_due(&mut self, world: &mut World, from: Caller) {
        let Some((conn, ask)) = self.bridge.browser_calls.remove(&from) else {
            return;
        };
        world.withdraw(conn, ask);
        world.log(Log::new(Level::Warn, "browser.call_unanswered"));
        let seconds = MCP_CALL_WITHIN_MS / 1000;
        let error = failed(&format!(
            "Localix Code for Chrome did not answer within {seconds} s"
        ));
        world.answer(from.conn, from.req, Err(error));
    }

    /// `conn` closed: the browser calls it made are withdrawn from the browser, as no one waits
    /// for them. Its serving the browser ends with the bridge's own close.
    pub(super) fn browser_closed(&mut self, world: &mut World, conn: ConnId) {
        let left: Vec<Caller> = self
            .bridge
            .browser_calls
            .keys()
            .filter(|from| from.conn == conn)
            .copied()
            .collect();
        for from in left {
            if let Some((asked, ask)) = self.bridge.browser_calls.remove(&from) {
                world.disarm(&machine::Due::Sessions(Due::Mcp(Relay::Browser(from))));
                world.withdraw(asked, ask);
            }
        }
    }
}

/// The refusal of a call no connection serves: `-32012`, its reason in `data`.
fn no_browser() -> Error {
    let refusal = BrowserRefusal {
        reason: BrowserRefusalReason::NoBrowser.into(),
    };
    let data = serde_json::to_value(&refusal).unwrap_or_else(|_| json!({ "reason": "no_browser" }));
    Error::new(NO_BROWSER, NO_BROWSER_MESSAGE).data(data)
}

/// An error the daemon says itself (a wait past its bound, an answer it cannot read): `-32603`.
fn failed(details: &str) -> Error {
    Error::internal_error().data(json!({ "details": details }))
}
