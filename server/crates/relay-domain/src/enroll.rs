//! Enrollment of a new device (docs/RELAY.md, "Enrollment"): the relay passes a pending device's
//! request to the account's trusted devices and the steps of the code comparison between the
//! request's device (N) and the one trusted device that accepts it (A). The relay never sees the
//! code; it keeps who may send what to whom, for how long, and how often an account may ask.
//!
//! A request lives `request_ttl` from when it came. An account may make `requests_most` requests
//! in a `window`; `refusals_most` refusals (`denied`, `mismatch`, `commitment`, sent by a trusted
//! device) in a `window` block its requests for `block`. Everything is judged on use: no timer.
//! `P` is what the adapter forwards for a request, kept to replay to a device trusted later.

use crate::{DeviceId, Moment, Span};
use alloc::collections::BTreeMap;
use alloc::vec::Vec;

/// A request's id: 16 random bytes the new device chose.
pub type Rid = [u8; 16];

/// Why an enrollment ended early.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CancelReason {
    /// A person on a trusted device said no.
    Denied,
    /// The code typed on the trusted device was not the one shown.
    Mismatch,
    /// The new device's key did not match its commitment.
    Commitment,
    /// A step came too late.
    Timeout,
    /// Another trusted device accepted the request first.
    Accepted,
    /// The account asked too often, or is blocked.
    Limited,
    /// A person on either side stopped it.
    User,
}

impl CancelReason {
    const ALL: [Self; 7] = [
        Self::Denied,
        Self::Mismatch,
        Self::Commitment,
        Self::Timeout,
        Self::Accepted,
        Self::Limited,
        Self::User,
    ];

    /// The reason as a frame names it.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::Denied => "denied",
            Self::Mismatch => "mismatch",
            Self::Commitment => "commitment",
            Self::Timeout => "timeout",
            Self::Accepted => "accepted",
            Self::Limited => "limited",
            Self::User => "user",
        }
    }

    /// The reason a frame names.
    #[must_use]
    pub fn parse(label: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|reason| reason.label() == label)
    }

    /// Whether it counts toward blocking the account's requests.
    const fn is_refusal(self) -> bool {
        match self {
            Self::Denied | Self::Mismatch | Self::Commitment => true,
            Self::Timeout | Self::Accepted | Self::Limited | Self::User => false,
        }
    }
}

/// The bounds of enrollment.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EnrollRules {
    /// How long a request lives.
    pub request_ttl: Span,
    /// The window requests and refusals are counted in.
    pub window: Span,
    /// How long refusals block an account's requests.
    pub block: Span,
    /// Requests an account may make in a window.
    pub requests_most: usize,
    /// Refusals in a window that block the account.
    pub refusals_most: usize,
    /// How long a page has to reveal its key after a device accepted its request (its one step
    /// taken without a person; docs/RELAY.md, "Pages").
    pub reveal: Span,
}

/// Who a frame goes to.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Target {
    /// One device's link.
    Device(DeviceId),
    /// Every trusted link of the account but this device's, if one is named.
    Trusted(Option<DeviceId>),
}

/// What came of a request.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Asked {
    /// Forward it to every trusted link.
    Forward,
    /// Answer `cancel limited` to the new device.
    Limited,
    /// A request by this id is open already: drop it.
    Duplicate,
}

/// What came of an accept.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Acceptance {
    /// The first: forward it to the new device, and `cancel accepted` to the other trusted links.
    First(DeviceId),
    /// Another device accepted first, or the request is gone: answer the sender with a cancel.
    Refused(CancelReason),
}

/// One open request.
#[derive(Clone, Debug)]
struct Open<P> {
    from: DeviceId,
    at: Moment,
    accepter: Option<DeviceId>,
    request: P,
}

/// One account's enrollments.
#[derive(Clone, Debug)]
pub struct Enrollments<P> {
    open: BTreeMap<Rid, Open<P>>,
    asked: Vec<Moment>,
    refused: Vec<Moment>,
    blocked_until: Option<Moment>,
}

impl<P> Default for Enrollments<P> {
    fn default() -> Self {
        Self {
            open: BTreeMap::new(),
            asked: Vec::new(),
            refused: Vec::new(),
            blocked_until: None,
        }
    }
}

impl<P: Clone> Enrollments<P> {
    /// A pending device `from` asks to be enrolled at `now`.
    pub fn request(
        &mut self,
        rules: &EnrollRules,
        (rid, from): (Rid, DeviceId),
        request: P,
        now: Moment,
    ) -> Asked {
        self.prune(rules, now);
        if self.open.contains_key(&rid) {
            return Asked::Duplicate;
        }
        let blocked = self
            .blocked_until
            .is_some_and(|until| !until.has_passed(now));
        if blocked || self.asked.len() >= rules.requests_most {
            return Asked::Limited;
        }
        self.asked.push(now);
        let open = Open {
            from,
            at: now,
            accepter: None,
            request,
        };
        self.open.insert(rid, open);
        Asked::Forward
    }

    /// The trusted device `by` accepts the request `rid`.
    pub fn accept(
        &mut self,
        rules: &EnrollRules,
        rid: &Rid,
        by: &DeviceId,
        now: Moment,
    ) -> Acceptance {
        self.prune(rules, now);
        let Some(open) = self.open.get_mut(rid) else {
            return Acceptance::Refused(CancelReason::Timeout);
        };
        if open.accepter.is_some() {
            return Acceptance::Refused(CancelReason::Accepted);
        }
        open.accepter = Some(by.clone());
        Acceptance::First(open.from.clone())
    }

    /// The new device `from` reveals its key: to the accepter, when `from` asked and one accepted.
    pub fn reveal(
        &mut self,
        rules: &EnrollRules,
        rid: &Rid,
        from: &DeviceId,
        now: Moment,
    ) -> Option<DeviceId> {
        self.prune(rules, now);
        let open = self.open.get(rid).filter(|open| open.from == *from)?;
        open.accepter.clone()
    }

    /// The accepter `by` added the new device: to the new device, and the request ends.
    pub fn done(
        &mut self,
        rules: &EnrollRules,
        rid: &Rid,
        by: &DeviceId,
        now: Moment,
    ) -> Option<DeviceId> {
        self.prune(rules, now);
        let open = self
            .open
            .get(rid)
            .filter(|open| open.accepter.as_ref() == Some(by))?;
        let to = open.from.clone();
        self.open.remove(rid);
        Some(to)
    }

    /// `from` cancels `rid` for `reason`: who hears of it, and the request ends. The new device's
    /// cancel goes to the accepter, or to every trusted link before one accepted; a trusted
    /// device's goes to the new device (and the other trusted links before an accept), and counts
    /// toward the block when it is a refusal.
    pub fn cancel(
        &mut self,
        rules: &EnrollRules,
        (rid, from): (&Rid, &DeviceId),
        reason: CancelReason,
        now: Moment,
    ) -> Vec<Target> {
        self.prune(rules, now);
        let Some(open) = self.open.get(rid) else {
            return Vec::new();
        };
        let (asker, accepter) = (open.from.clone(), open.accepter.clone());
        let targets = if asker == *from {
            Vec::from([accepter.map_or(Target::Trusted(None), Target::Device)])
        } else if accepter.as_ref().is_none_or(|accepter| accepter == from) {
            self.count_refusal(rules, reason, now);
            let others = accepter
                .is_none()
                .then(|| Target::Trusted(Some(from.clone())));
            [Some(Target::Device(asker)), others]
                .into_iter()
                .flatten()
                .collect()
        } else {
            return Vec::new();
        };
        self.open.remove(rid);
        targets
    }

    /// The requests still open and not yet accepted, for the device `to`, trusted after they
    /// came: its own requests are not its to answer.
    pub fn waiting(&mut self, rules: &EnrollRules, to: &DeviceId, now: Moment) -> Vec<P> {
        self.prune(rules, now);
        let waiting = self
            .open
            .values()
            .filter(|open| open.accepter.is_none() && open.from != *to);
        waiting.map(|open| open.request.clone()).collect()
    }

    /// Whether nothing is left to remember, so the account's entry can go.
    #[must_use]
    pub fn is_idle(&self) -> bool {
        self.open.is_empty()
            && self.asked.is_empty()
            && self.refused.is_empty()
            && self.blocked_until.is_none()
    }

    fn count_refusal(&mut self, rules: &EnrollRules, reason: CancelReason, now: Moment) {
        if !reason.is_refusal() {
            return;
        }
        self.refused.push(now);
        if self.refused.len() >= rules.refusals_most {
            self.blocked_until = Some(now.after(rules.block));
            self.refused.clear();
        }
    }

    /// Forgets what is past at `now`.
    fn prune(&mut self, rules: &EnrollRules, now: Moment) {
        let within = |at: &Moment| !at.after(rules.window).has_passed(now);
        self.asked.retain(within);
        self.refused.retain(within);
        self.open
            .retain(|_rid, open| !open.at.after(rules.request_ttl).has_passed(now));
        if self
            .blocked_until
            .is_some_and(|until| until.has_passed(now))
        {
            self.blocked_until = None;
        }
    }
}

#[cfg(test)]
#[path = "enroll_tests.rs"]
mod tests;
