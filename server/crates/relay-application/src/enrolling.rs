//! Enrollment over the store (docs/RELAY.md, "Enrollment"): each request a record the store keeps,
//! read, changed by the domain's rules at the wall clock's now, and written back only when the
//! store still holds the revision it was read at; a writer that lost the race reads again. A new
//! request and its count toward the bounds are one write, as a refusal and the request it ends
//! are. Nothing here holds a request in memory, so a restart loses nothing.

use crate::ports::{Appended, Clock, StoreDown, TrustStore};
use relay_domain::{
    Bounds, CancelReason, DeviceId, Ending, EnrollRules, Enrollment, Rid, Stage, StepRefused, Sub,
    Timestamp,
};
use std::sync::Arc;

/// How often a step reads again after losing a race before the store counts as down.
const TRIES: usize = 8;

/// What came of a `req`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Asked {
    /// A new request, kept: answer `held`, then tell the trusted links.
    Kept(Enrollment),
    /// The same request again: answer `held`, then the step N missed.
    Resumed(Enrollment),
    /// Past a bound: answer `cancel limited` with the seconds until one is taken again.
    Limited(u64),
    /// A kept `rid` with other fields, of another device or account: dropped.
    Dropped,
}

/// What came of a step on a kept request.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Changed {
    /// No request by that id.
    Unknown,
    /// Its deadline had come: it ended `timeout` now, and both sides are told.
    Lapsed(Enrollment),
    /// The step was not taken; the request as it is.
    Refused(StepRefused, Enrollment),
    /// The step was taken; the request after it.
    Taken(Enrollment),
}

/// A `cancel`: who sent it, whether the log trusts it, and what it says.
#[derive(Clone, Copy, Debug)]
pub struct Cancelling<'a> {
    /// The device that sent it.
    pub by: &'a DeviceId,
    /// Whether the account's log holds that device.
    pub trusted: bool,
    /// Why.
    pub reason: CancelReason,
}

/// The relay's enrollments.
pub struct Enrolling {
    rules: EnrollRules,
    store: Arc<dyn TrustStore>,
    clock: Arc<dyn Clock>,
}

impl Enrolling {
    /// Enrollments under `rules`, kept in `store`, judged by `clock`.
    #[must_use]
    pub fn new(rules: EnrollRules, store: Arc<dyn TrustStore>, clock: Arc<dyn Clock>) -> Self {
        Self {
            rules,
            store,
            clock,
        }
    }

    /// The rules.
    #[must_use]
    pub const fn rules(&self) -> &EnrollRules {
        &self.rules
    }

    /// Now, on the wall clock the deadlines are moments of.
    #[must_use]
    pub fn now(&self) -> Timestamp {
        self.clock.now()
    }

    /// The pending device `from` of `account` asks with the frame `request`.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot answer.
    pub async fn request(
        &self,
        account: &Sub,
        (rid, from): (Rid, &DeviceId),
        request: &str,
    ) -> Result<Asked, StoreDown> {
        for _ in 0..TRIES {
            let now = self.now();
            if let Some((owner, mut kept)) = self.store.enrollment(&rid).await? {
                if kept.kept_until.has_passed(now)
                    || owner != *account
                    || kept.from != *from
                    || kept.request != request
                {
                    return Ok(Asked::Dropped);
                }
                if kept.lapse(&self.rules, now) && !self.write(account, &mut kept, None).await? {
                    continue;
                }
                return Ok(Asked::Resumed(kept));
            }
            let mut bounds = self.store.bounds(account).await?;
            if let Err(secs) = bounds.admit(&self.rules, from, now) {
                return Ok(Asked::Limited(secs));
            }
            let mut made =
                Enrollment::new(&self.rules, (rid, from.clone()), request.to_owned(), now);
            made.revision = 0;
            if self.write(account, &mut made, Some(bounds)).await? {
                return Ok(Asked::Kept(made));
            }
        }
        Err(StoreDown)
    }

    /// Applies `step` to the request `rid` of `account`, judged at now, and writes what changed.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot answer, or keeps losing the race.
    pub async fn change(
        &self,
        account: &Sub,
        rid: &Rid,
        step: impl Fn(&mut Enrollment, &EnrollRules, Timestamp) -> Result<(), StepRefused>,
    ) -> Result<Changed, StoreDown> {
        self.changed(account, rid, step, |_| false).await
    }

    /// Cancels the request `rid` of `account`, with `online` the trusted devices holding a link
    /// now. Only the request's own device or a trusted one may. The reason is kept as it was sent,
    /// and a refusal counts toward the account's block when a trusted device said it: a new device
    /// that ends its own request refused nobody.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot answer, or keeps losing the race.
    pub async fn cancel(
        &self,
        account: &Sub,
        rid: &Rid,
        cancelling: Cancelling<'_>,
        online: &[DeviceId],
    ) -> Result<Changed, StoreDown> {
        let Cancelling {
            by,
            trusted,
            reason,
        } = cancelling;
        let step = |e: &mut Enrollment, rules: &EnrollRules, now| {
            if !trusted && e.from != *by {
                return Err(StepRefused::Dropped);
            }
            e.cancel(rules, (by, reason), online, now)
        };
        let refusal = |e: &Enrollment| e.from != *by && e.ending.is_some() && reason.is_refusal();
        self.changed(account, rid, step, refusal).await
    }

    /// `change`, a step that `refusal` finds to be one counted toward the account's block.
    async fn changed(
        &self,
        account: &Sub,
        rid: &Rid,
        step: impl Fn(&mut Enrollment, &EnrollRules, Timestamp) -> Result<(), StepRefused>,
        refusal: impl Fn(&Enrollment) -> bool,
    ) -> Result<Changed, StoreDown> {
        for _ in 0..TRIES {
            let now = self.now();
            let Some((owner, mut kept)) = self.store.enrollment(rid).await? else {
                return Ok(Changed::Unknown);
            };
            if owner != *account || kept.kept_until.has_passed(now) {
                return Ok(Changed::Unknown);
            }
            if kept.lapse(&self.rules, now) {
                if self.write(account, &mut kept, None).await? {
                    return Ok(Changed::Lapsed(kept));
                }
                continue;
            }
            let before = kept.clone();
            if let Err(refused) = step(&mut kept, &self.rules, now) {
                return Ok(Changed::Refused(refused, kept));
            }
            if kept == before {
                return Ok(Changed::Taken(kept));
            }
            let bounds = if refusal(&kept) {
                let mut bounds = self.store.bounds(account).await?;
                bounds.refusal(&self.rules, now);
                Some(bounds)
            } else {
                None
            };
            if self.write(account, &mut kept, bounds).await? {
                return Ok(Changed::Taken(kept));
            }
        }
        Err(StoreDown)
    }

    /// The requests of `account` waiting for an accept that `to` may answer: live, not its own,
    /// not one it declined.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot answer.
    pub async fn waiting(
        &self,
        account: &Sub,
        to: &DeviceId,
    ) -> Result<Vec<Enrollment>, StoreDown> {
        let now = self.now();
        let all = self.store.enrollments(account, now).await?;
        Ok(all
            .into_iter()
            .filter(|e| {
                !e.kept_until.has_passed(now)
                    && e.ending.is_none()
                    && e.stage == Stage::Waiting
                    && !e.deadline().has_passed(now)
            })
            .filter(|e| e.from != *to && !e.declined.contains(to))
            .collect())
    }

    /// The live requests of `account` that `by` accepted and N revealed: their `rev` is `by`'s.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot answer.
    pub async fn revealed_to(
        &self,
        account: &Sub,
        by: &DeviceId,
    ) -> Result<Vec<Enrollment>, StoreDown> {
        let now = self.now();
        let all = self.store.enrollments(account, now).await?;
        Ok(all
            .into_iter()
            .filter(|e| {
                !e.kept_until.has_passed(now)
                    && e.finishable_by(by)
                    && !e.deadline().has_passed(now)
            })
            .collect())
    }

    /// Ends `approver_gone` every live request of `account` that `removed` accepted: those ended.
    ///
    /// # Errors
    /// `StoreDown` when the store cannot answer.
    pub async fn approver_gone(
        &self,
        account: &Sub,
        removed: &DeviceId,
    ) -> Result<Vec<Enrollment>, StoreDown> {
        let now = self.now();
        let mut ended = Vec::new();
        for kept in self.store.enrollments(account, now).await? {
            if kept.kept_until.has_passed(now)
                || kept.ending.is_some()
                || kept.accepter() != Some(removed)
            {
                continue;
            }
            let gone = |e: &mut Enrollment, rules: &EnrollRules, now| {
                e.end(rules, Ending::Cancelled(CancelReason::ApproverGone), now);
                Ok(())
            };
            if let Changed::Taken(e) = self.change(account, &kept.rid, gone).await? {
                ended.push(e);
            }
        }
        Ok(ended)
    }

    /// `kept` moved to its next revision and written, with `bounds` likewise; whether it was
    /// written (else the caller reads again).
    async fn write(
        &self,
        account: &Sub,
        kept: &mut Enrollment,
        bounds: Option<Bounds>,
    ) -> Result<bool, StoreDown> {
        kept.revision = kept.revision.saturating_add(1);
        let bounds = bounds.map(|mut b| {
            b.revision = b.revision.saturating_add(1);
            b
        });
        let written = self
            .store
            .put_enrollment(account, kept, bounds.as_ref())
            .await?;
        Ok(written == Appended::Written)
    }
}

#[cfg(test)]
#[path = "enrolling_tests.rs"]
mod tests;
