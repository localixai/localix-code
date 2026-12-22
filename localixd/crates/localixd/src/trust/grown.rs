//! What follows each change of the log: the roles of the devices it removed are taken out of
//! `access.toml`, then the log is written to `trust/log.json`, published to the handshakes
//! ([`super::TrustHandle`]), told to the core, and read again as access, so a device the log
//! removed loses its connections at once. A role is given to a device as it joined: one removed
//! and let in again starts with none here, also where both were read at once (S1).

use std::collections::BTreeSet;
use std::sync::Arc;

use localixd_contracts::ids::DeviceId;
use localixd_core::{Input, Level, Log as Said};
use localixd_trust::{KeyId, State};

use super::TrustNow;
use super::keeper::Keeper;
use super::store::{self, Problem, ProblemKind};
use crate::shell::Mail;

impl Keeper {
    /// Keeps a problem until the person starts the log over, and says so: the first of its kind,
    /// a conflict, which stops the log, in the place of a split.
    pub(super) async fn problem(&mut self, kind: ProblemKind, words: String) {
        let split = self.kept.problem.is_some() && kind == ProblemKind::Split;
        if split || self.kept.stopped() {
            return;
        }
        let said = Said::new(Level::Warn, "trust.problem").with("problem", words.clone());
        self.log.write(&said);
        self.kept.problem = Some(Problem { kind, words });
        self.changed().await;
    }

    /// The log changed: the roles it ended forgotten, then written, published, told to the core,
    /// access read again, and the enrolment of this machine told.
    pub(super) async fn changed(&mut self) {
        // In the log, a machine has no more use for the key it was given; signed out, the key is
        // for the account it signs in to next, which may have another log.
        self.kept.by_key = self.kept.by_key && !(self.subject.is_some() && self.member());
        let now = self.kept.log.state().cloned();
        let ended = roles_ended(self.last.as_ref(), now.as_ref());
        self.last = now;
        let (home, kept, own) = (self.home.clone(), self.kept.clone(), self.own);
        let written = tokio::task::spawn_blocking(move || {
            // Before the log is written, so no handshake reads the new log beside an old line.
            let forgot = crate::devices::forget_roles(&home, &ended);
            (forgot, store::write(&home, &kept, &own))
        });
        let (unforgotten, unwritten) = match written.await {
            Ok((forgot, wrote)) => (forgot.err().map(|error| error.unpathed().1), wrote.err()),
            Err(error) => (None, Some(error.to_string())),
        };
        for (event, why) in [
            ("trust.roles_kept", unforgotten),
            ("trust.unwritten", unwritten),
        ] {
            if let Some(why) = why {
                self.log
                    .write(&Said::new(Level::Warn, event).with("error", why));
            }
        }
        self.publish().await;
        self.follow.regrant(&self.mailbox).await;
        if let (Some(joining), Some(state)) = (self.joining.as_mut(), self.kept.log.state()) {
            let out = joining.machine.log_grew(state);
            self.carry_newcomer(out).await;
        }
    }

    /// The log as it is now, to the handshakes and the core.
    pub(super) async fn publish(&mut self) {
        self.now.send_replace(TrustNow {
            log: Arc::new(self.kept.log.clone()),
        });
        let state = self.state();
        let told = Mail::Input(Input::TrustChanged(Box::new(state)));
        drop(self.mailbox.send(told).await);
    }
}

/// The devices whose roles end as the log goes from `last` to `now`: each one it holds removed,
/// and each one held or removed before that is not in it by the same entry now. A device `last`
/// did not hold keeps a line the person wrote ahead; a log dropped (`now` none: started over, or
/// another account's) ends no role, as nothing was removed.
pub(super) fn roles_ended(last: Option<&State>, now: Option<&State>) -> Vec<DeviceId> {
    let Some(now) = now else {
        return Vec::new();
    };
    let mut ended: BTreeSet<KeyId> = now.removed().clone();
    if let Some(last) = last {
        let joined = |id| now.devices().get(id).map(|device| device.added_seq);
        let moved = (last.devices().iter())
            .filter(|(id, device)| joined(id) != Some(device.added_seq))
            .map(|(id, _)| *id);
        ended.extend(moved);
        ended.extend(last.removed());
    }
    (ended.iter())
        .filter_map(|id| DeviceId::try_from(id.to_string()).ok())
        .collect()
}
