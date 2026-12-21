//! What the list tells, and to whom: every change to each connected client whose device may list
//! the session, decided exactly as `session/list` decides (`sessions.read`, the device's folders
//! and harnesses); a harness's first read ending, whole or failed, as
//! `_ai.localix/sessions/pending`, to each device that may list it.

use localixd_contracts::access::{AskTarget, Capability, Decision, DeviceGrant};
use localixd_contracts::ext::notifications::{Notify, SessionsChangedNote};
use localixd_contracts::ext::sessions::{SessionEntry, SessionOp};
use localixd_contracts::ids::{HarnessId, SessionId};
use localixd_contracts::meta::{
    HARNESS, HarnessMeta, MetaKey, TimesMeta, TurnConfidence, TurnEnded, TurnMeta, TurnSource,
    TurnState,
};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::Meta;

use super::Index;
use super::changes::Where;
use super::rows::Row;
use crate::{ConnId, World};

/// Whether a device may list a session in this folder and harness.
pub(crate) fn may_list(grant: &DeviceGrant, folder: Option<&str>, harness: &HarnessId) -> bool {
    if grant.decisions.of(Capability::SessionsRead) == Decision::Deny {
        return false;
    }
    if grant.folders.is_none() && grant.harnesses.is_none() {
        return true;
    }
    let target = AskTarget {
        folder: folder.map(str::to_owned),
        harness: Some(harness.clone()),
    };
    grant.decide(Capability::SessionsRead, &target) != Decision::Deny
}

/// Select recipients before serializing. Both list notifications require the extension.
/// Only connection IDs survive the borrow, even for devices with large grants.
fn listeners(world: &World, folder: Option<&str>, harness: &HarnessId) -> Vec<ConnId> {
    world
        .peers()
        .iter()
        .filter(|(_, peer)| peer.speaks_extension() && may_list(peer.grant(), folder, harness))
        .map(|(conn, _)| conn)
        .collect()
}

impl Index {
    /// `ai.localix/turn` of a session, as a list shows it now: a turn the daemon runs as its
    /// harness or the daemon said it; any other is idle: what a harness does outside the daemon
    /// is not followed (LXD-051).
    pub(crate) fn turn_of(&self, id: &SessionId) -> TurnMeta {
        if let Some(turn) = self.turns.get(id) {
            let shown = &turn.shown;
            return TurnMeta {
                state: shown.state.into(),
                since: turn.since.clone(),
                turn_id: shown.turn.clone(),
                source: Some(shown.source.into()),
                confidence: Some(confidence(shown.source).into()),
                waiting_for: shown.waiting_for.map(Into::into),
                stop_reason: shown.stop.map(Into::into),
            };
        }
        TurnMeta {
            state: TurnState::Idle.into(),
            since: None,
            turn_id: None,
            source: None,
            confidence: None,
            waiting_for: None,
            stop_reason: None,
        }
    }

    /// A turn the daemon runs ended: numbered for `sessions/since`, with why and who says so.
    pub(super) fn turn_ended(
        &mut self,
        world: &mut World,
        session: &SessionId,
        shown: &crate::sessions::Shown,
        at: Option<Timestamp>,
    ) {
        let (Some(turn_id), Some(at)) = (shown.turn.clone(), at) else {
            return;
        };
        let Some(row) = self
            .rows
            .get(session)
            .or_else(|| self.unturned.get(session))
        else {
            return;
        };
        let place = Where {
            folder: row.cwd.clone(),
            harness: row.harness.clone(),
        };
        let ended = TurnEnded {
            session_id: session.clone(),
            turn_id,
            at,
            stop_reason: shown.stop.map(Into::into),
            source: shown.source.into(),
            confidence: confidence(shown.source).into(),
        };
        self.changes(world).turn_ended(place, ended);
    }

    /// The session as `session/list` gives it: the person's title over the harness's.
    pub(crate) fn entry(&self, world: &World, row: &Row) -> SessionEntry {
        let name = world.pool().entry(&row.harness).map_or_else(
            || row.harness.as_str().to_owned(),
            |e| e.summary.name.clone(),
        );
        let harness = HarnessMeta {
            id: row.harness.clone(),
            name,
        };
        let mut meta = Meta::new();
        if let Ok(harness) = serde_json::to_value(harness) {
            meta.insert(HARNESS.to_owned(), harness);
        }
        if let Ok(turn) = serde_json::to_value(self.turn_of(&row.id)) {
            meta.insert(MetaKey::Turn.as_str().to_owned(), turn);
        }
        if let Ok(origin) = serde_json::to_value(row.origin) {
            meta.insert(MetaKey::Origin.as_str().to_owned(), origin);
        }
        if let Ok(prompted_at) = Timestamp::try_from(row.order_at.clone()) {
            let created_at = (row.created_at.clone()).and_then(|at| Timestamp::try_from(at).ok());
            let times = TimesMeta {
                created_at,
                prompted_at,
            };
            if let Ok(times) = serde_json::to_value(times) {
                meta.insert(MetaKey::Times.as_str().to_owned(), times);
            }
        }
        SessionEntry {
            session_id: row.id.clone(),
            cwd: row.cwd.clone(),
            title: row.person_title.clone().or_else(|| row.title.clone()),
            updated_at: (!row.updated_at.is_empty()).then(|| row.updated_at.clone()),
            meta: Some(meta),
        }
    }

    /// A row's change, told with the row as a list shows it now.
    pub(crate) fn tell_row(&mut self, world: &mut World, id: &SessionId, op: SessionOp) {
        let Some(row) = self.rows.get(id) else {
            return;
        };
        let at = Where {
            folder: row.cwd.clone(),
            harness: row.harness.clone(),
        };
        let entry = self.entry(world, row);
        self.tell(world, at, op, id.clone(), Some(entry));
    }

    /// A change numbered and sent to each listener whose device may list the session.
    pub(crate) fn tell(
        &mut self,
        world: &mut World,
        at: Where,
        op: SessionOp,
        id: SessionId,
        entry: Option<SessionEntry>,
    ) {
        let hearing = listeners(world, Some(&at.folder), &at.harness);
        let changed = self.changes(world).add(at, op, id, entry);
        let Some((last, others)) = hearing.split_last() else {
            return;
        };
        let Ok(params) = world.serialized(&changed) else {
            return;
        };
        // Move the JSON into the last notification. A single listener needs no copy.
        for &conn in others {
            world.notify(conn, SessionsChangedNote::NAME, params.clone());
        }
        world.notify(*last, SessionsChangedNote::NAME, params);
    }
}

/// How sure a state is, by who says it: the party that runs the turn, or what it left behind.
const fn confidence(source: TurnSource) -> TurnConfidence {
    match source {
        TurnSource::Daemon | TurnSource::Harness => TurnConfidence::Authoritative,
        TurnSource::Observation => TurnConfidence::Inferred,
    }
}
