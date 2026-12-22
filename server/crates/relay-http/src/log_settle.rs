//! `POST /v1/log` naming a request (docs/RELAY.md, "Enrollment", the add and the outcome are one
//! write): the entry is taken only when it adds the request's new device, its signer is the device
//! that accepted, the new device revealed and the request is live, and the entry and the request's
//! `done` are written in one transaction. The new device is then sent `done`. A request that
//! changed meanwhile is `400 enrollment`, and one past its deadline is ended `timeout` on both
//! sides with it; an entry the log refuses from the accepter ends the request `trust_conflict` on
//! both sides.

use crate::enroll_tell::{outcome_frame, tell_end, to_device};
use crate::log::{created, not_taken};
use crate::relay::Relay;
use crate::trust;
use crate::upgrade::status;
use axum::body::Body;
use axum::http::{Response, StatusCode};
use relay_application::{Changed, NotTaken};
use relay_domain::{CancelReason, Change, DeviceId, Ending, Entry, Rid, Sub};

/// Takes `entry` into `account`'s log as the add that finishes the request `rid`.
pub(crate) async fn append(
    relay: &Relay,
    account: &Sub,
    entry: &[u8],
    rid: &Rid,
) -> Response<Body> {
    let kept = match relay.trust.store().enrollment(rid).await {
        Ok(found) => found.filter(|(owner, _)| owner == account).map(|(_, e)| e),
        Err(_down) => return status(StatusCode::SERVICE_UNAVAILABLE),
    };
    let accepter = kept.as_ref().and_then(|e| e.accepter().cloned());
    let (rules, now) = (*relay.enrolling.rules(), relay.enrolling.now());
    let settled = |change: &Change, signer: &DeviceId, seq: u64| {
        let mut e = kept?;
        let adds = matches!(change, Change::Added { device, .. } if device.device() == e.from);
        if !adds || !e.finishable_by(signer) || e.deadline().has_passed(now) {
            return None;
        }
        e.end(&rules, Ending::Done(seq), now);
        e.revision = e.revision.saturating_add(1);
        Some(e)
    };
    match relay.trust.append_settled(account, entry, settled).await {
        Ok((taken, done)) => {
            trust::taken(relay, account, &taken).await;
            if let Some(frame) = outcome_frame(&done) {
                to_device(relay, &done.from, frame);
            }
            created(&taken.state)
        }
        Err(why) => {
            refused(relay, (account, rid), (entry, accepter.as_ref()), why).await;
            not_taken(why)
        }
    }
}

/// An add refused because the request was no longer live: one whose deadline came is ended
/// `timeout` now and both sides told, as any step past its time is, so the new device does not
/// go on showing a code nobody can type. One that ended otherwise, or is gone, was told already.
async fn lapsed(relay: &Relay, account: &Sub, rid: &Rid) {
    let judged = relay.enrolling.change(account, rid, |_, _, _| {
        Err(relay_domain::StepRefused::Dropped)
    });
    let Ok(Changed::Lapsed(e)) = judged.await else {
        return;
    };
    if let Ok(state) = trust::state(relay, account).await {
        tell_end(relay, &state, account, &e, None);
    }
}

/// What an add that was not taken does to its request: one no longer live is judged again, one the
/// log refused ends it when it came from the device that accepted.
async fn refused(
    relay: &Relay,
    (account, rid): (&Sub, &Rid),
    (entry, accepter): (&[u8], Option<&DeviceId>),
    why: NotTaken,
) {
    match why {
        NotTaken::Enrollment => lapsed(relay, account, rid).await,
        NotTaken::Refused(_) | NotTaken::Expired => {
            let signer = Entry::parse(entry)
                .ok()
                .map(|e| e.unsigned().signer.device());
            if signer.is_some() && signer.as_ref() == accepter {
                conflict(relay, account, rid).await;
            }
        }
        NotTaken::Conflict { .. } | NotTaken::Down => {}
    }
}

/// Ends the request `rid` `trust_conflict` and tells both sides.
async fn conflict(relay: &Relay, account: &Sub, rid: &Rid) {
    let end = |e: &mut relay_domain::Enrollment, rules: &relay_domain::EnrollRules, now| {
        if e.ending.is_some() {
            return Err(relay_domain::StepRefused::Dropped);
        }
        e.end(rules, Ending::Cancelled(CancelReason::TrustConflict), now);
        Ok(())
    };
    let Ok(Changed::Taken(e)) = relay.enrolling.change(account, rid, end).await else {
        return;
    };
    if let Ok(state) = trust::state(relay, account).await {
        tell_end(relay, &state, account, &e, None);
    }
}
