//! The account's trust log in the account family (`docs/trust.md`): `_ai.localix/trust/*` read
//! and handed to the shell's trust keeper as one [`TrustAsk`] each, and what the keeper reports
//! told to the clients that manage devices, the only ones that may act on it (S1): a changed log
//! as `_ai.localix/trust/changed`, a step of an enrolment as `_ai.localix/trust/request`.

use localixd_contracts::access::{Capability, Decision};
use localixd_contracts::ext::Bare;
use localixd_contracts::ext::notifications::{Notify, TrustChangedNote, TrustRequestNoteOf};
use localixd_contracts::ext::trust::{
    TrustApproveParams, TrustDenyParams, TrustEnrollKeyParams, TrustJoinParams, TrustRemoveParams,
    TrustRenameParams,
};
use serde::Serialize;
use serde_json::Value;

use crate::io::TrustAsk;
use crate::route::{Parsed, params};
use crate::{ConnId, World};

/// A client's call of the trust log.
#[derive(Debug, PartialEq)]
pub enum Call {
    /// `_ai.localix/trust/state`.
    State(Bare),
    /// `_ai.localix/trust/requests`.
    Requests(Bare),
    /// `_ai.localix/trust/approve`.
    Approve(TrustApproveParams),
    /// `_ai.localix/trust/deny`.
    Deny(TrustDenyParams),
    /// `_ai.localix/trust/remove`.
    Remove(TrustRemoveParams),
    /// `_ai.localix/trust/rename`.
    Rename(TrustRenameParams),
    /// `_ai.localix/trust/join`.
    Join(TrustJoinParams),
    /// `_ai.localix/trust/enrollKey`.
    EnrollKey(TrustEnrollKeyParams),
    /// `_ai.localix/trust/reset`.
    Reset(Bare),
}

impl Call {
    /// Reads a call of the trust log.
    pub(super) fn parse(method: &str, given: Value) -> Parsed<Self> {
        Parsed::Mine(match method {
            "_ai.localix/trust/state" => params(given).map(Self::State),
            "_ai.localix/trust/requests" => params(given).map(Self::Requests),
            "_ai.localix/trust/approve" => params(given).map(Self::Approve),
            "_ai.localix/trust/deny" => params(given).map(Self::Deny),
            "_ai.localix/trust/remove" => params(given).map(Self::Remove),
            "_ai.localix/trust/rename" => params(given).map(Self::Rename),
            "_ai.localix/trust/join" => params(given).map(Self::Join),
            "_ai.localix/trust/enrollKey" => params(given).map(Self::EnrollKey),
            "_ai.localix/trust/reset" => params(given).map(Self::Reset),
            _ => return Parsed::Other(given),
        })
    }

    /// The method's name.
    pub(super) const fn method(&self) -> &'static str {
        match self {
            Self::State(_) => "_ai.localix/trust/state",
            Self::Requests(_) => "_ai.localix/trust/requests",
            Self::Approve(_) => "_ai.localix/trust/approve",
            Self::Deny(_) => "_ai.localix/trust/deny",
            Self::Remove(_) => "_ai.localix/trust/remove",
            Self::Rename(_) => "_ai.localix/trust/rename",
            Self::Join(_) => "_ai.localix/trust/join",
            Self::EnrollKey(_) => "_ai.localix/trust/enrollKey",
            Self::Reset(_) => "_ai.localix/trust/reset",
        }
    }

    /// What the shell's keeper is asked.
    pub(super) fn ask(self) -> TrustAsk {
        match self {
            Self::State(_) => TrustAsk::State,
            Self::Requests(_) => TrustAsk::Requests,
            Self::Approve(approve) => TrustAsk::Approve {
                code: approve.code,
                rid: approve.rid,
                grant: approve.grant.map(Box::new),
            },
            Self::Deny(deny) => TrustAsk::Deny(deny.rid),
            Self::Remove(remove) => TrustAsk::Remove(remove.device),
            Self::Rename(rename) => TrustAsk::Rename {
                device: rename.device,
                name: rename.name,
            },
            Self::Join(join) => TrustAsk::Join {
                enroll_key: join.enroll_key,
            },
            Self::EnrollKey(key) => TrustAsk::EnrollKey {
                label: key.label,
                ttl_seconds: key.ttl_seconds.map(u64::from),
            },
            Self::Reset(_) => TrustAsk::Reset,
        }
    }
}

/// Tells `value` as the notification `method` to every client that manages devices now.
fn to_managers(world: &mut World, method: &'static str, value: &impl Serialize) {
    let Ok(params) = world.serialized(value) else {
        return;
    };
    let hearers: Vec<ConnId> = (world.peers().iter())
        .filter(|(_, peer)| {
            peer.initialized()
                && peer.grant().decisions.of(Capability::DevicesManage) == Decision::Allow
        })
        .map(|(conn, _)| conn)
        .collect();
    for conn in hearers {
        world.notify(conn, method, params.clone());
    }
}

/// The keeper's report of a changed log.
pub(super) fn changed(world: &mut World, state: &localixd_contracts::ext::trust::TrustState) {
    to_managers(world, TrustChangedNote::NAME, state);
}

/// The keeper's report of a step of an enrolment.
pub(super) fn request(world: &mut World, note: &localixd_contracts::ext::trust::TrustRequestNote) {
    to_managers(world, TrustRequestNoteOf::NAME, note);
}
