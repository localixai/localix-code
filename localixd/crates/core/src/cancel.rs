//! A client cancelling one of its own calls (ACP's protocol-level `$/cancel_request`), and a
//! client leaving with calls in flight. A call the daemon passed through to a harness as it is
//! (a sign-in: `auth/login` waiting on a browser, `Waiting::passed_through`) is withdrawn from
//! the harness (`ToHarness::Withdraw`, said at the edge as `$/cancel_request` under the harness's
//! own wire id), the client is answered `-32800` at once, and the harness's later answer is
//! dropped with the forgotten wait. A cancel names a request only by the client's own id, which
//! the edge reads as the adapter's number on that connection (`acp` crate, `ids`), so a client
//! can cancel no other connection's call; a cancel of a call answered already, or one the daemon
//! does not pass through, does nothing (ACP: cancellation is advisory).

use localixd_contracts::acp::{CancelRequestNotification, Error, RequestId};
use localixd_contracts::frame::{AskId, ReqId};

use crate::machine::{Caller, Due, Waiting};
use crate::route::{Family, Parsed, params};
use crate::world::{Asked, Dest, World};
use crate::{ConnId, HarnessConn, harnesses};

/// The method, as ACP names it.
const METHOD: &str = "$/cancel_request";

/// A client's `$/cancel_request`: the adapter's number for the call it cancels; none when the
/// edge knew no call of the client's under the id it named (answered already, never sent).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Cancel(Option<ReqId>);

impl Cancel {
    /// The call cancelled, when the edge knew it.
    #[must_use]
    pub const fn req(self) -> Option<ReqId> {
        self.0
    }
}

impl Family for Cancel {
    fn parse(method: &str, given: serde_json::Value) -> Parsed<Self> {
        if method != METHOD {
            return Parsed::Other(given);
        }
        Parsed::Mine(params::<CancelRequestNotification>(given).map(|note| {
            Self(match note.request_id {
                RequestId::Number(number) => u64::try_from(number).ok().map(ReqId::new),
                RequestId::Str(_) => None,
            })
        }))
    }

    fn method(&self) -> &'static str {
        METHOD
    }
}

impl World {
    /// `from` cancelled its call: when the daemon passed it through to a harness and still waits,
    /// the harness is told and the client answered `-32800`; otherwise nothing happens.
    pub(crate) fn cancel_passed(&mut self, from: Caller) {
        let passed = self.passed(|caller| caller == from);
        if passed.is_empty() {
            return;
        }
        for (ask, conn) in passed {
            self.withdraw_harness(conn, ask);
        }
        self.answer(from.conn, from.req, Err(Error::request_cancelled()));
    }

    /// The client `conn` left: every call of its the daemon passed through to a harness is
    /// withdrawn there, so no harness waits on a person who is gone (a browser sign-in).
    pub(crate) fn withdraw_passed(&mut self, conn: ConnId) {
        for (ask, harness) in self.passed(|caller| caller.conn == conn) {
            self.withdraw_harness(harness, ask);
        }
    }

    /// Takes the request `ask`, if it is in flight, and its deadline when it went to a harness (S6).
    pub(crate) fn taken(&mut self, ask: AskId) -> Option<Asked> {
        let asked = self.asks.remove(&ask)?;
        if matches!(asked.to, Dest::Harness(_)) {
            self.deadlines.disarm(&Due::Pool(harnesses::Due::Ask(ask)));
        }
        Some(asked)
    }

    /// Takes the requests in flight to `to`, in the order they were sent: that peer is gone.
    pub(crate) fn asks_to(&mut self, to: Dest) -> Vec<(AskId, Waiting)> {
        let gone: Vec<AskId> = self
            .asks
            .iter()
            .filter_map(|(ask, asked)| (asked.to == to).then_some(*ask))
            .collect();
        gone.into_iter()
            .filter_map(|ask| Some((ask, self.taken(ask)?.waiting)))
            .collect()
    }

    /// Takes the waits of the requests to a harness that pass through a client's call `whose`
    /// names, in the order they were sent, each with the harness process it went to.
    fn passed(&mut self, whose: impl Fn(Caller) -> bool) -> Vec<(AskId, HarnessConn)> {
        let found: Vec<(AskId, HarnessConn)> = (self.asks.iter())
            .filter_map(|(ask, asked)| {
                let Dest::Harness(conn) = asked.to else {
                    return None;
                };
                let from = asked.waiting.passed_through()?;
                whose(from).then_some((*ask, conn))
            })
            .collect();
        for (ask, _) in &found {
            self.taken(*ask);
        }
        found
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_cancel_names_the_adapters_number_or_nothing() {
        let read = |params| {
            let Parsed::Mine(Ok(cancel)) = Cancel::parse(METHOD, params) else {
                panic!("not read as a cancel");
            };
            cancel.req()
        };
        assert_eq!(read(json!({ "requestId": 7 })), Some(ReqId::new(7)));
        assert_eq!(read(json!({ "requestId": "unknown" })), None);
        assert_eq!(read(json!({ "requestId": -1 })), None);
        for unparsed in [json!({}), json!({ "requestId": null })] {
            assert!(matches!(
                Cancel::parse(METHOD, unparsed),
                Parsed::Mine(Err(_))
            ));
        }
        assert!(matches!(
            Cancel::parse("session/cancel", json!({})),
            Parsed::Other(_)
        ));
    }
}
