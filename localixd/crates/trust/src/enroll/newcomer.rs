//! The newcomer's side: it commits to an ephemeral key and asks; takes the first approver's
//! signed key; reveals its own with proofs and shows the code; then waits for its own entry in
//! the log. Its ephemeral key never leaves it before the approver's is signed and seen.

use localixd_contracts::time::Now;
use localixd_e2e::device::{DeviceKey, verify};
use localixd_e2e::{KeyPair, PublicKey};

use super::{Deadlines, Out};
use crate::bytes::Text;
use crate::frames::{Frame, Reason, Request};
use crate::ids::LogId;
use crate::record::{DeviceRecord, pop_message as record_pop};
use crate::sas::{Code, Rid, Transcript, acc_message, commit, pop_message};
use crate::state::State;

/// Where the newcomer is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Stage {
    /// Asked; no approver yet.
    Asked,
    /// Revealed and showing the code; waiting for the approver's person.
    Showing,
    /// Told it was added; waiting for its entry in the log.
    Joining,
    /// Over.
    Ended,
}

/// A device asking to join its account's log.
#[derive(Debug)]
pub struct Newcomer {
    request: Request,
    log: LogId,
    ephemeral: KeyPair,
    deadlines: Deadlines,
    stage: Stage,
}

impl Newcomer {
    /// Starts an enrolment of the device `key` into the log `log`: `rid` and `ephemeral` are
    /// fresh randomness from the shell. Returns the machine and the request to send.
    #[must_use]
    pub fn start(
        now: Now,
        rid: Rid,
        key: &DeviceKey,
        device: (&[u8; 32], Text, Text),
        log: LogId,
        ephemeral: KeyPair,
    ) -> (Self, Out) {
        let (noise, name, platform) = device;
        let sign = key.public();
        let request = Request {
            rid,
            sign,
            noise: *noise,
            name,
            platform,
            commit: commit(&rid, &sign, ephemeral.public().as_bytes()),
        };
        let out = Out::Send(Frame::Req(request.clone()));
        let newcomer = Self {
            request,
            log,
            ephemeral,
            deadlines: Deadlines::new(now),
            stage: Stage::Asked,
        };
        (newcomer, out)
    }

    /// The request's id.
    #[must_use]
    pub const fn rid(&self) -> &Rid {
        &self.request.rid
    }

    /// Whether the enrolment is over.
    #[must_use]
    pub fn ended(&self) -> bool {
        self.stage == Stage::Ended
    }

    /// When the shell must call [`due`](Self::due) next, while the enrolment runs.
    #[must_use]
    pub fn next_due(&self) -> Option<Now> {
        (!self.ended()).then(|| self.deadlines.next())
    }

    /// A frame about this request. `approver` is the signing key of the device that `acc`
    /// names, read from the log; `key` is this device's own, for its proofs.
    pub fn heard(
        &mut self,
        now: Now,
        frame: &Frame,
        approver: Option<&[u8; 32]>,
        key: &DeviceKey,
    ) -> Vec<Out> {
        if frame.rid() != &self.request.rid || self.ended() {
            return Vec::new();
        }
        match (self.stage, frame) {
            (Stage::Asked, Frame::Acc { eph, sig, .. }) => self.accepted(eph, sig, approver, key),
            (Stage::Asked | Stage::Showing, Frame::Done { .. }) => {
                self.stage = Stage::Joining;
                self.deadlines.step_from(now);
                Vec::new()
            }
            (_, Frame::Cancel { reason, .. }) => {
                self.stage = Stage::Ended;
                vec![Out::Ended(*reason)]
            }
            (
                Stage::Asked | Stage::Showing | Stage::Joining | Stage::Ended,
                Frame::Req(_) | Frame::Acc { .. } | Frame::Rev { .. } | Frame::Done { .. },
            ) => Vec::new(),
        }
    }

    /// The approver's key arrived: check its signature, reveal, and show the code.
    fn accepted(
        &mut self,
        eph: &[u8; 32],
        sig: &[u8; 64],
        approver: Option<&[u8; 32]>,
        key: &DeviceKey,
    ) -> Vec<Out> {
        let request = &self.request;
        let signed = approver.is_some_and(|approver| {
            verify(
                approver,
                &acc_message(&request.rid, &request.commit, eph),
                sig,
            )
        });
        let (Some(approver), true) = (approver, signed) else {
            return self.end(Reason::Commitment);
        };
        let Ok(shared) = self.ephemeral.agree(&PublicKey::from_bytes(*eph)) else {
            return self.end(Reason::Commitment);
        };
        let ours = *self.ephemeral.public().as_bytes();
        let transcript = Transcript {
            rid: &request.rid,
            sign: &request.sign,
            noise: &request.noise,
            approver,
            commit: &request.commit,
            newcomer_ephemeral: &ours,
            approver_ephemeral: eph,
            name: &request.name,
            platform: &request.platform,
        }
        .hash();
        let code = Code::derive(&shared, &transcript);
        let entry_pop = key.sign(&record_pop(
            &self.log,
            &request.sign,
            &request.noise,
            &request.name,
            &request.platform,
        ));
        let rev = Frame::Rev {
            rid: request.rid,
            eph: ours,
            pop: key.sign(&pop_message(&transcript)),
            entry_pop,
        };
        self.stage = Stage::Showing;
        self.deadlines.step = None;
        vec![Out::Send(rev), Out::Show(code)]
    }

    /// The log grew: joined when it holds this device's keys; a device of this name with other
    /// keys is a warning, whatever the stage.
    pub fn log_grew(&mut self, state: &State) -> Vec<Out> {
        let mut out = Vec::new();
        for (id, device) in state.devices() {
            let DeviceRecord {
                sign, noise, name, ..
            } = &device.record;
            if sign == &self.request.sign && noise == &self.request.noise {
                if !self.ended() {
                    self.stage = Stage::Ended;
                    out.push(Out::Joined);
                }
            } else if name == &self.request.name && sign != &self.request.sign {
                out.push(Out::Impostor(*id));
            }
        }
        out
    }

    /// The clock reached [`next_due`](Self::next_due) or later.
    pub fn due(&mut self, now: Now) -> Vec<Out> {
        if self.ended() || !self.deadlines.passed(now) {
            return Vec::new();
        }
        self.end(Reason::Timeout)
    }

    /// The person cancelled.
    pub fn cancel(&mut self) -> Vec<Out> {
        if self.ended() {
            return Vec::new();
        }
        self.end(Reason::User)
    }

    fn end(&mut self, reason: Reason) -> Vec<Out> {
        self.stage = Stage::Ended;
        let rid = self.request.rid;
        vec![Out::Send(Frame::Cancel { rid, reason }), Out::Ended(reason)]
    }
}
