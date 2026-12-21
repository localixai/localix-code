//! The store as the fake world answers it: ids numbered from the harness's, records of what it
//! was asked for, every write done.

use localixd_contracts::ids::SessionId;
use localixd_core::{StoreAnswer, StoreCall};

/// The store's answer to `call`.
pub(crate) fn answer(call: StoreCall) -> StoreAnswer {
    match call {
        StoreCall::IdFor {
            harness_session, ..
        } => StoreAnswer::Id(id_of(&harness_session)),
        StoreCall::Get(_) => StoreAnswer::Record(None),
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

/// The store's id for a harness session: `h-0001` is `s-1`, `o-0001` (made outside) is
/// `s-o-0001`.
fn id_of(harness_session: &str) -> SessionId {
    let number = harness_session.trim_start_matches("h-");
    let number = number
        .parse::<u64>()
        .map_or_else(|_| number.to_owned(), |n| n.to_string());
    SessionId::new(format!("s-{number}"))
}
