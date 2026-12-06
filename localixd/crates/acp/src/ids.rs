//! The one place a request's id crosses into a message's params: a form or a link tied to a
//! request (ACP v2 `elicitation/create` with `requestId`, no `sessionId`), and a peer's cancel
//! of its own request (`$/cancel_request`). Each side of a
//! connection numbers its own requests, and only this crate sees those numbers: a harness's
//! `requestId` is its wire id of a request the core sent it, which the core reads as the core's
//! number for it ([`AskId`]); the core's `requestId` for a client is its number for that client's
//! call ([`ReqId`]), which the client reads as its own wire id of the call. A harness naming no
//! request of the core's in flight gets [`UNKNOWN`] in its place, a string the core never takes
//! for one of its numbers. A peer's `$/cancel_request` (a client's of its call, a harness's of
//! its question) names its own wire id of the request, which the core reads as the adapter's
//! number for it ([`ReqId`]), or [`UNKNOWN`] for none owed.

use agent_client_protocol::RawJsonRpcId;
use localixd_contracts::frame::{AskId, ReqId};
use serde_json::Value;

/// The method whose params may carry a request's id.
const TIED: &str = "elicitation/create";

/// ACP's cancel of a request, named by the id its sender gave it.
const CANCEL: &str = "$/cancel_request";

/// What stands for a request a harness named that the core has not sent it or no longer waits
/// on.
pub(crate) const UNKNOWN: &str = "unknown";

/// Whether `params` of `method` are a question tied to a request: the scope is `requestId`
/// alone (ACP `ElicitationRequestScope`).
fn tied(method: &str, params: &Value) -> bool {
    method == TIED && params.get("sessionId").is_none() && params.get("requestId").is_some()
}

/// The wire id a harness's tied question names, when it is one.
pub(crate) fn named_by_harness(method: &str, params: &Value) -> Option<RawJsonRpcId> {
    if !tied(method, params) {
        return None;
    }
    serde_json::from_value(params["requestId"].clone()).ok()
}

/// The harness's tied question as the core reads it: the core's number for the request, or
/// [`UNKNOWN`].
pub(crate) fn for_core(params: &mut Value, ask: Option<AskId>) {
    params["requestId"] = ask.map_or_else(|| UNKNOWN.into(), |ask| ask.get().into());
}

/// The wire id of its own request a peer's `$/cancel_request` names, when it is one: a client
/// cancelling its call, a harness withdrawing its question.
pub(crate) fn cancelled_by_peer(method: &str, params: &Value) -> Option<RawJsonRpcId> {
    if method != CANCEL {
        return None;
    }
    serde_json::from_value(params.get("requestId")?.clone()).ok()
}

/// The peer's cancel as the core reads it: the adapter's number for the request, or [`UNKNOWN`]
/// when the connection owes no answer under that id (answered already, or never asked).
pub(crate) fn cancel_for_core(params: &mut Value, req: Option<ReqId>) {
    params["requestId"] = req.map_or_else(|| UNKNOWN.into(), |req| req.get().into());
}

/// The core's number for the client's call a tied question to a client names, when it is one.
pub(crate) fn named_by_core(method: &str, params: &Value) -> Option<ReqId> {
    if !tied(method, params) {
        return None;
    }
    params["requestId"].as_u64().map(ReqId::new)
}

/// The core's tied question as the client reads it: its own wire id of its call.
pub(crate) fn for_client(params: &mut Value, id: &RawJsonRpcId) {
    params["requestId"] = serde_json::to_value(id).unwrap_or(Value::Null);
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_question_scoped_to_a_request_names_one() {
        let tied = json!({ "requestId": 7, "mode": "url" });
        assert_eq!(named_by_harness(TIED, &tied), Some(RawJsonRpcId::Number(7)));
        let by_text = json!({ "requestId": "a-7", "mode": "form" });
        assert_eq!(
            named_by_harness(TIED, &by_text),
            Some(RawJsonRpcId::Str("a-7".into()))
        );
        let in_session = json!({ "sessionId": "s", "mode": "url" });
        assert_eq!(named_by_harness(TIED, &in_session), None);
        assert_eq!(named_by_harness("session/request_permission", &tied), None);
        assert_eq!(named_by_core(TIED, &tied), Some(ReqId::new(7)));
        assert_eq!(named_by_core(TIED, &by_text), None);
    }

    #[test]
    fn a_peers_cancel_is_read_under_the_adapters_number() {
        let mut params = json!({ "requestId": "c-3" });
        assert_eq!(
            cancelled_by_peer(CANCEL, &params),
            Some(RawJsonRpcId::Str("c-3".into()))
        );
        assert_eq!(cancelled_by_peer("session/cancel", &params), None);
        assert_eq!(cancelled_by_peer(CANCEL, &json!({})), None);
        cancel_for_core(&mut params, Some(ReqId::new(9)));
        assert_eq!(params["requestId"], 9);
        cancel_for_core(&mut params, None);
        assert_eq!(params["requestId"], UNKNOWN);
    }

    #[test]
    fn ids_are_rewritten_each_way() {
        let mut params = json!({ "requestId": 7, "mode": "url" });
        for_core(&mut params, Some(AskId::new(42)));
        assert_eq!(params["requestId"], 42);
        for_core(&mut params, None);
        assert_eq!(params["requestId"], UNKNOWN);
        for_client(&mut params, &RawJsonRpcId::Str("c-3".into()));
        assert_eq!(params["requestId"], "c-3");
        for_client(&mut params, &RawJsonRpcId::Number(3));
        assert_eq!(params["requestId"], 3);
    }
}
