//! Enrollment of a new device (docs/RELAY.md, "Enrollment"): one request as the relay keeps it,
//! and the rules of its steps. A request is a record, not a socket: the new device (N) that asked,
//! the `req` as the relay passes it, its stage, the one trusted device (A) that accepted and its
//! `acc`, N's `rev`, two deadlines as moments of the wall clock, the trusted devices that declined
//! it, how it ended, and a revision the store compares on every write. Each step is a change of
//! the record judged at `now`; a deadline that has come ends it (`timeout`) before any step is
//! judged, so no timer is needed to keep it honest. The relay never sees the code.

use crate::{DeviceId, Span, Timestamp};
use alloc::string::String;
use alloc::vec::Vec;

/// A request's id: 16 random bytes the new device chose.
pub type Rid = [u8; 16];

/// Why an enrollment ended without `done`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CancelReason {
    /// A person on a trusted device said no.
    Denied,
    /// The code typed on the trusted device was not the one shown.
    Mismatch,
    /// The new device's key did not match its commitment.
    Commitment,
    /// A deadline came.
    Timeout,
    /// Another trusted device accepted the request first.
    Accepted,
    /// The account or the device asked too often, or is blocked.
    Limited,
    /// A person on either side stopped it.
    User,
    /// The device that accepted can no longer finish.
    ApproverGone,
    /// A trusted device cannot take requests now.
    Unavailable,
    /// A trusted device is in another enrollment now.
    Busy,
    /// The add posted for the request was refused by the log.
    TrustConflict,
}

impl CancelReason {
    const ALL: [Self; 11] = [
        Self::Denied,
        Self::Mismatch,
        Self::Commitment,
        Self::Timeout,
        Self::Accepted,
        Self::Limited,
        Self::User,
        Self::ApproverGone,
        Self::Unavailable,
        Self::Busy,
        Self::TrustConflict,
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
            Self::ApproverGone => "approver_gone",
            Self::Unavailable => "unavailable",
            Self::Busy => "busy",
            Self::TrustConflict => "trust_conflict",
        }
    }

    /// The reason a frame names.
    #[must_use]
    pub fn parse(label: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|reason| reason.label() == label)
    }

    /// Whether it counts toward blocking the account's requests.
    #[must_use]
    pub const fn is_refusal(self) -> bool {
        match self {
            Self::Denied | Self::Mismatch | Self::Commitment => true,
            Self::Timeout
            | Self::Accepted
            | Self::Limited
            | Self::User
            | Self::ApproverGone
            | Self::Unavailable
            | Self::Busy
            | Self::TrustConflict => false,
        }
    }

    /// Whether a trusted device declines with it for itself alone, before any accept.
    #[must_use]
    pub const fn is_decline(self) -> bool {
        matches!(self, Self::Unavailable | Self::Busy)
    }
}

/// The bounds of enrollment (docs/RELAY.md, "Configuration").
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct EnrollRules {
    /// How long a request lives.
    pub request_ttl: Span,
    /// The window requests and refusals are counted in.
    pub window: Span,
    /// How long refusals block an account's requests.
    pub block: Span,
    /// New requests an account may make in a window.
    pub requests_most: usize,
    /// New requests one device may make in a window.
    pub requests_per_device_most: usize,
    /// Refusals in a window that block the account.
    pub refusals_most: usize,
    /// How long N has to reveal its key after a device accepted its request.
    pub reveal: Span,
    /// How long an ended request's outcome is kept for an N that comes back.
    pub outcome: Span,
}

/// The moment `span` after `at`, a part of a second counted whole.
#[must_use]
pub const fn later(at: Timestamp, span: Span) -> Timestamp {
    Timestamp::from_secs(at.secs().saturating_add(span.millis().div_ceil(1000)))
}

/// Where a request stands.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Stage {
    /// No trusted device accepted it yet.
    Waiting,
    /// One did (`acc`); N's `rev` is due.
    Accepted,
    /// N revealed its key to that one device.
    Revealed,
}

impl Stage {
    /// The stage a `held` frame or the store names.
    #[must_use]
    pub fn parse(label: &str) -> Option<Self> {
        [Self::Waiting, Self::Accepted, Self::Revealed]
            .into_iter()
            .find(|stage| stage.label() == label)
    }

    /// The stage as `held` names it.
    #[must_use]
    pub const fn label(self) -> &'static str {
        match self {
            Self::Waiting => "waiting",
            Self::Accepted => "accepted",
            Self::Revealed => "revealed",
        }
    }
}

/// How a request ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ending {
    /// A added N at this `seq` of the log.
    Done(u64),
    /// It was cancelled, for this reason.
    Cancelled(CancelReason),
}

/// A step the record does not take: dropped, or answered to its sender with a cancel.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum StepRefused {
    /// Not the sender's to send now: dropped.
    Dropped,
    /// Answered to the sender with `cancel` for this reason.
    Answered(CancelReason),
}

/// One request, as the store keeps it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Enrollment {
    /// Its id.
    pub rid: Rid,
    /// N, the device that asked.
    pub from: DeviceId,
    /// The `req` frame as the relay passes it (with `from`).
    pub request: String,
    /// Where it stands.
    pub stage: Stage,
    /// The device that accepted it, and its `acc` frame.
    pub accepted: Option<(DeviceId, String)>,
    /// N's `rev` frame.
    pub revealed: Option<String>,
    /// When the request ends unless done.
    pub expires: Timestamp,
    /// When N's `rev` is due, once accepted.
    pub reveal_by: Option<Timestamp>,
    /// The trusted devices that declined it (`busy`, `unavailable`).
    pub declined: Vec<DeviceId>,
    /// How it ended, if it did.
    pub ending: Option<Ending>,
    /// When the store may forget it.
    pub kept_until: Timestamp,
    /// The write it is at: 1 when made, one more each write.
    pub revision: u64,
}

impl Enrollment {
    /// The request `rid` N `from` made at `now` with the frame `request`.
    #[must_use]
    pub fn new(
        rules: &EnrollRules,
        (rid, from): (Rid, DeviceId),
        request: String,
        now: Timestamp,
    ) -> Self {
        let expires = later(now, rules.request_ttl);
        Self {
            rid,
            from,
            request,
            stage: Stage::Waiting,
            accepted: None,
            revealed: None,
            expires,
            reveal_by: None,
            declined: Vec::new(),
            ending: None,
            kept_until: later(expires, rules.outcome),
            revision: 1,
        }
    }

    /// The device that accepted it.
    #[must_use]
    pub fn accepter(&self) -> Option<&DeviceId> {
        self.accepted.as_ref().map(|(device, _)| device)
    }

    /// The deadline that applies now: the reveal's while N's `rev` is due, else the request's.
    /// Once N revealed, the person typing the code has the rest of the request's time.
    #[must_use]
    pub fn deadline(&self) -> Timestamp {
        match (self.stage, self.reveal_by) {
            (Stage::Accepted, Some(by)) => by.min(self.expires),
            (Stage::Waiting | Stage::Accepted | Stage::Revealed, _) => self.expires,
        }
    }

    /// Ends it `timeout` when its deadline has come at `now`; whether it ended now.
    pub fn lapse(&mut self, rules: &EnrollRules, now: Timestamp) -> bool {
        let late = self.ending.is_none() && self.deadline().has_passed(now);
        if late {
            self.end(rules, Ending::Cancelled(CancelReason::Timeout), now);
        }
        late
    }

    /// Ends it with `ending` at `now`; kept `outcome` after.
    pub fn end(&mut self, rules: &EnrollRules, ending: Ending, now: Timestamp) {
        self.ending = Some(ending);
        self.kept_until = later(now, rules.outcome);
    }

    /// The trusted device `by` accepts with the frame `acc`.
    ///
    /// # Errors
    /// `cancel timeout` for an ended request, `cancel accepted` for a taken one; N's own is dropped.
    pub fn accept(
        &mut self,
        rules: &EnrollRules,
        (by, acc): (&DeviceId, String),
        now: Timestamp,
    ) -> Result<(), StepRefused> {
        if *by == self.from {
            return Err(StepRefused::Dropped);
        }
        if self.ending.is_some() {
            return Err(StepRefused::Answered(CancelReason::Timeout));
        }
        if self.stage != Stage::Waiting {
            return Err(StepRefused::Answered(CancelReason::Accepted));
        }
        self.stage = Stage::Accepted;
        self.accepted = Some((by.clone(), acc));
        self.reveal_by = Some(later(now, rules.reveal).min(self.expires));
        Ok(())
    }

    /// N reveals its key with the frame `rev`.
    ///
    /// # Errors
    /// Dropped unless N sends it, after an accept, before it ended.
    pub fn reveal(&mut self, from: &DeviceId, rev: String) -> Result<(), StepRefused> {
        if *from != self.from || self.ending.is_some() || self.stage != Stage::Accepted {
            return Err(StepRefused::Dropped);
        }
        self.stage = Stage::Revealed;
        self.revealed = Some(rev);
        Ok(())
    }

    /// Whether `by` may finish it now: it accepted and N revealed, and it is live.
    #[must_use]
    pub fn finishable_by(&self, by: &DeviceId) -> bool {
        self.ending.is_none() && self.stage == Stage::Revealed && self.accepter() == Some(by)
    }

    /// `by` cancels it for `reason`, with `online` the trusted devices holding a link now.
    ///
    /// # Errors
    /// Dropped when the sender has no part in it now, or it ended.
    pub fn cancel(
        &mut self,
        rules: &EnrollRules,
        (by, reason): (&DeviceId, CancelReason),
        online: &[DeviceId],
        now: Timestamp,
    ) -> Result<(), StepRefused> {
        if self.ending.is_some() {
            return Err(StepRefused::Dropped);
        }
        let ends = if *by == self.from || self.accepter() == Some(by) {
            true
        } else if self.stage != Stage::Waiting {
            false
        } else if reason.is_decline() {
            if !self.declined.contains(by) {
                self.declined.push(by.clone());
            }
            online
                .iter()
                .filter(|d| **d != self.from)
                .all(|d| self.declined.contains(d))
        } else {
            true
        };
        if !ends {
            return if reason.is_decline() {
                Ok(())
            } else {
                Err(StepRefused::Dropped)
            };
        }
        self.end(rules, Ending::Cancelled(reason), now);
        Ok(())
    }
}

#[cfg(test)]
#[path = "enroll_tests.rs"]
pub(crate) mod tests;
