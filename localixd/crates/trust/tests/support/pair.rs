//! Two enrolment machines and a relay between them, driven by events: what the relay delivers
//! or drops, what the two people do, and the clock. B is the newcomer and A the approver, with
//! the vectors' keys.

use std::collections::VecDeque;
use std::time::Duration;

use localixd_contracts::time::Now;
use localixd_e2e::KeyPair;
use localixd_trust::enroll::{Approver, Newcomer, Out};
use localixd_trust::frames::{Frame, Reason};
use localixd_trust::sas::Code;
use localixd_trust::{Body, Log};

use crate::chains;

/// The moment `secs` seconds after the enrolment began.
pub(crate) fn at(secs: u64) -> Now {
    Now::from_millis(1_000).after(Duration::from_secs(secs))
}

/// One thing that happens.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Event {
    /// The relay delivers the next frame to the newcomer.
    ToNewcomer,
    /// The relay delivers the next frame to the approver.
    ToApprover,
    /// The relay drops the next frame for the newcomer.
    DropToNewcomer,
    /// A person is shown the request on the approving device.
    Show,
    /// The person types the code the newcomer shows.
    ApproveShown,
    /// The person types another code.
    ApproveOther,
    /// The person says no.
    Deny,
    /// The newcomer's person cancels.
    CancelNewcomer,
    /// Seconds pass.
    Wait(u64),
}

/// The two sides, the relay's queues and what each side said.
pub(crate) struct Pair {
    pub(crate) newcomer: Newcomer,
    pub(crate) approver: Approver,
    pub(crate) to_newcomer: VecDeque<Frame>,
    pub(crate) to_approver: VecDeque<Frame>,
    pub(crate) shown: Option<Code>,
    pub(crate) posted: Option<Code>,
    pub(crate) joined: bool,
    pub(crate) newcomer_end: Option<Reason>,
    pub(crate) approver_end: Option<Reason>,
    log: Log,
    elapsed: u64,
    happened: Vec<Event>,
    typed: Option<Code>,
}

impl Pair {
    /// B asks to join A's log; A heard the request.
    pub(crate) fn new() -> Self {
        let (a, b) = (chains::a(), chains::b());
        let mut log = Log::default();
        log.append(Log::genesis(chains::LOG, a.record(&chains::LOG)).sign(&a.key))
            .unwrap();
        let device = (&b.noise, b.name.clone(), b.platform.clone());
        let eph = KeyPair::from_secret(&[0x21; 32]);
        let (newcomer, ask) = Newcomer::start(at(0), [0x0b; 16], &b.key, device, chains::LOG, eph);
        let Out::Send(Frame::Req(request)) = ask else {
            panic!("{ask:?}")
        };
        let approver = Approver::heard(at(0), request, b.id(), chains::LOG).unwrap();
        Self {
            newcomer,
            approver,
            to_newcomer: VecDeque::new(),
            to_approver: VecDeque::new(),
            shown: None,
            posted: None,
            joined: false,
            newcomer_end: None,
            approver_end: None,
            log,
            elapsed: 0,
            happened: Vec::new(),
            typed: None,
        }
    }

    /// Applies the events in order.
    pub(crate) fn run(&mut self, events: &[Event]) {
        for event in events {
            self.happened.push(*event);
            self.step(*event);
        }
    }

    /// Whether `reason` has a cause among the events that happened.
    pub(crate) fn caused(&self, reason: Reason) -> bool {
        let happened = |wanted: fn(&Event) -> bool| self.happened.iter().any(wanted);
        match reason {
            Reason::Denied => happened(|e| *e == Event::Deny),
            Reason::Mismatch => happened(|e| *e == Event::ApproveOther),
            Reason::Timeout => happened(|e| matches!(e, Event::Wait(_))),
            Reason::User => happened(|e| *e == Event::CancelNewcomer),
            Reason::Commitment
            | Reason::Accepted
            | Reason::Limited
            | Reason::Busy
            | Reason::Unavailable
            | Reason::ApproverGone
            | Reason::TrustConflict => false,
        }
    }

    fn step(&mut self, event: Event) {
        let (a, b) = (chains::a(), chains::b());
        let now = at(self.elapsed);
        match event {
            Event::ToNewcomer => {
                if let Some(frame) = self.to_newcomer.pop_front() {
                    let out = self
                        .newcomer
                        .heard(now, &frame, Some(&a.key.public()), &b.key);
                    self.said_newcomer(out);
                    if matches!(frame, Frame::Done { .. }) {
                        let out = self.newcomer.log_grew(self.log.state().unwrap());
                        self.said_newcomer(out);
                    }
                }
            }
            Event::ToApprover => {
                if let Some(frame) = self.to_approver.pop_front() {
                    let out = self.approver.frame(&frame);
                    self.said_approver(out);
                }
            }
            Event::DropToNewcomer => {
                self.to_newcomer.pop_front();
            }
            Event::Show => {
                let out = self
                    .approver
                    .shown(now, &a.key, KeyPair::from_secret(&[0x22; 32]));
                self.said_approver(out);
            }
            Event::ApproveShown | Event::ApproveOther => {
                let Some(shown) = self.shown else { return };
                let typed = if event == Event::ApproveShown {
                    shown
                } else {
                    Code::parse(&format!("{:06}", (shown.value() + 1) % 1_000_000)).unwrap()
                };
                self.typed = Some(typed);
                let out = self.approver.approve(typed);
                self.said_approver(out);
            }
            Event::Deny => {
                let out = self.approver.deny();
                self.said_approver(out);
            }
            Event::CancelNewcomer => {
                let out = self.newcomer.cancel();
                self.said_newcomer(out);
            }
            Event::Wait(secs) => {
                self.elapsed += secs;
                let now = at(self.elapsed);
                let out = self.newcomer.due(now);
                self.said_newcomer(out);
                let out = self.approver.due(now);
                self.said_approver(out);
            }
        }
    }

    fn said_newcomer(&mut self, out: Vec<Out>) {
        for said in out {
            match said {
                Out::Send(frame) => self.to_approver.push_back(frame),
                Out::Show(code) => self.shown = Some(code),
                Out::Joined => self.joined = true,
                Out::Ended(reason) => {
                    self.newcomer_end.get_or_insert(reason);
                }
                Out::Post(_) | Out::Impostor(_) => panic!("the newcomer said {said:?}"),
            }
        }
    }

    fn said_approver(&mut self, out: Vec<Out>) {
        for said in out {
            match said {
                Out::Send(frame) => self.to_newcomer.push_back(frame),
                Out::Show(_) => {}
                Out::Post(record) => {
                    let a = chains::a();
                    let entry = self
                        .log
                        .next(a.id(), Body::AddDevice(record))
                        .unwrap()
                        .sign(&a.key);
                    self.log.append(entry).unwrap();
                    self.posted = self.typed;
                    let done = self.approver.posted(self.log.seq());
                    self.said_approver(done);
                }
                Out::Ended(reason) => {
                    self.approver_end.get_or_insert(reason);
                }
                Out::Joined | Out::Impostor(_) => panic!("the approver said {said:?}"),
            }
        }
    }
}
