//! What a device's link says (docs/RELAY.md, "Token renewal", "Enrollment", "Guests"): the
//! invites it holds for guests (`guest.rs`); `auth`, a newer token, answered `authOk` and moving
//! the device's deadline, or ending the link `4401 token`; and the steps of an enrollment, each a
//! change of the request the store keeps (`relay_application::Enrolling`): the new device (pending)
//! sends `req` and `rev`, the account's trusted devices `acc` and `done`, either `cancel`. A request
//! must name the key its link proved; an accept must name the accepting link's own device. A step
//! its sender may not send is dropped; the relay passes steps on and never judges a code. A page
//! enrols on its own socket (`page_enroll.rs`) through the same steps; who hears what is
//! `enroll_tell.rs`'s.

use crate::enroll_tell::{online, tell_end, tell_held, to_device, to_trusted};
use crate::relay::{Relay, Who};
use crate::socket::Step as Act;
use crate::trust::state;
use relay_application::{Asked, Changed};
use relay_domain::{
    CancelReason, Close, ConnId, DeviceId, Ending, LogState, Rid, Stage, StepRefused,
};
use relay_wire::{
    LinkFrame, Request, Step, auth_ok_frame, cancel_frame, enroll_frame, held_frame, limited_frame,
    read_link_frame, read_pairing,
};
use tokio_tungstenite::tungstenite::Message;

/// What the link does about a text frame from its device.
pub(crate) async fn on_text(relay: &Relay, (who, conn): (&Who, ConnId), text: &str) -> Act {
    if let Some(pairing) = read_pairing(text) {
        return crate::guest::on_pairing(relay, who, pairing);
    }
    match read_link_frame(text) {
        Some(LinkFrame::Auth(token)) => renew(relay, (who, conn), &token).await,
        Some(LinkFrame::Enroll(step)) => match pass(relay, who, &step).await {
            Ok(_taken) => Act::Nothing,
            Err(why) => Act::End(why),
        },
        None => Act::Nothing,
    }
}

/// Passes on a step of `who`'s device, from its link or its page's socket: whether it was its
/// to send (a page's socket closes `4400` when not), or why the socket ends.
pub(crate) async fn pass(relay: &Relay, who: &Who, step: &Step) -> Result<bool, Close> {
    let state = state(relay, &who.proven.account).await?;
    let sender = Sender {
        relay,
        who,
        trusted: state.trusts(&who.proven.device),
        state: &state,
    };
    sender.step(step).await.map_err(|_down| Close::Unavailable)
}

/// A newer token for the link.
async fn renew(relay: &Relay, (who, conn): (&Who, ConnId), token: &str) -> Act {
    match relay.gate.renew(token, &who.admitted).await {
        Ok(exp) => {
            let (account, device) = (&who.proven.account, &who.proven.device);
            relay.fates.linked(account, device, conn, exp);
            Act::Send(Message::text(auth_ok_frame(exp)))
        }
        Err(_refused) => Act::End(Close::Token),
    }
}

/// The store did not answer.
struct Down;

/// The device sending a step: trusted by the log, or pending.
struct Sender<'a> {
    relay: &'a Relay,
    who: &'a Who,
    trusted: bool,
    state: &'a LogState,
}

impl Sender<'_> {
    /// Passes `step` on; whether it was the sender's to send.
    async fn step(&self, step: &Step) -> Result<bool, Down> {
        let frame = enroll_frame(step, self.me());
        match step {
            Step::Request(request) => self.request(request, &frame).await,
            Step::Accept { rid, signer, .. } => self.accept(rid, signer, frame).await,
            Step::Reveal { rid, .. } => self.reveal(rid, frame).await,
            Step::Done { rid, seq } => self.done(rid, *seq).await,
            Step::Cancel { rid, reason } => self.cancel(rid, *reason).await,
        }
    }

    /// A pending device asks, with the key its link proved: kept and told `held`, then the
    /// trusted links hear of it; asked again, told where it stands.
    async fn request(&self, request: &Request, frame: &str) -> Result<bool, Down> {
        if self.trusted || request.sign_pub != self.who.proven.key {
            return Ok(false);
        }
        let asked = self
            .relay
            .enrolling
            .request(self.account(), (request.rid, self.me()), frame);
        let now = self.relay.enrolling.now();
        match asked.await.map_err(|_down| Down)? {
            Asked::Kept(e) => {
                to_device(
                    self.relay,
                    self.me(),
                    held_frame(&e.rid, Stage::Waiting, crate::enroll_tell::left_ms(&e, now)),
                );
                to_trusted(self.relay, self.state, self.account(), &[self.me()], frame);
            }
            Asked::Resumed(e) => tell_held(self.relay, &e, now),
            Asked::Limited(secs) => {
                to_device(
                    self.relay,
                    self.me(),
                    limited_frame(&request.rid, secs.saturating_mul(1000)),
                );
            }
            Asked::Dropped => return Ok(false),
        }
        Ok(true)
    }

    /// A trusted device accepts, as itself; the first to accept is the one.
    async fn accept(&self, rid: &Rid, signer: &DeviceId, frame: String) -> Result<bool, Down> {
        if !self.trusted || signer != self.me() {
            return Ok(false);
        }
        let me = self.me().clone();
        let acc = frame.clone();
        let changed = self
            .change(rid, move |e, rules, now| {
                e.accept(rules, (&me, acc.clone()), now)
            })
            .await?;
        match changed {
            Changed::Taken(e) => {
                to_device(self.relay, &e.from, frame);
                let taken = cancel_frame(rid, CancelReason::Accepted);
                to_trusted(
                    self.relay,
                    self.state,
                    self.account(),
                    &[self.me(), &e.from],
                    &taken,
                );
            }
            Changed::Refused(StepRefused::Answered(reason), _) => self.answer(rid, reason),
            Changed::Unknown => self.answer(rid, CancelReason::Timeout),
            Changed::Lapsed(e) => {
                tell_end(self.relay, self.state, self.account(), &e, Some(self.me()));
                self.answer(rid, CancelReason::Timeout);
            }
            Changed::Refused(StepRefused::Dropped, _) => return Ok(false),
        }
        Ok(true)
    }

    /// N reveals its key to the device that accepted.
    async fn reveal(&self, rid: &Rid, frame: String) -> Result<bool, Down> {
        if self.trusted {
            return Ok(false);
        }
        let me = self.me().clone();
        let changed = self
            .change(rid, move |e, _, _| e.reveal(&me, frame.clone()))
            .await?;
        Ok(self.passed(changed, |e| e.accepter().cloned(), |e| e.revealed.clone()))
    }

    /// The accepter added N without naming the request in its post: passed once the log holds N.
    async fn done(&self, rid: &Rid, seq: u64) -> Result<bool, Down> {
        if !self.trusted {
            return Ok(false);
        }
        let (me, state) = (self.me().clone(), self.state);
        let changed = self.change(rid, move |e, rules, now| {
            if !e.finishable_by(&me) || !state.trusts(&e.from) {
                return Err(StepRefused::Dropped);
            }
            e.end(rules, Ending::Done(seq), now);
            Ok(())
        });
        Ok(self.passed(
            changed.await?,
            |e| Some(e.from.clone()),
            crate::enroll_tell::outcome_frame,
        ))
    }

    /// Either side stops; a trusted device's `busy` or `unavailable` before an accept declines
    /// for itself alone.
    async fn cancel(&self, rid: &Rid, reason: CancelReason) -> Result<bool, Down> {
        let me = self.me().clone();
        let present = online(self.relay, self.state, self.account());
        let changed = self.change(rid, move |e, rules, now| {
            e.cancel(rules, (&me, reason), &present, now)
        });
        match changed.await? {
            Changed::Taken(e) => {
                tell_end(self.relay, self.state, self.account(), &e, Some(self.me()));
                Ok(true)
            }
            Changed::Lapsed(e) => {
                tell_end(self.relay, self.state, self.account(), &e, None);
                Ok(true)
            }
            Changed::Refused(..) | Changed::Unknown => Ok(false),
        }
    }

    /// The frame `what` of a taken change passed to `whom`; a request that lapsed told both sides.
    fn passed(
        &self,
        changed: Changed,
        whom: impl Fn(&relay_domain::Enrollment) -> Option<DeviceId>,
        what: impl Fn(&relay_domain::Enrollment) -> Option<String>,
    ) -> bool {
        match changed {
            Changed::Taken(e) => {
                if let (Some(to), Some(frame)) = (whom(&e), what(&e)) {
                    to_device(self.relay, &to, frame);
                }
                true
            }
            Changed::Lapsed(e) => {
                tell_end(self.relay, self.state, self.account(), &e, None);
                true
            }
            Changed::Refused(..) | Changed::Unknown => false,
        }
    }

    async fn change(
        &self,
        rid: &Rid,
        step: impl Fn(
            &mut relay_domain::Enrollment,
            &relay_domain::EnrollRules,
            relay_domain::Timestamp,
        ) -> Result<(), StepRefused>,
    ) -> Result<Changed, Down> {
        self.relay
            .enrolling
            .change(self.account(), rid, step)
            .await
            .map_err(|_down| Down)
    }

    /// A cancel back to the sender's own device.
    fn answer(&self, rid: &Rid, reason: CancelReason) {
        to_device(self.relay, self.me(), cancel_frame(rid, reason));
    }

    fn account(&self) -> &relay_domain::Sub {
        &self.who.proven.account
    }

    fn me(&self) -> &DeviceId {
        &self.who.proven.device
    }
}
