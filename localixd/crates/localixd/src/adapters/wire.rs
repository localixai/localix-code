//! Where the core's frames meet each connection's ACP version (D3): every frame a connection
//! delivers and every frame the core sends one passes its wire (`crate::versions`) here, the one
//! place each way. What a wire answers at once goes straight back to the connection; what it makes
//! for the core waits in [`Wires`] for the shell to take before its next mail. What a translation
//! could not carry is logged by name, never by content (S7).
//!
//! A client that does not keep up holds no one else (S6, P2): a frame waits for room in its
//! outbox at most [`SLOW_CLIENT`] without progress (and at most [`SLOW_CLIENT_MAX`] cumulatively
//! per frame so a trickle-reading peer cannot stall the shell task); a client that stops reading
//! is cut (`client.too_slow`). Reserved permits are held directly (`Outbox::reserve`) so a freed
//! slot is never lost to concurrent senders.

use std::collections::{BTreeMap, VecDeque};
use std::time::Duration;

use tokio::time::Instant;

use localixd_acp::Busy;
use localixd_acp1::Loss;
use localixd_contracts::frame::{ToClient, ToHarness};
use localixd_core::{ConnId, HarnessConn, Input, Level, Log};

use super::Adapters;
use crate::shell::Arrived;
use crate::versions::{ClientWire, HarnessWire};

/// How long the shell waits for room in a client's full outbox before cutting that client.
pub const SLOW_CLIENT: Duration = Duration::from_millis(250);
/// Cumulative cap on waiting for one slow-but-trickling client frame on the shell task (P2, S6).
const SLOW_CLIENT_MAX: Duration = Duration::from_secs(1);
/// How long the shell waits for room in a harness's full outbox without progress (S6, P2).
const SLOW_HARNESS: Duration = Duration::from_secs(2);
/// Cumulative cap on waiting for one slow-but-trickling harness frame on the shell task (P2, S6).
const SLOW_HARNESS_MAX: Duration = Duration::from_secs(8);

/// Each open connection's wire, and the inputs made for the core in order.
#[derive(Debug, Default)]
pub(super) struct Wires {
    clients: BTreeMap<ConnId, ClientWire>,
    harnesses: BTreeMap<HarnessConn, HarnessWire>,
    made: VecDeque<Input>,
    full_until: Option<Instant>,
}

impl Wires {
    /// Registers a new client connection's wire.
    pub(super) fn open_client(&mut self, conn: ConnId) {
        self.clients.insert(conn, ClientWire::default());
    }

    /// Registers a new harness connection's wire.
    pub(super) fn open_harness(&mut self, conn: HarnessConn) {
        self.harnesses.insert(conn, HarnessWire::default());
    }

    /// Queues an input made directly on the shell task without sending through the mailbox (P2).
    pub(super) fn push(&mut self, input: Input) {
        self.made.push_back(input);
    }

    /// The next input made for the core.
    pub(super) fn made(&mut self) -> Option<Input> {
        self.made.pop_front()
    }

    /// Every effect of one input is out: the next input's waits get a deadline of their own.
    pub(super) fn settled(&mut self) {
        self.full_until = None;
    }

    /// A client connection closed: its wire is forgotten.
    pub(super) fn client_gone(&mut self, conn: ConnId) {
        self.clients.remove(&conn);
    }

    /// A harness process ended: its wire is forgotten.
    pub(super) fn harness_gone(&mut self, conn: HarnessConn) {
        self.harnesses.remove(&conn);
    }
}

impl Adapters {
    /// A frame a connection delivered, through its wire: the core's inputs kept, the answers its
    /// version gives at once sent back. Late frames for a connection already gone are ignored so
    /// wires never leak or lose v1 translation state (D3, S6).
    pub(super) async fn take_frame(&mut self, frame: Arrived) {
        match frame {
            Arrived::Client(conn, frame) => {
                let Some(wire) = self.wires.clients.get_mut(&conn) else {
                    return;
                };
                if matches!(wire, ClientWire::V2)
                    && !matches!(&frame, localixd_contracts::frame::Inbound::Request { method, .. } if method == "initialize")
                {
                    self.wires.made.push_back(Input::from_client(conn, frame));
                    return;
                }
                let step = wire.arrived(frame);
                self.lost(&step.lost);
                let inputs = step.on.into_iter().map(|on| Input::from_client(conn, on));
                self.wires.made.extend(inputs);
                for back in step.back {
                    self.send_client(conn, back).await;
                }
            }
            Arrived::Harness(conn, frame) => {
                let Some(wire) = self.wires.harnesses.get_mut(&conn) else {
                    return;
                };
                if matches!(wire, HarnessWire::V2) {
                    self.wires.made.push_back(Input::from_harness(conn, frame));
                    return;
                }
                let step = wire.arrived(frame);
                self.lost(&step.lost);
                let inputs = step.on.into_iter().map(|on| Input::from_harness(conn, on));
                self.wires.made.extend(inputs);
                for back in step.back {
                    self.send_harness(conn, back).await;
                }
            }
        }
    }

    /// A frame of the core's for a client, through its wire.
    pub(super) async fn carry_client(&mut self, conn: ConnId, frame: ToClient) {
        let Some(wire) = self.wires.clients.get_mut(&conn) else {
            return;
        };
        if matches!(wire, ClientWire::Opening | ClientWire::V2) {
            self.send_client(conn, frame).await;
            return;
        }
        let step = wire.sending(frame);
        self.lost(&step.lost);
        let inputs = step
            .back
            .into_iter()
            .map(|back| Input::from_client(conn, back));
        self.wires.made.extend(inputs);
        for on in step.on {
            self.send_client(conn, on).await;
        }
    }

    /// A frame of the core's for a harness, through its wire.
    pub(super) async fn carry_harness(&mut self, conn: HarnessConn, frame: ToHarness) {
        let Some(wire) = self.wires.harnesses.get_mut(&conn) else {
            return;
        };
        if matches!(wire, HarnessWire::V2) {
            self.send_harness(conn, frame).await;
            return;
        }
        let step = wire.sending(frame);
        self.lost(&step.lost);
        let inputs = step
            .back
            .into_iter()
            .map(|back| Input::from_harness(conn, back));
        self.wires.made.extend(inputs);
        for on in step.on {
            self.send_harness(conn, on).await;
        }
    }

    /// Sends a client a frame; reserves a guaranteed permit when full so concurrent senders
    /// cannot steal the slot, capped cumulatively at [`SLOW_CLIENT_MAX`] (P2, S6).
    async fn send_client(&mut self, conn: ConnId, frame: ToClient) {
        let Some(outbox) = self.clients.get(&conn) else {
            return;
        };
        let frame = match outbox.try_send(frame) {
            Ok(()) | Err(Busy::Gone) => return,
            Err(Busy::Full(frame)) => frame,
        };
        let started = Instant::now();
        let cap = started + SLOW_CLIENT_MAX;
        let mut deadline = *self
            .wires
            .full_until
            .get_or_insert_with(|| started + SLOW_CLIENT);
        let mut written = outbox.written();
        loop {
            match tokio::time::timeout_at(deadline.min(cap), outbox.reserve()).await {
                Ok(Ok(permit)) => {
                    permit.send(frame);
                    // A client that took this one is reading: the input's later frames to it wait
                    // from now, never from a moment its earlier frames already used up (LXD-048).
                    self.wires.full_until = Some(Instant::now() + SLOW_CLIENT);
                    return;
                }
                Ok(Err(_gone)) => return,
                Err(_late) if outbox.written() > written && Instant::now() < cap => {
                    written = outbox.written();
                    deadline = (Instant::now() + SLOW_CLIENT).min(cap);
                    self.wires.full_until = Some(deadline);
                }
                Err(_late) => break,
            }
        }
        if let Some(outbox) = self.clients.remove(&conn) {
            outbox.cut();
            let slow = Log::new(Level::Warn, "client.too_slow").with("conn", format!("{conn:?}"));
            self.log.write(&slow);
        }
    }

    /// Sends a harness a frame; a wedged harness whose outbox stays full past [`SLOW_HARNESS`]
    /// without progress (or [`SLOW_HARNESS_MAX`] cumulatively) is cut and stopped (S6, P2).
    async fn send_harness(&mut self, conn: HarnessConn, frame: ToHarness) {
        let Some(harness) = self.harnesses.get(&conn) else {
            return;
        };
        let frame = match harness.outbox.try_send(frame) {
            Ok(()) | Err(Busy::Gone) => return,
            Err(Busy::Full(frame)) => frame,
        };
        let started = Instant::now();
        let cap = started + SLOW_HARNESS_MAX;
        let mut deadline = started + SLOW_HARNESS;
        loop {
            let written = harness.outbox.written();
            match tokio::time::timeout_at(deadline.min(cap), harness.outbox.reserve()).await {
                Ok(Ok(permit)) => {
                    permit.send(frame);
                    return;
                }
                Ok(Err(_gone)) => return,
                Err(_late) if harness.outbox.written() > written && Instant::now() < cap => {
                    deadline = (Instant::now() + SLOW_HARNESS).min(cap);
                }
                Err(_late) => break,
            }
        }
        if let Some(mut harness) = self.harnesses.remove(&conn) {
            harness.outbox.cut();
            if let Some(stop) = harness.stop.take() {
                let _ended = stop.send(());
            }
            let slow = Log::new(Level::Warn, "harness.too_slow").with("conn", format!("{conn:?}"));
            self.log.write(&slow);
        }
    }

    /// What a translation could not carry, at debug: a v1 peer gets less, by design.
    fn lost(&self, lost: &[Loss]) {
        for loss in lost {
            self.log
                .write(&Log::new(Level::Debug, "acp1.lost").with("what", loss));
        }
    }
}
