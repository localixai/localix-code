//! The account's trust log as a client reads it (`_ai.localix/trust/state`, the `trust/changed`
//! notification): this machine's standing, the devices and the unused enrolment keys, where the
//! log stands, and an enrolment of this machine in flight with its code.

use localixd_contracts::ext::trust::{
    TrustDevice, TrustEnrollKey, TrustJoining, TrustStanding, TrustState,
};
use localixd_contracts::time::Timestamp;
use localixd_contracts::wire::{Count, Open};

use super::api::machine_id;
use super::enrol::request_id;
use super::keeper::Keeper;
use super::store::ProblemKind;

impl Keeper {
    /// The log as a client reads it.
    pub(super) fn state(&self) -> TrustState {
        let state = self.kept.log.state();
        let standing = match (&self.kept.problem, &self.joining) {
            (Some(problem), _) if problem.kind == ProblemKind::Split => TrustStanding::Split,
            (Some(_), _) => TrustStanding::Conflict,
            (None, _) if self.member() => TrustStanding::Member,
            (None, Some(_)) => TrustStanding::Joining,
            (None, None) if self.subject.is_some() && state.is_some() => TrustStanding::Outside,
            (None, None) => TrustStanding::Unknown,
        };
        let devices = (state.iter())
            .flat_map(|state| state.devices().iter())
            .filter_map(|(id, device)| {
                Some(TrustDevice {
                    device: machine_id(id)?,
                    name: device.record.name.as_str().to_owned(),
                    platform: device.record.platform.as_str().to_owned(),
                    added: Count::new(device.added_seq).ok()?,
                    this: *id == self.own,
                })
            })
            .collect();
        let enroll_keys = (state.iter())
            .flat_map(|state| state.enrolments().iter())
            .filter(|(_, enrolment)| enrolment.consumed_by.is_none())
            .filter_map(|(id, enrolment)| {
                Some(TrustEnrollKey {
                    device: machine_id(id)?,
                    label: enrolment.key.label.as_str().to_owned(),
                    expires_at: Timestamp::from_unix_millis(
                        enrolment.key.expires_at.saturating_mul(1000),
                    )?,
                })
            })
            .collect();
        let head = self.kept.log.head();
        TrustState {
            standing: Open::Known(standing),
            device: self.machine.clone(),
            log_id: head.log.map(|log| log.to_string()),
            // A log holds at most 4096 entries, far below the contract's bound.
            seq: Count::new(head.seq).unwrap_or(Count::constant::<0>()),
            head: state.map(|_| head.head.to_string()),
            fingerprint: self.kept.log.fingerprint().map(|print| print.to_string()),
            devices,
            enroll_keys,
            joining: self.joining.as_ref().and_then(|joining| {
                Some(TrustJoining {
                    rid: request_id(&joining.machine.request().rid)?,
                    code: joining.code.map(|code| code.to_string()),
                })
            }),
            join_retry_at: self.retry_at(),
            problem: match &self.kept.problem {
                Some(problem) => Some(problem.words.clone()),
                None if standing == TrustStanding::Unknown => self.unread.clone(),
                None => None,
            },
            meta: None,
        }
    }
}
