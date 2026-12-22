//! Enrolments as the relay keeps them, not the sockets they travel on (`docs/link.md`,
//! "Enrolment"). As an approver: a request is answered by its `rid` once, whether it came by the
//! relay's replay when the link came up or by its broadcast; one this machine cannot take is
//! declined for itself (`busy`, `unavailable`), which leaves it to the account's other devices.
//! Each answer is one chance for a relay in the middle to meet the code a person reads, so this
//! machine gives few of them in the time an enrolment may take, however each request ends.
//! As the newcomer: the identical request is said again once the link is back, never a new one
//! while it lives; a `limited` end's wait is kept for `trust/state` (`joinRetryAt`); and a
//! request is ended only by saying so (`user`), since a socket going no longer cancels one.

use localixd_contracts::time::{Now, Timestamp};
use localixd_e2e::KeyPair;
use localixd_trust::enroll::{Approver, Out, WHOLE};
use localixd_trust::frames::{Frame, Reason, Request};
use localixd_trust::sas::Rid;
use localixd_trust::{KeyId, State};

use super::enrol::approver_note;
use super::keeper::Keeper;
use crate::clock::unix_millis;

/// The most requests of other devices held at once; past it this machine says it is busy.
const MOST_REQUESTS: usize = 16;
/// The most requests answered with this machine's key within an enrolment's whole time
/// (`docs/trust.md`, "Enrolment").
const ANSWERS_MOST: usize = 8;
/// The most requests remembered as answered here, so a replayed one is not taken again.
const ANSWERED_MOST: usize = 64;

impl Keeper {
    /// A request the relay forwarded, from the device it proved `from`: held for a person, or
    /// declined for this machine alone; never one of this machine's own, nor one answered.
    pub(super) async fn requested(&mut self, now: Now, request: Request, from: Option<KeyId>) {
        let Some(from) = from.filter(|from| *from != self.own) else {
            return;
        };
        let rid = request.rid;
        if self.approvers.contains_key(&rid) || self.answered.contains(&rid) {
            return;
        }
        let log = (self.kept.log.state()).map(State::log);
        let spent = self.answers_spent(now);
        let reason = match log {
            Some(_) if !self.member() || self.kept.problem.is_some() => Reason::Unavailable,
            None => Reason::Unavailable,
            Some(_) if spent || self.approvers.len() >= MOST_REQUESTS => Reason::Busy,
            Some(log) => {
                // A request whose sender is not its own key is the relay's lie: dropped.
                if let Some(approver) = Approver::heard(now, request, from, log) {
                    let note = approver_note(&approver, None);
                    self.approvers.insert(rid, approver);
                    self.note(note).await;
                }
                return;
            }
        };
        self.answered(rid);
        let declined = Frame::Cancel { rid, reason };
        self.link.say(declined.write()).await;
    }

    /// Whether this machine gave every answer it gives within [`WHOLE`] of `now`. An answer is
    /// forgotten by its age, or as an approval adds a device (`carry_approver`); never as its
    /// request ends otherwise, which the relay can bring about.
    fn answers_spent(&mut self, now: Now) -> bool {
        while (self.answers.front()).is_some_and(|given| now >= given.after(WHOLE)) {
            self.answers.pop_front();
        }
        self.answers.len() >= ANSWERS_MOST
    }

    /// A person looks at the requests: `rid`, when not answered yet, is answered now with a key
    /// of its own, or declined as `busy` once the answers are spent.
    pub(super) async fn shown(&mut self, now: Now, rid: Rid) {
        let waits = (self.approvers.get(&rid)).is_some_and(|a| !a.accepted() && !a.ended());
        if !waits {
            return;
        }
        if self.answers_spent(now) {
            let reason = Reason::Busy;
            self.link.say(Frame::Cancel { rid, reason }.write()).await;
            self.carry_approver(rid, vec![Out::Ended(reason)]).await;
            return;
        }
        let Ok(ephemeral) = KeyPair::generate() else {
            return;
        };
        if let Some(approver) = self.approvers.get_mut(&rid) {
            let out = approver.shown(now, &self.device, ephemeral);
            self.answers.push_back(now);
            self.carry_approver(rid, out).await;
        }
    }

    /// `rid` was answered here, or ended: a replay of it is not taken again.
    pub(super) fn answered(&mut self, rid: Rid) {
        if self.answered.len() >= ANSWERED_MOST {
            self.answered.pop_front();
        }
        self.answered.push_back(rid);
    }

    /// The link is up again: this machine's request, while it waits, is said again as it was.
    pub(super) async fn resume(&mut self) {
        let again = (self.joining.as_ref()).and_then(|joining| joining.machine.resume());
        if let Some(again) = again {
            self.carry_newcomer(vec![again]).await;
        }
    }

    /// The sign-in changed: this machine's request is cancelled by its person (`user`), a
    /// request it accepted is given up (`approver_gone`), one it held unanswered declined
    /// (`unavailable`), each said while the link still carries it.
    pub(super) async fn forsake(&mut self) {
        if let Some(joining) = self.joining.as_mut() {
            let out = joining.machine.cancel();
            self.carry_newcomer(out).await;
        }
        for (rid, mut approver) in std::mem::take(&mut self.approvers) {
            // One that accepted gives the request up; one held unanswered declines it.
            let reason = if approver.accepted() {
                drop(approver.lost());
                Reason::ApproverGone
            } else {
                Reason::Unavailable
            };
            self.link.say(Frame::Cancel { rid, reason }.write()).await;
        }
        self.join_retry_at = None;
    }

    /// This machine's request ended `limited`: the relay takes one again `wait_ms` from now.
    pub(super) fn limited(&mut self, wait_ms: u64) {
        let at = unix_millis().saturating_add(wait_ms);
        self.join_retry_at = Timestamp::from_unix_millis(at);
    }

    /// When the relay takes this machine's request again, while that is still to come.
    pub(super) fn retry_at(&self) -> Option<Timestamp> {
        let now = unix_millis();
        (self.join_retry_at.clone()).filter(|at| at.unix_millis().is_some_and(|at| at > now))
    }
}
