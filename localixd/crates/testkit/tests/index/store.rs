//! The store the simulated daemon talks to: it numbers an id for each harness session on first
//! sight (`s-<n>`) and keeps nothing else, as the index's cases need of it.

use std::collections::BTreeMap;

use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::SessionOrigin;
use localixd_contracts::store::SessionRecord;
use localixd_core::{StoreAnswer, StoreCall};

/// Each harness session's record, by its harness and the harness's id of it.
pub(crate) type Records = BTreeMap<(HarnessId, String), SessionRecord>;

/// The store's answer to `call`.
pub(crate) fn answer(store: &mut Records, call: StoreCall) -> StoreAnswer {
    // A client's `id_for` makes a session made here, whoever saw it first; a list's, found.
    let mut record = |harness: HarnessId, harness_session: String, cwd: String, origin| {
        let made = store.len() + 1;
        let record = store
            .entry((harness.clone(), harness_session.clone()))
            .or_insert_with(|| SessionRecord {
                id: SessionId::new(format!("s-{made}")),
                harness,
                harness_session,
                cwd,
                title: None,
                kept: true,
                origin,
            });
        if origin == SessionOrigin::Made {
            record.origin = origin;
        }
        record.clone()
    };
    match call {
        StoreCall::IdFor {
            harness,
            harness_session,
            cwd,
        } => StoreAnswer::Id(record(harness, harness_session, cwd, SessionOrigin::Made).id),
        StoreCall::Records(keys) => StoreAnswer::Records(
            keys.into_iter()
                .map(|key| {
                    record(
                        key.harness,
                        key.harness_session,
                        key.cwd,
                        SessionOrigin::Found,
                    )
                })
                .collect(),
        ),
        StoreCall::Get(_) => StoreAnswer::Record(None),
        StoreCall::Find { .. } => StoreAnswer::Found(None),
        StoreCall::Facts(_) => StoreAnswer::Facts(Box::default()),
        StoreCall::Rebind { .. }
        | StoreCall::Remove(_)
        | StoreCall::Rename { .. }
        | StoreCall::Keep(_)
        | StoreCall::SaveFacts { .. }
        | StoreCall::SetFavorites(_)
        | StoreCall::SetPref { .. }
        | StoreCall::SetProjects(_)
        | StoreCall::SaveWork(_) => StoreAnswer::Done,
    }
}
