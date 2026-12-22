//! How a call that is not done is said to its client, in the one wording every family uses: the
//! `-32003` refusal for want of access, `-32602` for params refused, `-32603` for a failure of the
//! daemon's own; and what the store said of a change it did not keep, for the log.

use localixd_contracts::access::{ACCESS_REFUSED, Capability, RefusalReason};
use localixd_contracts::acp::Error;
use serde_json::{Value, json};

use crate::input::StoreAnswer;
use crate::machine::Reply;

/// The `-32003` refusal, its message the one a client is told and its data saying which
/// capability and why.
#[must_use]
pub fn refusal(reason: RefusalReason, capability: Option<Capability>) -> Error {
    let name = capability.map(Capability::as_str);
    let said = match reason {
        RefusalReason::NotGranted => {
            format!("this device may not do that ({})", name.unwrap_or("access"))
        }
        RefusalReason::Denied => format!("the owner said no to {}", name.unwrap_or("that")),
        RefusalReason::Timeout => format!(
            "nobody answered whether this device may {}",
            name.unwrap_or("do that")
        ),
        RefusalReason::NobodyToAsk => format!(
            "{} needs the owner's yes, and no device that manages devices is here",
            name.unwrap_or("that")
        ),
        RefusalReason::Revoked => "this device was revoked".to_owned(),
        RefusalReason::NoRole => format!(
            "this device has no role on this machine yet: a device that manages devices gives \
             it one ({})",
            name.unwrap_or("access")
        ),
        RefusalReason::NotHere => format!(
            "only a client on the computer itself may do that ({})",
            name.unwrap_or("access")
        ),
    };
    // The contract's `AccessRefusal`: why, and what when it has a name.
    let mut data = serde_json::Map::with_capacity(2);
    if let Ok(reason) = serde_json::to_value(reason) {
        data.insert("reason".to_owned(), reason);
    }
    if let Some(capability) = name {
        data.insert("capability".to_owned(), capability.into());
    }
    Error::new(ACCESS_REFUSED, said).data(Value::Object(data))
}

/// The refusal of a device whose grant does not hold `capability`.
pub(crate) fn refused(capability: Capability) -> Error {
    refusal(RefusalReason::NotGranted, Some(capability))
}

/// `-32602` with the SDK's `invalidParams` wording, `data` naming what was refused.
pub(crate) fn invalid(why: &str, data: Value) -> Error {
    Error::new(-32602, format!("Invalid params: {why}")).data(data)
}

/// `-32603` with the SDK's `internalError` wording.
pub(crate) fn internal(why: &str, data: Value) -> Error {
    Error::new(-32603, format!("Internal error: {why}")).data(data)
}

/// `-32602` with why as the data's `reason`.
pub(crate) fn invalid_reason(reason: &str) -> Error {
    Error::invalid_params().data(json!({ "reason": reason }))
}

/// `-32603` with what failed as the data's `details`.
pub(crate) fn internal_details(details: &str) -> Error {
    Error::internal_error().data(json!({ "details": details }))
}

impl StoreAnswer {
    /// Why a change was not kept, for the log.
    pub(crate) fn why(&self) -> &str {
        if let Self::Failed(why) = self {
            why
        } else {
            "an answer of another kind"
        }
    }
}

impl Reply {
    /// Why the change it answers was not kept, for the log.
    pub(crate) fn why(&self) -> &str {
        if let Self::Store(answer) = self {
            answer.why()
        } else {
            "an answer of another kind"
        }
    }
}
