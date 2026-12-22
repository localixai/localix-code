//! Enrolments as the keeper runs them (`docs/trust.md`, "Enrolment"): the frames heard on the
//! link handed to this machine's own request ([`Newcomer`]) or to the request it answers for a
//! person ([`Approver`]), and what either says carried out: a frame said on the link, the code
//! shown, the new device's entry posted, the clients told (`_ai.localix/trust/request`).

use localixd_contracts::ext::trust::{RequestId, TrustEnded, TrustRequestNote, TrustSide};
use localixd_contracts::wire::Open;
use localixd_contracts::wire::base64::encode_url;
use localixd_core::{Input, Level, Log as Said};
use localixd_e2e::KeyPair;
use localixd_trust::enroll::{Approver, Newcomer, Out};
use localixd_trust::frames::{self, Frame, Reason};
use localixd_trust::sas::Rid;
use localixd_trust::{Body, KeyId};

use super::fetch::Unposted;
use super::keeper::{Joining, Keeper};
use crate::shell::Mail;

/// What an approver's outs came to, for the call that drove them.
#[derive(Debug, Default)]
pub(super) struct Outcome {
    /// The new device's entry was taken.
    pub added: bool,
    /// The entry could not be written.
    pub failed: Option<String>,
}

impl Keeper {
    /// An enrolment frame the relay forwarded.
    pub(super) async fn enroll_frame(&mut self, text: &str) {
        let Some(heard) = frames::read(text) else {
            return;
        };
        let now = self.started.now();
        if let Frame::Req(request) = heard.frame {
            return self.requested(now, request, heard.from).await;
        }
        let rid = *heard.frame.rid();
        let mine =
            (self.joining.as_ref()).is_some_and(|joining| joining.machine.request().rid == rid);
        if mine {
            let approver = match &heard.frame {
                Frame::Acc { signer, .. } => (self.kept.log.state())
                    .and_then(|state| state.devices().get(signer))
                    .map(|device| device.record.sign),
                Frame::Req(_)
                | Frame::Rev { .. }
                | Frame::Done { .. }
                | Frame::Held { .. }
                | Frame::Cancel { .. } => None,
            };
            if let (Frame::Cancel { reason, .. }, Some(wait)) = (&heard.frame, heard.retry_after_ms)
                && *reason == Reason::Limited
            {
                self.limited(wait);
            }
            if let Some(joining) = self.joining.as_mut() {
                let out = joining
                    .machine
                    .heard(now, &heard.frame, approver.as_ref(), &self.device);
                self.carry_newcomer(out).await;
            }
        } else if let Some(approver) = self.approvers.get_mut(&rid) {
            let out = approver.frame(&heard.frame);
            self.carry_approver(rid, out).await;
        }
    }

    /// Asks to join the account's log, unless this machine is in it or already asking.
    pub(super) async fn join(&mut self) -> Result<(), String> {
        if self.joining.is_some() || self.member() {
            return Ok(());
        }
        let log = (self.kept.log.state())
            .map(localixd_trust::State::log)
            .ok_or_else(|| "the account has no trust log yet".to_owned())?;
        let mut rid: Rid = [0; 16];
        localixd_e2e::random(&mut rid).map_err(|error| error.to_string())?;
        let ephemeral = KeyPair::generate().map_err(|error| error.to_string())?;
        let (name, platform) = super::fetch::names().await?;
        let device = (&self.noise, name, platform);
        let now = self.started.now();
        let (machine, out) = Newcomer::start(now, rid, &self.device, device, log, ephemeral);
        self.join_retry_at = None;
        self.joining = Some(Joining {
            machine,
            code: None,
        });
        let said = Said::new(Level::Info, "trust.joining").with("rid", encode_url(&rid));
        self.log.write(&said);
        self.carry_newcomer(vec![out]).await;
        self.publish().await;
        Ok(())
    }

    /// Asks to join on its own once a sign-in, when the link is up and the account's log does
    /// not hold this machine; never when the log removed it, or once it was given an enrolment
    /// key ([`Kept::by_key`]): `devices join` or a new `login` with none asks then.
    ///
    /// [`Kept::by_key`]: super::store::Kept::by_key
    pub(super) async fn join_on_its_own(&mut self) {
        let removed =
            (self.kept.log.state()).is_some_and(|state| state.removed().contains(&self.own));
        let may = self.by_log
            && self.linked
            && !self.asked_join
            && !self.kept.by_key
            && !removed
            && self.kept.problem.is_none()
            && self.kept.log.seq() > 0
            && !self.member();
        if may {
            self.asked_join = true;
            if let Err(why) = self.join().await {
                let said = Said::new(Level::Warn, "trust.join_failed").with("error", why);
                self.log.write(&said);
            }
        }
    }

    /// Carries out what this machine's request says.
    pub(super) async fn carry_newcomer(&mut self, out: Vec<Out>) {
        for each in out {
            match each {
                Out::Send(frame) => self.link.say(frame.write()).await,
                Out::Show(code) => {
                    if let Some(joining) = self.joining.as_mut() {
                        joining.code = Some(code);
                    }
                    self.newcomer_note(None).await;
                    self.publish().await;
                }
                Out::Joined => {
                    self.newcomer_note(Some(TrustEnded::Added)).await;
                    self.joining = None;
                    self.log.write(&Said::new(Level::Info, "trust.joined"));
                    self.publish().await;
                }
                Out::Impostor(id) => {
                    let said =
                        Said::new(Level::Warn, "trust.impostor").with("device", id.to_string());
                    self.log.write(&said);
                }
                Out::Ended(reason) => {
                    self.newcomer_note(Some(ended(reason))).await;
                    self.joining = None;
                    self.publish().await;
                }
                // A newcomer posts nothing: the approving device writes its entry.
                Out::Post(_) => {}
            }
        }
    }

    /// Carries out what the request `rid` this machine answers says.
    pub(super) async fn carry_approver(&mut self, rid: Rid, out: Vec<Out>) -> Outcome {
        let mut outcome = Outcome::default();
        let mut work = out;
        while !work.is_empty() {
            for each in std::mem::take(&mut work) {
                match each {
                    Out::Send(frame) => self.link.say(frame.write()).await,
                    Out::Show(_code) => {
                        // The code stays here, to be checked against what the person types.
                        let note = self
                            .approvers
                            .get(&rid)
                            .and_then(|a| approver_note(a, None));
                        self.note(note).await;
                    }
                    Out::Post(record) => {
                        let device = std::sync::Arc::clone(&self.device);
                        let body = Body::AddDevice(record);
                        let posted = self.append_for(body, &device, Some(&rid)).await;
                        let Some(approver) = self.approvers.get_mut(&rid) else {
                            continue;
                        };
                        match posted {
                            Ok(seq) => {
                                outcome.added = true;
                                self.answers.clear();
                                work.extend(approver.posted(seq));
                                self.answered(rid);
                                let added = Some(TrustEnded::Added);
                                let note = self.approvers.remove(&rid);
                                self.note(note.and_then(|a| approver_note(&a, added))).await;
                            }
                            Err(unposted) => {
                                work.extend(unposted_end(approver, &unposted));
                                outcome.failed = Some(unposted.words());
                            }
                        }
                    }
                    Out::Ended(reason) => {
                        self.answered(rid);
                        let note = self.approvers.remove(&rid);
                        self.note(note.and_then(|a| approver_note(&a, Some(ended(reason)))))
                            .await;
                    }
                    Out::Joined | Out::Impostor(_) => {}
                }
            }
        }
        outcome
    }

    /// Tells the clients where this machine's request is.
    async fn newcomer_note(&mut self, ended: Option<TrustEnded>) {
        let Some(joining) = self.joining.as_ref() else {
            return;
        };
        let request = joining.machine.request();
        let Some(rid) = request_id(&request.rid) else {
            return;
        };
        let note = TrustRequestNote {
            rid,
            side: Open::Known(TrustSide::Join),
            name: request.name.as_str().to_owned(),
            platform: request.platform.as_str().to_owned(),
            code: joining.code.map(|code| code.to_string()),
            ended: ended.map(Open::Known),
            meta: None,
        };
        self.note(Some(note)).await;
    }

    /// Tells the clients `note`, when there is one.
    pub(super) async fn note(&mut self, note: Option<TrustRequestNote>) {
        if let Some(note) = note {
            let told = Mail::Input(Input::TrustRequest(Box::new(note)));
            drop(self.mailbox.send(told).await);
        }
    }
}

/// How an approver ends when its add was not taken: the relay ends the request itself when the
/// log refused the add (`trust_conflict`) or the request was no longer live (said here as a
/// `timeout`), so nothing is said; an add that could not be posted gives the request up
/// (`approver_gone`), so the newcomer is told rather than left to wait.
fn unposted_end(approver: &mut Approver, unposted: &Unposted) -> Vec<Out> {
    match unposted {
        Unposted::Ended => approver.refused(Reason::Timeout),
        Unposted::Refused(_) => approver.refused(Reason::TrustConflict),
        Unposted::Failed(_) => approver.lost(),
    }
}

/// A request of another device, as the clients are told of it: never its code, which the
/// person reads off the other device's screen.
pub(super) fn approver_note(
    approver: &Approver,
    ended: Option<TrustEnded>,
) -> Option<TrustRequestNote> {
    let request = approver.request();
    Some(TrustRequestNote {
        rid: request_id(&request.rid)?,
        side: Open::Known(TrustSide::Approve),
        name: request.name.as_str().to_owned(),
        platform: request.platform.as_str().to_owned(),
        code: None,
        ended: ended.map(Open::Known),
        meta: None,
    })
}

/// A request's id as the wire carries it.
pub(super) fn request_id(rid: &Rid) -> Option<RequestId> {
    RequestId::try_from(encode_url(rid)).ok()
}

/// The contract's word for why an enrolment ended.
pub(super) const fn ended(reason: Reason) -> TrustEnded {
    match reason {
        Reason::Denied => TrustEnded::Denied,
        Reason::Mismatch => TrustEnded::Mismatch,
        Reason::Commitment => TrustEnded::Commitment,
        Reason::Timeout => TrustEnded::Timeout,
        Reason::Accepted => TrustEnded::Accepted,
        Reason::Limited => TrustEnded::Limited,
        Reason::User => TrustEnded::User,
        Reason::Busy => TrustEnded::Busy,
        Reason::Unavailable => TrustEnded::Unavailable,
        Reason::ApproverGone => TrustEnded::ApproverGone,
        Reason::TrustConflict => TrustEnded::TrustConflict,
    }
}

/// The device id a request names: its signing key's.
pub(super) fn requester(approver: &Approver) -> KeyId {
    KeyId::of(&approver.request().sign)
}
