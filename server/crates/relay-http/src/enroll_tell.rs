//! Who hears what of a kept enrollment (docs/RELAY.md, "Enrollment"): a frame for one device goes
//! to its link, or to its page's enrolment socket; a request's end goes to each side that has a
//! part in it; a trusted device that links or is newly trusted is sent the requests waiting for it
//! and N's `rev` of a request it accepted; a request's state is told to N as `held` and the step it
//! missed. Every frame is queued as the links' are: a full queue drops it, and the device asks
//! again by its next step.

use crate::relay::Relay;
use crate::trust::tell;
use relay_domain::{CancelReason, DeviceId, Ending, Enrollment, LogState, Sub, Timestamp};
use relay_wire::{Step, cancel_frame, enroll_frame, held_frame};

/// Passes `frame` to `device`'s link, or to its page's enrolment socket, when it holds one.
pub(crate) fn to_device(relay: &Relay, device: &DeviceId, frame: String) {
    let link = relay.presence.link_of(device);
    if let Some(link) = link.or_else(|| relay.page_sockets.of(device)) {
        tell(&link, frame);
    }
}

/// Passes `frame` to every trusted link of `account` but those of `except`.
pub(crate) fn to_trusted(
    relay: &Relay,
    state: &LogState,
    account: &Sub,
    except: &[&DeviceId],
    frame: &str,
) {
    for (device, link) in relay.presence.links_of(account) {
        if state.trusts(&device) && !except.contains(&&device) {
            tell(&link, frame.to_owned());
        }
    }
}

/// The trusted devices of `account` holding a link now.
pub(crate) fn online(relay: &Relay, state: &LogState, account: &Sub) -> Vec<DeviceId> {
    let links = relay.presence.links_of(account).into_iter();
    links
        .map(|(device, _)| device)
        .filter(|d| state.trusts(d))
        .collect()
}

/// The frame of how `e` ended: `done` with its `seq`, or `cancel` with its reason.
pub(crate) fn outcome_frame(e: &Enrollment) -> Option<String> {
    match e.ending? {
        Ending::Done(seq) => Some(enroll_frame(&Step::Done { rid: e.rid, seq }, &e.from)),
        Ending::Cancelled(reason) => Some(cancel_frame(&e.rid, reason)),
    }
}

/// Tells the sides of `e`, which just ended, how: N, and A or (before an accept) every trusted
/// link; never `by`, the device whose step ended it, which knows.
pub(crate) fn tell_end(
    relay: &Relay,
    state: &LogState,
    account: &Sub,
    e: &Enrollment,
    by: Option<&DeviceId>,
) {
    let Some(frame) = outcome_frame(e) else {
        return;
    };
    if by != Some(&e.from) {
        to_device(relay, &e.from, frame.clone());
    }
    if matches!(e.ending, Some(Ending::Done(_))) {
        return;
    }
    match e.accepter() {
        Some(a) if by != Some(a) => to_device(relay, a, frame),
        Some(_) => {}
        None => {
            let except: Vec<&DeviceId> = [Some(&e.from), by].into_iter().flatten().collect();
            to_trusted(relay, state, account, &except, &frame);
        }
    }
}

/// The milliseconds `e` has left at `now`: none once it ended.
pub(crate) fn left_ms(e: &Enrollment, now: Timestamp) -> u64 {
    if e.ending.is_some() {
        return 0;
    }
    e.deadline()
        .secs()
        .saturating_sub(now.secs())
        .saturating_mul(1000)
}

/// Tells N where `e` stands (`held`), then the step it missed: the `acc`, or the outcome.
pub(crate) fn tell_held(relay: &Relay, e: &Enrollment, now: Timestamp) {
    to_device(relay, &e.from, held_frame(&e.rid, e.stage, left_ms(e, now)));
    let missed = outcome_frame(e).or_else(|| e.accepted.as_ref().map(|(_, acc)| acc.clone()));
    if let Some(frame) = missed {
        to_device(relay, &e.from, frame);
    }
}

/// Sends the trusted `device` of `account` the requests waiting for it and N's `rev` of each
/// request it accepted; a store that does not answer sends nothing, and the device hears of the
/// requests from their next step.
pub(crate) async fn replay(relay: &Relay, account: &Sub, device: &DeviceId) {
    let enrolling = &relay.enrolling;
    if let Ok(waiting) = enrolling.waiting(account, device).await {
        for e in waiting {
            to_device(relay, device, e.request);
        }
    }
    if let Ok(revealed) = enrolling.revealed_to(account, device).await {
        for rev in revealed.into_iter().filter_map(|e| e.revealed) {
            to_device(relay, device, rev);
        }
    }
}

/// Ends `approver_gone` what the removed `device` accepted, and tells each N.
pub(crate) async fn approver_gone(relay: &Relay, account: &Sub, device: &DeviceId) {
    if let Ok(ended) = relay.enrolling.approver_gone(account, device).await {
        for e in ended {
            to_device(
                relay,
                &e.from,
                cancel_frame(&e.rid, CancelReason::ApproverGone),
            );
        }
    }
}
