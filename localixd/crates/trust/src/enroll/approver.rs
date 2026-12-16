//! The approving device's side: a request is held until a person has been shown it; then this
//! device signs its ephemeral key and sends it; it checks the newcomer's reveal against its
//! commitment and its proofs, derives the code, and adds the newcomer only when the person types
//! that code.

use localixd_contracts::time::Now;
use localixd_e2e::device::{DeviceKey, verify};
use localixd_e2e::{KeyPair, PublicKey};

use super::{Deadlines, Out};
use crate::frames::{Frame, Reason, Request};
use crate::ids::{KeyId, LogId};
use crate::record::DeviceRecord;
use crate::sas::{Code, Transcript, acc_message, commit, pop_message};

/// Where the approver is.
#[derive(Debug)]
enum Stage {
    /// Heard, not yet shown to a person.
    Received,
    /// Its key sent; waiting for the reveal.
    Accepted {
        ephemeral: KeyPair,
        approver: [u8; 32],
    },
    /// The code derived; waiting for the person to type it.
    Verifying { code: Code, record: DeviceRecord },
    /// The person typed the code; the entry is being posted.
    Posting,
    /// Over.
    Ended,
}

/// A newcomer's request as one device of the log holds it.
#[derive(Debug)]
pub struct Approver {
    request: Request,
    log: LogId,
    deadlines: Deadlines,
    stage: Stage,
}

impl Approver {
    /// A request heard from the relay, which named its sender `from`. `None` when `from` is not
    /// the request's own signing key: the relay proves the key on the newcomer's link.
    #[must_use]
    pub fn heard(now: Now, request: Request, from: KeyId, log: LogId) -> Option<Self> {
        (KeyId::of(&request.sign) == from).then(|| Self {
            request,
            log,
            deadlines: Deadlines::new(now),
            stage: Stage::Received,
        })
    }

    /// The request.
    #[must_use]
    pub const fn request(&self) -> &Request {
        &self.request
    }

    /// Whether this device answered the request (its key sent): only it can finish it now.
    #[must_use]
    pub const fn accepted(&self) -> bool {
        matches!(
            self.stage,
            Stage::Accepted { .. } | Stage::Verifying { .. } | Stage::Posting
        )
    }

    /// Whether the code is derived and the person may type it.
    #[must_use]
    pub const fn verifying(&self) -> bool {
        matches!(self.stage, Stage::Verifying { .. })
    }

    /// Whether the enrolment is over.
    #[must_use]
    pub const fn ended(&self) -> bool {
        matches!(self.stage, Stage::Ended)
    }

    /// When the shell must call [`due`](Self::due) next, while the enrolment runs.
    #[must_use]
    pub fn next_due(&self) -> Option<Now> {
        (!self.ended()).then(|| self.deadlines.next())
    }

    /// A person has been shown the request: answer with this device's signed ephemeral key.
    pub fn shown(&mut self, now: Now, key: &DeviceKey, ephemeral: KeyPair) -> Vec<Out> {
        if !matches!(self.stage, Stage::Received) {
            return Vec::new();
        }
        let eph = *ephemeral.public().as_bytes();
        let rid = self.request.rid;
        let sig = key.sign(&acc_message(&rid, &self.request.commit, &eph));
        let signer = KeyId::of(&key.public());
        self.stage = Stage::Accepted {
            ephemeral,
            approver: key.public(),
        };
        self.deadlines.step_from(now);
        vec![Out::Send(Frame::Acc {
            rid,
            signer,
            eph,
            sig,
        })]
    }

    /// A frame about this request from the relay.
    pub fn frame(&mut self, frame: &Frame) -> Vec<Out> {
        if frame.rid() != &self.request.rid || self.ended() {
            return Vec::new();
        }
        match frame {
            Frame::Rev {
                eph,
                pop,
                entry_pop,
                ..
            } => self.revealed(eph, pop, entry_pop),
            Frame::Cancel { reason, .. } => {
                self.stage = Stage::Ended;
                vec![Out::Ended(*reason)]
            }
            Frame::Req(_) | Frame::Acc { .. } | Frame::Done { .. } | Frame::Held { .. } => {
                Vec::new()
            }
        }
    }

    /// The reveal: the key must be the one committed to, and both proofs must hold.
    fn revealed(&mut self, eph: &[u8; 32], pop: &[u8; 64], entry_pop: &[u8; 64]) -> Vec<Out> {
        let Stage::Accepted {
            ephemeral,
            approver,
        } = &self.stage
        else {
            return Vec::new();
        };
        let request = &self.request;
        if commit(&request.rid, &request.sign, eph) != request.commit {
            return self.end(Reason::Commitment);
        }
        let Ok(shared) = ephemeral.agree(&PublicKey::from_bytes(*eph)) else {
            return self.end(Reason::Commitment);
        };
        let ours = *ephemeral.public().as_bytes();
        let transcript = Transcript {
            rid: &request.rid,
            sign: &request.sign,
            noise: &request.noise,
            approver,
            commit: &request.commit,
            newcomer_ephemeral: eph,
            approver_ephemeral: &ours,
            name: &request.name,
            platform: &request.platform,
        }
        .hash();
        let record = DeviceRecord {
            sign: request.sign,
            noise: request.noise,
            name: request.name.clone(),
            platform: request.platform.clone(),
            pop: *entry_pop,
        };
        if !verify(&request.sign, &pop_message(&transcript), pop) || !record.pop_holds(&self.log) {
            return self.end(Reason::Commitment);
        }
        let code = Code::derive(&shared, &transcript);
        self.stage = Stage::Verifying { code, record };
        self.deadlines.step = None;
        vec![Out::Show(code)]
    }

    /// Whether `typed` is this request's code.
    #[must_use]
    pub fn matches(&self, typed: Code) -> bool {
        matches!(&self.stage, Stage::Verifying { code, .. } if *code == typed)
    }

    /// The person typed `typed`: the newcomer is added when it is the code, and the enrolment
    /// ends as a mismatch when it is not.
    pub fn approve(&mut self, typed: Code) -> Vec<Out> {
        let stage = std::mem::replace(&mut self.stage, Stage::Posting);
        match stage {
            Stage::Verifying { code, record } if code == typed => vec![Out::Post(record)],
            Stage::Verifying { .. } => self.end(Reason::Mismatch),
            other @ (Stage::Received | Stage::Accepted { .. } | Stage::Posting | Stage::Ended) => {
                self.stage = other;
                Vec::new()
            }
        }
    }

    /// The `add_device` entry was taken at `seq`: tell the newcomer.
    pub fn posted(&mut self, seq: u64) -> Vec<Out> {
        if !matches!(self.stage, Stage::Posting) {
            return Vec::new();
        }
        self.stage = Stage::Ended;
        vec![Out::Send(Frame::Done {
            rid: self.request.rid,
            seq,
        })]
    }

    /// The person said no.
    pub fn deny(&mut self) -> Vec<Out> {
        if self.ended() {
            return Vec::new();
        }
        self.end(Reason::Denied)
    }

    /// The clock reached [`next_due`](Self::next_due) or later.
    pub fn due(&mut self, now: Now) -> Vec<Out> {
        if self.ended() || !self.deadlines.passed(now) {
            return Vec::new();
        }
        self.end(Reason::Timeout)
    }

    /// The relay ended the request as this device posted its add (`trust_conflict`: the log
    /// refused it; or it was no longer live): it tells the newcomer itself, so nothing is said.
    pub fn refused(&mut self, reason: Reason) -> Vec<Out> {
        if self.ended() {
            return Vec::new();
        }
        self.stage = Stage::Ended;
        vec![Out::Ended(reason)]
    }

    /// This device can no longer finish what it accepted (its add could not be posted).
    pub fn lost(&mut self) -> Vec<Out> {
        if self.ended() {
            return Vec::new();
        }
        self.end(Reason::ApproverGone)
    }

    fn end(&mut self, reason: Reason) -> Vec<Out> {
        self.stage = Stage::Ended;
        let rid = self.request.rid;
        vec![Out::Send(Frame::Cancel { rid, reason }), Out::Ended(reason)]
    }
}
