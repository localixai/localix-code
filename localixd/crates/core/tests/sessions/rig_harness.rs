//! The harnesses a test rig boots with: one that can run here, named by its id.

use std::collections::BTreeMap;

use localixd_contracts::ext::harnesses::{HarnessSource, HarnessStateKind, HarnessSummary};
use localixd_contracts::ids::HarnessId;
use localixd_core::{HarnessEntry, Launch};

pub(crate) fn harness_id(id: &str) -> HarnessId {
    HarnessId::try_from(id.to_owned()).unwrap()
}

/// A harness that can run here, named as its id with a capital first letter.
pub(crate) fn entry(id: &str, sessions_dir: Option<&str>) -> HarnessEntry {
    let mut name = id.to_owned();
    if let Some(first) = name.get_mut(..1) {
        first.make_ascii_uppercase();
    }
    let summary = HarnessSummary {
        id: harness_id(id),
        name,
        description: None,
        icon: None,
        state: HarnessStateKind::Ready.into(),
        source: Some(HarnessSource::Config.into()),
    };
    HarnessEntry {
        summary,
        launch: Some(Launch {
            argv: vec![id.into()],
            env: BTreeMap::new(),
        }),
        sessions_dir: sessions_dir.map(str::to_owned),
        checked: localixd_core::Checked::default(),
    }
}
