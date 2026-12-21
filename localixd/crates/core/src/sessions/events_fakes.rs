//! The store and the harness as the event tests (`events_tests.rs`) answer them.

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::store::SessionRecord;
use serde_json::{Value, json};

use crate::effect::StoreCall;
use crate::input::StoreAnswer;

fn fake() -> HarnessId {
    HarnessId::try_from("fake".to_owned()).unwrap()
}

pub(super) fn store(call: &StoreCall) -> StoreAnswer {
    let record = SessionRecord {
        id: SessionId::new("s-1".into()),
        harness: fake(),
        harness_session: "h-1".into(),
        cwd: "/w".into(),
        title: None,
        kept: true,
        origin: localixd_contracts::meta::SessionOrigin::Made,
        listed: localixd_contracts::store::Listed::default(),
    };
    match call {
        StoreCall::IdFor { .. } => StoreAnswer::Id(SessionId::new("s-1".into())),
        StoreCall::Get(_) => StoreAnswer::Record(Some(record)),
        StoreCall::Find { .. } => StoreAnswer::Found(None),
        StoreCall::Facts(_) => StoreAnswer::Facts(Box::default()),
        StoreCall::Rebind { .. }
        | StoreCall::Remove(_)
        | StoreCall::Rename { .. }
        | StoreCall::Keep(_)
        | StoreCall::Mark { .. }
        | StoreCall::SaveFacts { .. }
        | StoreCall::SetFavorites(_)
        | StoreCall::SetPref { .. }
        | StoreCall::SetProjects(_)
        | StoreCall::SaveWork(_) => StoreAnswer::Done,
    }
}

pub(super) fn harness_answer(method: &str) -> Value {
    match method {
        "session/new" => json!({ "sessionId": "h-1", "configOptions": [] }),
        "session/prompt" => json!({ "messageId": "m" }),
        _ => json!({}),
    }
}
